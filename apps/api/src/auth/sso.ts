// An organisation's single sign-on with OpenID Connect: the sign-in request, the code exchange, and the ID token
// checked against the provider's keys with the algorithms named in jwt-algorithms.ts.
import { createRemoteJWKSet, customFetch, jwtVerify, type JWTPayload } from "jose";
import type { SsoProvider } from "@academy/contracts";
import { outboundFetch } from "../integrations/http.js";
import { OIDC_ID_TOKEN_ALGORITHMS } from "./jwt-algorithms.js";
import { unreadBody } from "../logging/ignored.js";

/** The parts of an OpenID provider's discovery document the code flow needs. */
export interface OidcProvider {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
}

/** Who signed in, as the company's provider vouches for them. */
export interface CompanyIdentity {
  /** Stable per provider directory: Microsoft's object id, otherwise `sub`. */
  subject: string;
  email: string;
  name: string | null;
  /** Google: the Workspace domain (`hd`), which must be one of the connection's proven domains. */
  workspace?: string;
  /**
   * Whether the provider vouches for the address: Microsoft (the connected tenant's own directory) and
   * Google Workspace always; any other OpenID provider only with `email_verified: true`. An address
   * nobody vouches for never connects to an account that is already there.
   */
  verified: boolean;
  /** The directory groups the person is in, when the provider sends them (Entra's `groups` claim); never on overage. */
  groups?: string[];
}

export class SsoError extends Error {
  constructor(readonly code: "sso_failed" | "sso_wrong_directory" | "sso_no_email" | "sso_email_unverified") {
    super(code);
  }
}

const DISCOVERY_TTL = 10 * 60_000;
const discoveries = new Map<string, { provider: OidcProvider; at: number }>();
const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function checkUrl(url: string, allowHttp: boolean): string {
  const u = new URL(url);
  if (u.protocol !== "https:" && !(allowHttp && u.protocol === "http:")) throw new SsoError("sso_failed");
  return url;
}

/** The provider's endpoints from `<issuer>/.well-known/openid-configuration` (cached for a few minutes). */
export async function discover(issuer: string, allowHttp = false): Promise<OidcProvider> {
  const hit = discoveries.get(issuer);
  if (hit && Date.now() - hit.at < DISCOVERY_TTL) return hit.provider;
  const res = await outboundFetch(
    checkUrl(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`, allowHttp),
    {
      headers: { accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!res.ok) throw new SsoError("sso_failed");
  const doc = (await res.json()) as {
    issuer?: string;
    authorization_endpoint?: string;
    token_endpoint?: string;
    jwks_uri?: string;
  };
  // The document must describe the configured issuer (OpenID Connect Discovery §4.3).
  if (doc.issuer !== issuer || !doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri)
    throw new SsoError("sso_failed");
  const provider: OidcProvider = {
    issuer: doc.issuer,
    authorizationEndpoint: checkUrl(doc.authorization_endpoint, allowHttp),
    tokenEndpoint: checkUrl(doc.token_endpoint, allowHttp),
    jwksUri: checkUrl(doc.jwks_uri, allowHttp),
  };
  discoveries.set(issuer, { provider, at: Date.now() });
  return provider;
}

export function authorizeUrl(
  p: OidcProvider,
  input: {
    clientId: string;
    redirectUri: string;
    state: string;
    nonce: string;
    challenge: string;
    loginHint?: string;
    domainHint?: string;
    google: boolean;
  },
): string {
  const url = new URL(p.authorizationEndpoint);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", input.state);
  url.searchParams.set("nonce", input.nonce);
  url.searchParams.set("code_challenge", input.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (input.loginHint) url.searchParams.set("login_hint", input.loginHint);
  // Google shows only accounts of the Workspace domain.
  if (input.google && input.domainHint) url.searchParams.set("hd", input.domainHint);
  return url.toString();
}

/** Redeems the authorization code (with PKCE and the client secret) and verifies the id_token it brings. */
export async function signedInClaims(
  p: OidcProvider,
  input: {
    code: string;
    verifier: string;
    redirectUri: string;
    clientId: string;
    clientSecret: string;
    nonce: string;
    /** The allowed id_token algorithms (config.oidcIdTokenAlgorithms); the default list where left out. */
    algorithms?: string[];
  },
): Promise<JWTPayload> {
  const res = await outboundFetch(p.tokenEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.redirectUri,
      client_id: input.clientId,
      client_secret: input.clientSecret,
      code_verifier: input.verifier,
    }),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(unreadBody("auth.sso", {}))) as { id_token?: string };
  if (!res.ok || !body.id_token) throw new SsoError("sso_failed");
  let keys = keySets.get(p.jwksUri);
  if (!keys)
    keySets.set(
      p.jwksUri,
      (keys = createRemoteJWKSet(new URL(p.jwksUri), { cooldownDuration: 30_000, [customFetch]: outboundFetch })),
    );
  const { payload } = await jwtVerify(body.id_token, keys, {
    issuer: p.issuer,
    audience: input.clientId,
    algorithms: input.algorithms ?? OIDC_ID_TOKEN_ALGORITHMS,
  }).catch(() => {
    throw new SsoError("sso_failed");
  });
  if (payload.nonce !== input.nonce) throw new SsoError("sso_failed");
  return payload;
}

const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/**
 * The person in a verified id_token. Microsoft: the token must come from the connected tenant
 * (`tid`), and `oid` stays the same even when the organisation registers a new app. Google: only
 * Workspace accounts (`hd`) with a verified address.
 */
export function companyIdentity(
  provider: SsoProvider,
  claims: JWTPayload,
  directoryId: string | null,
): CompanyIdentity {
  const identity = person(provider, claims, directoryId);
  const groups = claims.groups;
  return Array.isArray(groups) && groups.every((g) => typeof g === "string")
    ? { ...identity, groups: groups as string[] }
    : identity;
}

function person(provider: SsoProvider, claims: JWTPayload, directoryId: string | null): CompanyIdentity {
  const name = str(claims.name);
  if (provider === "microsoft") {
    if (!directoryId || claims.tid !== directoryId) throw new SsoError("sso_wrong_directory");
    const subject = str(claims.oid);
    const email = str(claims.email) ?? str(claims.preferred_username);
    if (!subject) throw new SsoError("sso_failed");
    if (!email?.includes("@")) throw new SsoError("sso_no_email");
    return { subject, email: email.toLowerCase(), name, verified: true };
  }
  const subject = str(claims.sub);
  const email = str(claims.email);
  if (!subject) throw new SsoError("sso_failed");
  if (!email?.includes("@")) throw new SsoError("sso_no_email");
  if (provider === "google") {
    const workspace = str(claims.hd);
    if (!workspace || claims.email_verified !== true) throw new SsoError("sso_wrong_directory");
    return { subject, email: email.toLowerCase(), name, workspace: workspace.toLowerCase(), verified: true };
  }
  return { subject, email: email.toLowerCase(), name, verified: claims.email_verified === true };
}

export const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1).toLowerCase();
