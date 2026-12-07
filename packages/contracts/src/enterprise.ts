import { z } from "zod";
import { Roles } from "./api";

// ── Compliance ────────────────────────────────────────────────────────────

export interface AuditEntryView {
  seq: number;
  actorId: string | null;
  /** Resolved at read time, so erased people show as "Deleted user". */
  actorName: string | null;
  action: string;
  target: string | null;
  details: Record<string, unknown>;
  createdAt: string;
  hash: string;
  /**
   * What the person acted through (ADR 0435): the app's or agent's name (null once it is gone), and
   * whether it was a paired device of theirs. Null for the portal's own sessions and older entries.
   */
  through: { client: string | null; device: boolean } | null;
}

export interface AuditVerification {
  valid: boolean;
  entries: number;
  /** First entry whose hash or link does not match, if any. */
  brokenAt: number | null;
  head: string;
}

export const ChangeRoleRequest = z.object({ roles: Roles });

export interface ErasureResult {
  userId: string;
  erasedAt: string;
  deleted: Record<string, number>;
}

// ── LTI 1.3 Advantage ─────────────────────────────────────────────────────

export const RegisterLtiPlatformRequest = z.object({
  name: z.string().min(1).max(120),
  issuer: z.string().min(1).max(500),
  clientId: z.string().min(1).max(500),
  deploymentIds: z.array(z.string().min(1).max(500)).min(1).max(50),
  authLoginUrl: z.url(),
  authTokenUrl: z.url(),
  jwksUrl: z.url(),
});
export type RegisterLtiPlatformRequest = z.infer<typeof RegisterLtiPlatformRequest>;

export interface LtiPlatform extends RegisterLtiPlatformRequest {
  id: string;
  createdAt: string;
  /** This registration's own login address: the one to give its LMS. */
  loginUrl?: string;
}

/** What an LMS administrator enters when adding Academy as a tool. */
export interface LtiToolConfig {
  loginUrl: string;
  launchUrl: string;
  jwksUrl: string;
  deepLinkingUrl: string;
}

export const DeepLinkResponseRequest = z.object({ contextId: z.string().min(1).max(100), courseId: z.uuid() });

export interface DeepLinkResponse {
  /** The LMS URL to POST the signed response to, as form field `JWT`. */
  returnUrl: string;
  jwt: string;
}

// ── Open Badges 3.0 ───────────────────────────────────────────────────────

/** What a badge was earned for: completing a course, or one round of a required training. */
export type BadgeKind = "course" | "training";

export interface BadgeSummary {
  id: string;
  courseId: string;
  /** The name signed into the credential (English); show `kind` and `course` in the reader's language instead. */
  name: string;
  kind: BadgeKind;
  /** The course's title as signed into the credential. */
  course: string;
  issuedAt: string;
  revoked: boolean;
  /** Public page anyone can open to see and verify the credential. */
  url: string;
  /** The signed credential (VC-JWT), for wallets and other platforms. */
  jwt: string;
}

export interface BadgeVerification {
  valid: boolean;
  reason?: string;
  credential?: Record<string, unknown>;
}
