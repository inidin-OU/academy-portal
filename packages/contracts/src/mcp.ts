import { z } from "zod";
import type { Role } from "./api";

export const CreateAccessTokenRequest = z.object({
  name: z.string().trim().min(1).max(80),
  /** null: never expires. */
  expiresInDays: z.number().int().min(1).max(366).nullable().default(90),
  /** Only reading: the assistant sees reading tools only, and the API refuses every change (ADR 0175). */
  readOnly: z.boolean().default(false),
  /** "git": only cloning and pushing the owner's repositories (ADR 0188), nothing of the API. */
  scope: z.enum(["api", "git"]).default("api"),
  /**
   * Confirming it's the person (ADR 0371): a passkey, or the password with the second step where
   * the account has them; an account with neither signs in again first.
   */
  password: z.string().max(500).optional(),
  code: z.string().max(40).optional(),
  passkey: z
    .object({ challengeId: z.string().min(10).max(200), response: z.record(z.string(), z.unknown()) })
    .optional(),
});
export type CreateAccessTokenRequest = z.input<typeof CreateAccessTokenRequest>;

export interface AccessTokenView {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  readOnly: boolean;
  scope: AccessTokenScope;
}

export type AccessTokenScope = "api" | "git";

/** Admin → Integrations: an active token of someone in the organisation. */
export interface OrganisationAccessTokenView extends AccessTokenView {
  owner: { id: string; name: string; email: string; roles: Role[] };
}

export interface CreatedAccessToken {
  token: AccessTokenView;
  /** Shown once; only a hash is stored. */
  secret: string;
  /** Where MCP clients connect. */
  mcpUrl: string;
}

// ── Own AI agents signed in with OAuth ────────────────────────────────────

/**
 * What an agent signed in with OAuth may do (ADR 0341). "voice" (ADR 0344): speaking and listening
 * through our servers (dictation, read-aloud, live recognition and conversations through the relay),
 * used by the learning app on the REST API; no MCP tool needs it. "mcp" is everything its person may do;
 * the others are parts of it, so an app can ask for only what it needs. Never more than the
 * person's roles allow.
 */
export const OAUTH_SCOPES = ["mcp", "learn:read", "learn:write", "messages", "purchase", "voice"] as const;
export type OAuthScope = (typeof OAUTH_SCOPES)[number];

/**
 * The learning app "Learning Companion" (ADR 0343): one client for every installation, held to the
 * learner scopes. It connects only by pairing a device (ADR 0363, ADR 0387), never through the browser.
 */
export const LEARNING_APP_CLIENT_ID = "40b0062d-8661-4452-9bac-9f661b06beee";

/** A scope string as OAuth sends it ("learn:read learn:write"), known scopes only, in a fixed order; "mcp" swallows the rest. */
export function parseOAuthScopes(value: string | null | undefined): OAuthScope[] {
  const asked = new Set((value ?? "").split(/\s+/).filter(Boolean));
  if (asked.has("mcp")) return ["mcp"];
  return OAUTH_SCOPES.filter((s) => asked.has(s));
}

/** The consent page's answer: allow (a code for the agent) or deny. PKCE challenge as the agent sent it. */
export const AuthorizeRequest = z.object({
  clientId: z.uuid(),
  redirectUri: z.string().min(1).max(2000),
  codeChallenge: z.string().min(43).max(128),
  state: z.string().max(2000).optional(),
  /** The scope string the agent asked for (space-separated); none: what the client may be given. */
  scope: z.string().max(500).optional(),
  allow: z.boolean(),
});
export type AuthorizeRequest = z.input<typeof AuthorizeRequest>;

/** An agent asking to connect, for the consent page. */
export interface OAuthClientView {
  id: string;
  name: string;
  /** Where the answer goes, so people can tell who asks. */
  redirectHosts: string[];
  /** What the person would allow, for the scope asked in `?scope=` (all the client may have when none). */
  scopes: OAuthScope[];
  /** The platform's own learning app, not an agent someone registered. */
  firstParty: boolean;
}

/** An agent connected to my account, until I disconnect it. */
export interface ConnectedAgent {
  clientId: string;
  name: string;
  connectedAt: string;
  lastUsedAt: string | null;
  /** What the person allowed it ("mcp": everything they may do). */
  scopes: OAuthScope[];
}

// ── The organisation's rule for AI agents (ADR 0503) ─────────────────────

/**
 * What an organisation lets its members' AI agents do: "allowed" (the default, nothing changes),
 * "read_only" (agents get the reading tools only, as with a read-only token) or "off" (the MCP
 * endpoint refuses its members' personal tokens and OAuth agents). Checked on every request, so a
 * change holds at once and switching back restores the agents. The platform's own learning app,
 * the organisation's integration API and platform accounts without an organisation are not affected.
 */
export const AGENT_RULES = ["allowed", "read_only", "off"] as const;
export type AgentRule = (typeof AGENT_RULES)[number];

/** GET /v1/admin/agent-rule. */
export interface AgentRuleView {
  rule: AgentRule;
  /** The last change; null while it was never changed. */
  changed: { at: string; byName: string | null } | null;
}

/** PUT /v1/admin/agent-rule. */
export const SaveAgentRuleRequest = z.object({ rule: z.enum(AGENT_RULES) });
export type SaveAgentRuleRequest = z.input<typeof SaveAgentRuleRequest>;

/** The rule of the organisation a person is signed in to, for "My AI agents" and the consent page. */
export interface MyAgentRule {
  rule: AgentRule;
  organisation: string;
}

/** GET /v1/me/agent-rule: null for a platform account (no organisation, no rule). */
export interface MyAgentRuleView {
  organisationRule: MyAgentRule | null;
}

// ── Skills for one's own assistant (ADR 0502) ───────────────────────────────

/** The assistants a skills package is made for. */
export const AGENT_SKILL_CLIENTS = ["claude", "codex"] as const;
export type AgentSkillClient = (typeof AGENT_SKILL_CLIENTS)[number];

/** The skills my roles get, the MCP server's address, and a version that changes with the content. */
export interface AgentSkillsInfo {
  skills: { id: string; description: string }[];
  mcpUrl: string;
  version: string;
}

// ── Pairing the learning app from the portal (ADR 0363) ─────────────────────

/** Where the app opens with a pairing code (verified app link): `<web>/app/pair#v=1&c=<code>`. */
export const LEARNING_APP_PAIR_PATH = "/app/pair";
/**
 * A paired device of a free learner exchanges its account token for one of an organisation it learns
 * in (RFC 8693, ADR 0381): `subject_token` = the account token, `audience` = the organisation's slug,
 * with a DPoP proof of the same key. The answer is an access token only (no refresh token), bound to
 * the same device, for at most an hour and never longer than the account token.
 */
export const TOKEN_EXCHANGE_GRANT = "urn:ietf:params:oauth:grant-type:token-exchange";
export const ACCESS_TOKEN_TYPE = "urn:ietf:params:oauth:token-type:access_token";
/** The token grant the app fetches its tokens with once the person confirmed. */
export const DEVICE_PAIRING_GRANT = "urn:academy:params:oauth:grant-type:device-pairing";
/** What a paired device may do: the learner scopes, never buying (docs of the app, 14 §4). */
export const DEVICE_PAIRING_SCOPES = [
  "learn:read",
  "learn:write",
  "messages",
  "voice",
] as const satisfies readonly OAuthScope[];
export const DEVICE_PLATFORMS = ["android", "ios", "macos", "windows", "linux"] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

/** A new pairing, for the page that shows it (signed in). */
export interface DevicePairingStart {
  pairingId: string;
  /** 26 characters of base32: what the QR code's link carries. */
  code: string;
  /** 8 characters of Crockford base32, to type on a notebook; shown as XXXX-XXXX. */
  shortCode: string;
  /** What the QR code holds (the web app draws it). */
  link: string;
  expiresAt: string;
}

export type DevicePairingStatus = "waiting" | "claimed" | "connected" | "denied" | "expired";
export interface DevicePairingState {
  status: DevicePairingStatus;
  /** Once a device claimed the code: what it says it is, and whether it is in this browser's network. */
  device?: { name: string; platform: DevicePlatform; appVersion: string; sameNetwork: boolean };
}

export const ConfirmPairingRequest = z.object({ matchNumber: z.string().regex(/^[1-9][0-9]$/) });
export type ConfirmPairingRequest = z.input<typeof ConfirmPairingRequest>;

/** The app claims a code with its key (DPoP header) and says what it is. */
export const ClaimPairingRequest = z
  .object({
    clientId: z.uuid(),
    code: z
      .string()
      .regex(/^[A-Z2-7]{26}$/)
      .optional(),
    shortCode: z
      .string()
      .regex(/^[0-9A-HJKMNP-TV-Z]{8}$/)
      .optional(),
    deviceName: z.string().trim().min(1).max(60),
    platform: z.enum(DEVICE_PLATFORMS),
    appVersion: z.string().trim().min(1).max(20),
  })
  .refine((b) => (b.code === undefined) !== (b.shortCode === undefined), {
    message: "send exactly one of code and shortCode",
  });
export type ClaimPairingRequest = z.input<typeof ClaimPairingRequest>;

export interface PairedDevice {
  id: string;
  name: string;
  platform: DevicePlatform;
  appVersion: string;
  connectedAt: string;
  lastSeenAt: string | null;
}
