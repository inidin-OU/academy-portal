// The unsubscribe link of promotional emails: its token, its keys and whether it still ends a consent.
import { createHmac, timingSafeEqual } from "node:crypto";
import { PROMOTIONAL_CONSENTS, type PromotionalConsent } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";
import type { UnsubscribeKeys } from "../crypto/purpose-keys.js";

/**
 * The unsubscribe link of a promotional email (ADR 0297), the one way into the portal's API without
 * signing in. Its token names one membership, one kind of email and the consent record the email
 * was sent under, with an HMAC over all three and the unsubscribe key (ADR 0619, `UnsubscribeKeys`): it can
 * end that consent (or the newer wording the person agreed to in its place), nothing else, and it
 * shows no data. A consent the person gives again after ending one is a new one: an old email's
 * link doesn't end it (ADR 0354).
 *
 * Token: `v2.<kind>.<membership id>.<consent id>.<24 characters of base64url HMAC-SHA256>`.
 * Emails sent before carry `v1.<kind>.<membership id>.<mac>`: such a link still ends a consent that
 * was in force when the v2 links began (`unsubscribeLinksPerConsentSince`, migration 0401), never
 * one given afterwards. Links of either format signed before ADR 0619 keep working for good: their keys
 * (made from the root with the old labels) stay among the accepted ones.
 */

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const KINDS = PROMOTIONAL_CONSENTS.join("|");
const TOKEN_V2 = new RegExp(`^v2\\.(${KINDS})\\.(${UUID})\\.(${UUID})\\.([A-Za-z0-9_-]{24})$`);
const TOKEN_V1 = new RegExp(`^v1\\.(${KINDS})\\.(${UUID})\\.([A-Za-z0-9_-]{24})$`);

const macV1 = (key: Buffer, kind: PromotionalConsent, userId: string) =>
  createHmac("sha256", key).update(`v1\n${kind}\n${userId}`).digest().subarray(0, 18);
const macV2 = (key: Buffer, kind: PromotionalConsent, userId: string, consentId: string) =>
  createHmac("sha256", key).update(`v2\n${kind}\n${userId}\n${consentId}`).digest().subarray(0, 18);

/** A link's token, signed with the current unsubscribe key. */
export function unsubscribeToken(
  keys: UnsubscribeKeys,
  userId: string,
  kind: PromotionalConsent,
  consentId: string,
): string {
  return `v2.${kind}.${userId}.${consentId}.${macV2(keys.v2, kind, userId, consentId).toString("base64url")}`;
}

/** The old format, without the consent (emails sent before migration 0401); only tests still make one. */
export function unsubscribeTokenV1(keys: UnsubscribeKeys, userId: string, kind: PromotionalConsent): string {
  return `v1.${kind}.${userId}.${macV1(keys.v1Accepted[0]!, kind, userId).toString("base64url")}`;
}

export interface NamedConsent {
  userId: string;
  kind: PromotionalConsent;
  /** The consent record the email was sent under; null for a link of the old format. */
  consentId: string | null;
}

const same = (given: Buffer, expected: Buffer) => given.length === expected.length && timingSafeEqual(given, expected);

/** The membership, kind and consent a token names, or null when it isn't one of ours (compared in constant time). */
export function verifyUnsubscribeToken(keys: UnsubscribeKeys, token: string): NamedConsent | null {
  const v2 = TOKEN_V2.exec(token);
  if (v2) {
    const kind = v2[1] as PromotionalConsent;
    const given = Buffer.from(v2[4]!, "base64url");
    return keys.v2Accepted.some((key) => same(given, macV2(key, kind, v2[2]!, v2[3]!)))
      ? { userId: v2[2]!, kind, consentId: v2[3]! }
      : null;
  }
  const v1 = TOKEN_V1.exec(token);
  if (v1) {
    const kind = v1[1] as PromotionalConsent;
    const given = Buffer.from(v1[3]!, "base64url");
    return keys.v1Accepted.some((key) => same(given, macV1(key, kind, v1[2]!)))
      ? { userId: v1[2]!, kind, consentId: null }
      : null;
  }
  return null;
}

/**
 * Whether the link may end the consent in force now: the consent it was sent under is still in
 * force, or was only renewed to newer wording since (`replaced`), never ended otherwise in between.
 * A link of the old format counts from when the new links began, for a consent in force then.
 */
export async function unsubscribeLinkHolds(sql: Sql, tx: Tx, named: NamedConsent): Promise<boolean> {
  let since: Date | null = null;
  if (named.consentId) {
    const [c] = await tx<{ givenAt: Date }[]>`
      select given_at from person_consents where id = ${named.consentId} and user_id = ${named.userId} and kind = ${named.kind}`;
    since = c?.givenAt ?? null;
  } else {
    const [s] = await sql<{ start: Date | null }[]>`
      select (value #>> '{}')::timestamptz as start from platform_settings where key = 'unsubscribeLinksPerConsentSince'`;
    const start = s?.start ?? null;
    const [atStart] = start
      ? await tx`
      select 1 from person_consents where user_id = ${named.userId} and kind = ${named.kind}
        and given_at <= ${start} and (withdrawn_at is null or withdrawn_at > ${start})`
      : [];
    if (atStart) since = start;
  }
  if (!since) return false;
  const [inForce] =
    await tx`select 1 from person_consents where user_id = ${named.userId} and kind = ${named.kind} and withdrawn_at is null`;
  if (!inForce) return false;
  // Renewing to newer wording ends the old record and starts the new one at the same moment: one consent still.
  const [broken] = await tx`
    select 1 from person_consents where user_id = ${named.userId} and kind = ${named.kind}
      and withdrawn_at > ${since} and withdrawn_via is distinct from 'replaced'`;
  return !broken;
}

/** The link in the email: on the API's own address, which needs no session for this one route. */
export const unsubscribeLink = (
  apiUrl: string,
  keys: UnsubscribeKeys,
  userId: string,
  kind: PromotionalConsent,
  consentId: string,
) => `${apiUrl.replace(/\/$/, "")}/v1/unsubscribe/${unsubscribeToken(keys, userId, kind, consentId)}`;

/** The consent in force an email goes out under, for its link; null when there is none (then no such email goes). */
export async function consentInForce(tx: Sql | Tx, userId: string, kind: PromotionalConsent): Promise<string | null> {
  const [c] = await tx<
    { id: string }[]
  >`select id from person_consents where user_id = ${userId} and kind = ${kind} and withdrawn_at is null`;
  return c?.id ?? null;
}
