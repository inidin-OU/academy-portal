// One key per purpose (ADR 0619): every HMAC and the session signature get their own key, derived from the root secret.
import { createHash, createHmac, hkdfSync } from "node:crypto";
import type { Sql } from "../db/client.js";

/**
 * The portal's root secret (`JWT_SECRET`, the setting keeps its name) is read here and nowhere else
 * (the guard `test/purpose-keys-guard.test.ts`). Each purpose gets its own key, derived with
 * HKDF-SHA256 from the root and a fixed `info` label: a key that leaks through one purpose (a log, a
 * bug in one route) opens nothing of another, and the root never leaves this module.
 *
 * **The switch (overlap).** Before ADR 0619 every purpose signed with the root itself. New
 * signatures use the derived key at once. Signatures made with the root (sessions, media links,
 * invoice links, the Mollie state, the preview cookie, SCORM and xAPI launches) are still accepted
 * for `OVERLAP_DAYS` after migration 0586 ran (`purposeKeysSince` in platform_settings): longer
 * than any of them lives (sessions 8 hours, links at most a day). After that only the derived keys
 * count. The unsubscribe links of emails already sent keep working for good (`UnsubscribeKeys`):
 * the law asks for a working opt-out in every promotional email, and such a link can only end one
 * consent. Their old keys are derived from the root too (the old labels), never the root itself.
 */

/** The `info` label of each purpose. Never change one: every signature made under it would stop counting. */
export const PURPOSE_LABELS = {
  session: "academy/session-jwt/v1",
  media: "academy/media-token/v1",
  mediaPass: "academy/media-pass/v1",
  mediaProxy: "academy/media-proxy/v1",
  invoice: "academy/marketplace-invoice/v1",
  labPreview: "academy/lab-preview/v1",
  mollieState: "academy/mollie-oauth-state/v1",
  scormAttempt: "academy/scorm-attempt/v1",
  xapiActor: "academy/xapi-actor/v1",
  unsubscribe: "academy/unsubscribe/v1",
} as const;

/** A purpose with a key of its own. */
export type Purpose = keyof typeof PURPOSE_LABELS;

/** How long signatures made with the root still count after the switch (ADR 0619). */
export const OVERLAP_DAYS = 14;
const DAY_MS = 86_400_000;
/** The salt of every derivation: fixed, so the same root gives the same keys on every server of a cell. */
const SALT = Buffer.from("academy-purpose-keys");

/** HKDF-SHA256 of the root for one purpose, as 64 hex characters (HMAC keys and the JWT secret take text). */
const derive = (root: string, purpose: Purpose) =>
  Buffer.from(hkdfSync("sha256", Buffer.from(root, "utf8"), SALT, PURPOSE_LABELS[purpose], 32)).toString("hex");

/** The key of one purpose: the one new signatures use, and those a signature may verify with. */
export interface PurposeKey {
  readonly purpose: Purpose;
  /** Signs: the derived key. */
  readonly key: string;
  /** Verifies, newest first: the derived key, and the old one while the overlap lasts. */
  accepted(now?: number): string[];
}

/** The keys of the unsubscribe links (`mail/unsubscribe.ts`): v2 signs, the old ones verify for good. */
export interface UnsubscribeKeys {
  /** Signs new v2 links. */
  readonly v2: Buffer;
  /** v2 links verify with these: the derived key, then the one derived before ADR 0619. */
  readonly v2Accepted: readonly Buffer[];
  /** v1 links (sent before migration 0401) verify with this one only. */
  readonly v1Accepted: readonly Buffer[];
}

/** When the overlap ends; zero: it has ended (or the server never loaded it). Shared by all purposes. */
interface Overlap {
  until: number;
}

/** The old unsubscribe keys: the labels mail/unsubscribe.ts used with the root before ADR 0619. */
const oldUnsubscribeKey = (root: string, version: "v1" | "v2") =>
  createHmac("sha256", root).update(`academy unsubscribe key ${version}`).digest();

/** What a purpose signed with before ADR 0619: the root, or for the preview cookie a key made from it. */
const oldKeyOf = (root: string, purpose: Purpose) =>
  purpose === "labPreview" ? createHmac("sha256", root).update("lab-preview").digest("hex") : root;

/** Every purpose's key, derived once at start; `loadOverlap` sets how long the old signatures count. */
export class PurposeKeys {
  readonly session: PurposeKey;
  readonly media: PurposeKey;
  readonly mediaPass: PurposeKey;
  readonly mediaProxy: PurposeKey;
  readonly invoice: PurposeKey;
  readonly labPreview: PurposeKey;
  readonly mollieState: PurposeKey;
  readonly scormAttempt: PurposeKey;
  readonly xapiActor: PurposeKey;
  readonly unsubscribe: UnsubscribeKeys;
  /**
   * Names the preview hosts of projects (`p-…`, labs/preview-certs.ts): names, not signatures, and each has its own
   * certificate, so it keeps the value it had before ADR 0619 for good (a key made from the root, never the root).
   */
  readonly labPreviewHosts: string;
  private readonly overlap: Overlap = { until: 0 };

  constructor(root: string) {
    const key = (purpose: Purpose): PurposeKey => {
      const current = derive(root, purpose);
      const old = oldKeyOf(root, purpose);
      const overlap = this.overlap;
      return {
        purpose,
        key: current,
        accepted: (now = Date.now()) => (now < overlap.until ? [current, old] : [current]),
      };
    };
    this.session = key("session");
    this.media = key("media");
    this.mediaPass = key("mediaPass");
    this.mediaProxy = key("mediaProxy");
    this.invoice = key("invoice");
    this.labPreview = key("labPreview");
    this.mollieState = key("mollieState");
    this.scormAttempt = key("scormAttempt");
    this.xapiActor = key("xapiActor");
    this.labPreviewHosts = oldKeyOf(root, "labPreview");
    const v2 = Buffer.from(derive(root, "unsubscribe"), "hex");
    this.unsubscribe = {
      v2,
      v2Accepted: [v2, oldUnsubscribeKey(root, "v2")],
      v1Accepted: [oldUnsubscribeKey(root, "v1")],
    };
  }

  /** The overlap starting at `since` (migration 0586's moment); null: none (a fresh database has no old signatures). */
  setOverlapFrom(since: Date | null): void {
    this.overlap.until = since ? since.getTime() + OVERLAP_DAYS * DAY_MS : 0;
  }

  /** When the overlap ends (epoch ms), zero when it has none. */
  get overlapUntil(): number {
    return this.overlap.until;
  }

  /** Reads when the switch happened (platform_settings `purposeKeysSince`, migration 0586). */
  async loadOverlap(sql: Sql): Promise<void> {
    const [row] = await sql<{ since: Date | null }[]>`
      select (value #>> '{}')::timestamptz as since from platform_settings where key = 'purposeKeysSince'`;
    this.setOverlapFrom(row?.since ?? null);
  }
}

/**
 * The email directory's pepper servers derived from the root before ADR 0619. Production must set
 * IDENTITY_PEPPER; deploy/app-update.sh writes this value there once, so the stored hashes still match.
 */
export const oldIdentityPepper = (root: string) => createHash("sha256").update(`identity:${root}`).digest("hex");

/** A purpose key over one fixed key, for tests and tools that sign without a root. */
export function fixedPurposeKey(purpose: Purpose, key: string, ...older: string[]): PurposeKey {
  return { purpose, key, accepted: () => [key, ...older] };
}
