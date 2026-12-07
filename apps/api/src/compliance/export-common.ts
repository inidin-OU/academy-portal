/**
 * What the parts of a person's data export share: the texts that stand in for what an administrator may not
 * export, and the context the export builds once and hands to each part.
 */
import type { Tx } from "../db/client.js";
import type { Keyring } from "../crypto/keyring.js";
import type { PersonKeyring } from "../crypto/person-keys.js";

/** What stands in for a person's own space when the organisation runs the export (ADR 0276). */
export const OWN_ONLY = "only the person can export this, from their own account";
/**
 * What stands in, in the organisation's export of a free learner, for what the platform keeps with
 * their platform account (ADR 0313): its sign-in, what they told the AI mentor about themselves.
 */
export const PLATFORM_ACCOUNT =
  "kept by the platform with the person's own platform account: only the person can export this";

/** One export of one person: who runs it and what they may receive, decided once before any part reads. */
export interface ExportContext {
  tx: Tx;
  tenantId: string;
  userId: string;
  keyring: Keyring;
  /** The person's companion key; present only in their own export. */
  companion: PersonKeyring | undefined;
  /** The person runs the export themselves. */
  own: boolean;
  /** The person objects to profiling or restricts evaluation (ADR 0301). */
  withheld: boolean;
  /** The organisation doesn't show the learning estimate to staff (ADR 0328). */
  staffOff: boolean;
  /** A free learner, run by the organisation (ADR 0313). */
  platformAccount: boolean;
  personalSources: string[];
}

/** A query's rows as a plain array. */
export const q = async (rows: Promise<readonly unknown[]>) => [...(await rows)];
