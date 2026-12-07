import { z } from "zod";
import { Roles, type Role } from "./api";

// ── Company sign-in (an organisation's own app registration) ─────────────

export const ssoProviders = ["microsoft", "google", "oidc", "saml"] as const;
export const SsoProvider = z.enum(ssoProviders);
export type SsoProvider = z.infer<typeof SsoProvider>;

/** An email domain such as `example.com` (lower case, no scheme or path). */
export const EmailDomain = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, "a domain like example.com");

/** The Directory (tenant) ID of a Microsoft Entra tenant. */
const DirectoryId = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, "the Directory (tenant) ID, a GUID");

const settings = {
  name: z.string().trim().min(1).max(120),
  clientId: z.string().trim().min(1).max(500),
  clientSecret: z.string().min(1).max(4000),
  /** When the client secret runs out (Entra secrets do after at most two years); administrators are reminded before. */
  secretExpiresAt: z.iso.date().nullable(),
  /** Staff with an address in a proven domain join on their first sign-in; otherwise only invited people get in. */
  autoJoin: z.boolean(),
  /** The roles people get when they join this way. */
  defaultRoles: Roles,
  /** People with an address in a proven domain enter the organisation only through this sign-in, administrators too (ADR 0432). */
  enforce: z.boolean(),
};

export const CreateSsoConnectionRequest = z
  .object({
    provider: SsoProvider,
    /** Microsoft only. */
    directoryId: DirectoryId.optional(),
    /** Other OpenID Connect providers only: the issuer URL (its discovery document lives below it). */
    issuer: z.url().optional(),
    ...settings,
    clientId: settings.clientId.optional(),
    clientSecret: settings.clientSecret.optional(),
    samlMetadata: z.string().min(1).max(131072).optional(),
    samlEmailAttribute: z.string().trim().min(1).max(500).optional(),
    samlNameAttribute: z.string().trim().min(1).max(500).optional(),
    secretExpiresAt: settings.secretExpiresAt.optional(),
    autoJoin: settings.autoJoin.optional(),
    defaultRoles: settings.defaultRoles.optional(),
    enforce: settings.enforce.optional(),
  })
  .superRefine((v, ctx) => {
    if (v.provider === "microsoft" && !v.directoryId)
      ctx.addIssue({ code: "custom", path: ["directoryId"], message: "required for Microsoft" });
    if (v.provider === "oidc" && !v.issuer)
      ctx.addIssue({ code: "custom", path: ["issuer"], message: "required for OpenID Connect" });
    if (v.provider === "saml" && !v.samlMetadata)
      ctx.addIssue({ code: "custom", path: ["samlMetadata"], message: "identity provider metadata required" });
    if (v.provider !== "saml")
      for (const key of ["clientId", "clientSecret"] as const) {
        if (!v[key]) ctx.addIssue({ code: "custom", path: [key], message: "required for OpenID Connect" });
      }
  });
export type CreateSsoConnectionRequest = z.infer<typeof CreateSsoConnectionRequest>;

/** Changing the directory, issuer, client or secret switches the connection off until it is tested again. */
export const UpdateSsoConnectionRequest = z
  .object({
    directoryId: DirectoryId,
    issuer: z.url(),
    ...settings,
    samlMetadata: z.string().min(1).max(131072),
    samlEmailAttribute: z.string().trim().min(1).max(500),
    samlNameAttribute: z.string().trim().min(1).max(500),
    rotateSamlKey: z.literal(true),
  })
  .partial();
export type UpdateSsoConnectionRequest = z.infer<typeof UpdateSsoConnectionRequest>;

export const AddSsoDomainRequest = z.object({ domain: EmailDomain });
export type AddSsoDomainRequest = z.infer<typeof AddSsoDomainRequest>;

export interface SsoDomainView {
  domain: string;
  verifiedAt: string | null;
  /** The DNS TXT record that proves the organisation controls the domain. */
  record: { name: string; value: string };
}

export interface SsoConnectionView {
  id: string;
  provider: SsoProvider;
  name: string;
  issuer: string;
  directoryId: string | null;
  clientId: string;
  /** The last characters of the client secret; the secret itself is never shown again. */
  secretHint: string;
  secretExpiresAt: string | null;
  autoJoin: boolean;
  defaultRoles: Role[];
  enforce: boolean;
  active: boolean;
  testedAt: string | null;
  domains: SsoDomainView[];
  createdAt: string;
  updatedAt: string;
  /** Google: whether the directory can be read (a service account with domain-wide delegation), and as whom. */
  directory: { serviceAccount: string; admin: string } | null;
  saml?: {
    metadataUrl: string;
    acsUrl: string;
    entryPoint: string;
    emailAttribute: string;
    nameAttribute: string;
    signingCertificates: { fingerprint: string; validFrom: string; validUntil: string }[];
    spCertificateValidUntil: string;
    metadataValidUntil: string | null;
  };
  /**
   * After the platform moved to new host names (ADR 0501): the connection still sends its old
   * addresses to the identity provider. Null when it uses the current ones.
   */
  move?: SsoAddressMove | null;
}

/**
 * The addresses a connection made before a move still sends, and the new ones the administrator adds
 * at the identity provider. A test sign-in with the new ones switches the connection over; at `until`
 * it switches by itself.
 */
export interface SsoAddressMove {
  until: string;
  /** OpenID Connect (Entra, Google, other): the redirect URI. */
  redirectUri?: { current: string; next: string };
  /** SAML: the service provider's entity ID (identifier) and reply URL (ACS). */
  entityId?: { current: string; next: string };
  acsUrl?: { current: string; next: string };
}

/** An administrator's test sign-in; `address: "new"` tests the new addresses after a move and, when it works, switches to them. */
export const SsoTestRequest = z.object({ address: z.enum(["current", "new"]).optional() });
export type SsoTestRequest = z.infer<typeof SsoTestRequest>;

/** Google: the service account's JSON key and the Workspace administrator to read the directory as. */
export const GoogleDirectoryRequest = z.object({
  key: z.string().min(10).max(20_000),
  admin: z.email(),
});
export type GoogleDirectoryRequest = z.infer<typeof GoogleDirectoryRequest>;

/** What an administrator enters in their app registration, and whether the platform offers company sign-in. */
export interface SsoSetup {
  enabled: boolean;
  redirectUri: string;
}

/** Where the sign-in page sends someone whose address belongs to a company sign-in. */
export interface SsoDiscovery {
  startUrl: string;
}

/** A company sign-in an organisation offers on its own sign-in link (`/login?org=<slug>`). */
export interface SsoSignInOption {
  id: string;
  provider: SsoProvider;
  name: string;
  startUrl: string;
}

/** An organisation's own sign-in page (`/login?org=<slug>`): its name and company sign-ins; it signs in the organisation's own accounts (ADR 0023). */
export interface OrgSignInPage {
  organisation: { name: string };
  options: SsoSignInOption[];
}

/** What the provider said in an administrator's test sign-in (kept for a few minutes). */
export interface SsoTestResult {
  ok: boolean;
  at: string;
  /** Why it failed, as an error code. */
  error?: string;
  email?: string;
  name?: string | null;
  /** Whether the address lies in one of the connection's proven domains (otherwise staff couldn't sign in). */
  domainProven?: boolean;
}

/** A token an organisation's directory uses for automatic provisioning (SCIM); the secret is shown once. */
export interface ScimTokenView {
  id: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}
