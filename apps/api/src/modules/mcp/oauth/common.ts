/**
 * Pure helpers and lifetimes the OAuth route groups share: scopes, PKCE, redirect checks, OAuth's error shape
 * and the owner of a stored row. Nothing here touches the database.
 */
import { createHash } from "node:crypto";
import type { FastifyReply } from "fastify";
import { parseOAuthScopes, type OAuthScope } from "@academy/contracts";
import type { Owner } from "../pairing.js";

/** An access token's lifetime: one hour. */
export const ACCESS_SECONDS = 3600;
/** A refresh token's lifetime in days. */
export const REFRESH_DAYS = 60;
/** An authorization code's lifetime: five minutes. */
export const CODE_SECONDS = 300;

/**
 * What the person is asked to allow (ADR 0341): what the agent asked for, within what the client may
 * be given ("mcp" there: anything). Nothing of ours asked (none, or only others' such as "openid",
 * as agents connected before scopes may send) or "mcp" from a client held to less: all the client
 * may be given. Empty: none of what was asked can be given.
 */
export function grantable(allowed: readonly OAuthScope[], asked: string | null | undefined): OAuthScope[] {
  const wanted = parseOAuthScopes(asked);
  if (!wanted.length) return [...allowed];
  if (allowed.includes("mcp")) return wanted;
  return wanted.includes("mcp") ? [...allowed] : wanted.filter((s) => allowed.includes(s));
}
/** Scopes as OAuth writes them: space-separated. */
export const scopeString = (scopes: readonly OAuthScope[]) => scopes.join(" ");

/** Base64url without padding, as PKCE uses it. */
export const b64url = (b: Buffer) => b.toString("base64url");
/** The PKCE S256 challenge of a code verifier. */
export const s256 = (verifier: string) => b64url(createHash("sha256").update(verifier).digest());

/**
 * Whether a redirect address is one of the client's, exactly as registered. The platform's own learning
 * app has none: it connects only by pairing a device (ADR 0387), never through the browser.
 */
function redirectMatches(registered: readonly string[], uri: string): boolean {
  return registered.includes(uri);
}

/**
 * Whether a client may be sent to this address. The learning app has none left (ADR 0387): its browser sign-in
 * ends here.
 */
export const redirectOk = (c: { redirectUris: string[]; firstParty: boolean }, uri: string) =>
  !c.firstParty && redirectMatches(c.redirectUris, uri);

/** OAuth errors are answered in OAuth's own shape (RFC 6749 §5.2). */
export const oauthError = (reply: FastifyReply, status: number, error: string, description: string) =>
  reply.status(status).header("cache-control", "no-store").send({ error, error_description: description });

/**
 * A row's owner columns back as an owner. Whose connection it is (ADR 0342): a person in an organisation, or a
 * platform account without one (free learners); `Owner` and `ownerOf` live in ../pairing.ts.
 */
export const rowOwner = (r: { tenantId: string | null; userId: string | null; accountId: string | null }): Owner =>
  r.accountId
    ? { kind: "account", accountId: r.accountId }
    : { kind: "user", tenantId: r.tenantId!, userId: r.userId! };

/** The owner columns of codes, refresh tokens and access tokens, as a query returns them. */
export type OwnerColumns = { tenantId: string | null; userId: string | null; accountId: string | null };
