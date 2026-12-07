import { createHash, randomBytes } from "node:crypto";
import {
  CONSENT_KINDS,
  CONSENT_TEXTS,
  type ConsentEnding,
  type ConsentKind,
  type ConsentRecordView,
  type ConsentView,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import type { ObjectStore } from "../storage/store.js";
import { can, type Claims } from "../auth/plugin.js";
import type { Role } from "@academy/contracts";

/**
 * Consents that can be proven (Art. 7(1) GDPR, ADR 0293, 0297): each one is a record of which text,
 * in which version and language, the person agreed to, when and where, and when and how it ended. A
 * consent is given only by the person in their own session, never by an access token or by someone
 * else; it is withdrawn as easily, in the same place or under My account → Data (Art. 7(3)), and a
 * promotional email's consent also by the unsubscribe link in the email (ADR 0297).
 * Withdrawing stops what it allowed at once: recordings are deleted, the photo leaves the public
 * pages, the trainer listing goes, the organisation's offers and the companion's news email stop.
 * Choices carried over without their words ('unrecorded') were switched off by migration 0354
 * ('unproven'): the person agrees anew to the current text if they want it.
 */

/** The SHA-256 of a consent's English text, as the record keeps it. */
export const consentHash = (kind: ConsentKind) => createHash("sha256").update(CONSENT_TEXTS[kind].text).digest("hex");

export type ConsentVia = "account" | "booking" | "learning";

/** A membership a consent is for. */
export interface ConsentMembership {
  tenantId: string;
  userId: string;
  roles: Role[];
}

/** Whether the person behind this membership gave this consent and has not withdrawn it. */
export async function hasConsent(tx: Sql | Tx, userId: string, kind: ConsentKind): Promise<boolean> {
  const [r] =
    await tx`select 1 from person_consents where user_id = ${userId} and kind = ${kind} and withdrawn_at is null`;
  return !!r;
}

/**
 * Refuses a consent that is not the person's own act in their own session (ADR 0293). The person's own
 * learning app on their paired device is the person acting (ADR 0379); an agent's token never is.
 */
export const personActs = (user: Claims) => !user.ro && (!user.via || !!user.app);
export function requireOwnSession(user: Claims): void {
  if (!personActs(user))
    throw new HttpError(
      403,
      "consent_needs_person",
      "only you can give a consent, signed in yourself; an access token can't",
    );
}

/** Records a consent being given to the current text. Given again to a newer text, the old record ends ('replaced'). */
async function give(
  tx: Tx,
  m: ConsentMembership,
  kind: ConsentKind,
  opts: { version?: string; locale?: string; via: ConsentVia },
): Promise<void> {
  const current = CONSENT_TEXTS[kind].version;
  if (opts.version !== current)
    throw new HttpError(
      409,
      "consent_text_changed",
      "the text of this consent changed; reload the page and read it again",
    );
  const [open] = await tx<{ id: string; textVersion: string }[]>`
    select id, text_version from person_consents where user_id = ${m.userId} and kind = ${kind} and withdrawn_at is null for update`;
  if (open?.textVersion === current) return;
  if (open) await tx`update person_consents set withdrawn_at = now(), withdrawn_via = 'replaced' where id = ${open.id}`;
  await tx`
    insert into person_consents (tenant_id, user_id, kind, text_version, text_hash, locale, given_via)
    values (${m.tenantId}, ${m.userId}, ${kind}, ${current}, ${consentHash(kind)}, ${opts.locale ?? null}, ${opts.via})`;
}

/** Ends the consent in force, if any, saying how. */
async function withdraw(tx: Tx, userId: string, kind: ConsentKind, via: ConsentEnding): Promise<boolean> {
  const done =
    await tx`update person_consents set withdrawn_at = now(), withdrawn_via = ${via} where user_id = ${userId} and kind = ${kind} and withdrawn_at is null`;
  return done.count > 0;
}

const newAvatarKey = (tenantId: string, userId: string, ext: string) =>
  `avatars/${tenantId}/${userId}/${randomBytes(12).toString("base64url")}.${ext}`;

/** Copies a photo to a new private address, so its public links stop working; returns the move (the old file goes after commit). */
async function movePhoto(
  store: ObjectStore,
  tenantId: string,
  userId: string,
  key: string,
): Promise<{ from: string; to: string }> {
  const moved = { from: key, to: newAvatarKey(tenantId, userId, key.split(".").pop()!) };
  // The new address holds the photo before the change becomes visible.
  const stream = await store.get(moved.from);
  if (stream) await store.put(moved.to, stream);
  return moved;
}

/**
 * Gives or withdraws a consent of the person and applies it: the record and what it allows change
 * together, in one transaction. `ended` says how a withdrawal came (default: the person, in the
 * portal). Returns nothing; the caller reads the new state.
 */
export async function setConsent(
  deps: { sql: Sql; store?: ObjectStore },
  m: ConsentMembership,
  kind: ConsentKind,
  given: boolean,
  opts: { version?: string; locale?: string; via: ConsentVia; ended?: ConsentEnding },
): Promise<void> {
  if (given && kind === "trainer_listing" && !can({ roles: m.roles }, "teach"))
    throw new HttpError(403, "forbidden", "only trainers can be listed publicly");
  const { sql, store } = deps;
  const moved = await withTenant(sql, { tenantId: m.tenantId, userId: m.userId }, async (tx) => {
    if (given) await give(tx, m, kind, opts);
    else await withdraw(tx, m.userId, kind, opts.ended ?? "person");
    switch (kind) {
      case "keep_recordings":
        await tx`update users set keep_speaking_recordings = ${given}, keep_speaking_recordings_set_at = now() where id = ${m.userId}`;
        // Withdrawn: the recordings kept go at once.
        if (!given) await tx`delete from speaking_recordings where user_id = ${m.userId}`;
        return null;
      case "photo_public": {
        const [u] = await tx<
          { avatarKey: string | null; avatarPublic: boolean }[]
        >`select avatar_key, avatar_public from users where id = ${m.userId} for update`;
        if (!store) throw new Error("setConsent: the photo needs the object store");
        const moved =
          u!.avatarPublic && !given && u!.avatarKey ? await movePhoto(store, m.tenantId, m.userId, u!.avatarKey) : null;
        await tx`update users set avatar_public = ${given}, avatar_key = ${moved?.to ?? u!.avatarKey} where id = ${m.userId}`;
        // Given anew: a move still queued from the switch-off (migration 0354) is not needed any more.
        if (given) await tx`delete from avatar_rekeys where user_id = ${m.userId}`;
        return moved;
      }
      case "trainer_listing":
        await tx`
          insert into trainer_profiles (user_id, tenant_id, listed) values (${m.userId}, ${m.tenantId}, ${given})
          on conflict (user_id) do update set listed = excluded.listed, updated_at = now()`;
        return null;
      case "organisation_offers":
        await tx`update users set contact_consent_at = ${given ? new Date() : null} where id = ${m.userId}`;
        return null;
      case "course_recommendations":
        await tx`
          insert into companion_settings (user_id, tenant_id, notify_email) values (${m.userId}, ${m.tenantId}, ${given})
          on conflict (user_id) do update set notify_email = excluded.notify_email, updated_at = now()`;
        return null;
    }
  });
  if (moved) await store!.deletePrefix(moved.from);
}

/**
 * Moves the photos migration 0354 made private (their consent had no words on record) to new private
 * addresses, so links to them stop working. The photo itself stays. Runs on the owner connection.
 */
export async function rekeyPrivatePhotos(deps: { sql: Sql; store: ObjectStore }, max = 50): Promise<number> {
  const { sql, store } = deps;
  const queued = await sql<{ userId: string; tenantId: string }[]>`
    select q.user_id, u.tenant_id from avatar_rekeys q join users u on u.id = q.user_id order by q.queued_at limit ${max}`;
  let done = 0;
  for (const q of queued) {
    const moved = await withTenant(sql, { tenantId: q.tenantId, userId: q.userId }, async (tx) => {
      const [u] = await tx<
        { avatarKey: string | null; avatarPublic: boolean }[]
      >`select avatar_key, avatar_public from users where id = ${q.userId} for update`;
      await tx`delete from avatar_rekeys where user_id = ${q.userId}`;
      if (!u || u.avatarPublic || !u.avatarKey) return null;
      const m = await movePhoto(store, q.tenantId, q.userId, u.avatarKey);
      await tx`update users set avatar_key = ${m.to} where id = ${q.userId}`;
      return m;
    });
    if (moved) await store.deletePrefix(moved.from);
    done++;
  }
  return done;
}

/** Records the consent given at a booking, inside the transaction that creates the membership. */
export async function recordConsentAtBooking(
  tx: Tx,
  m: { tenantId: string; userId: string },
  kind: ConsentKind,
  opts: { version?: string; locale?: string },
): Promise<void> {
  await give(tx, { ...m, roles: [] }, kind, { ...opts, via: "booking" });
}

/** The consents that apply to a membership: those it can give, and those in force. */
function kindsFor(roles: Role[], external: boolean): ConsentKind[] {
  return CONSENT_KINDS.filter((k) => {
    if (k === "trainer_listing") return can({ roles }, "teach");
    // The organisation's offers are asked of the learners from its catalog (ADR 0023).
    if (k === "organisation_offers") return external;
    return true;
  });
}

/** My consents across my memberships, and their history (My account → Data). */
export async function consentsOfAccount(
  sql: Sql,
  accountId: string,
): Promise<{ consents: ConsentView[]; history: ConsentRecordView[] }> {
  const members = await sql<{ id: string; roles: Role[]; external: boolean; organisation: string }[]>`
    select u.id, u.roles, u.external, t.name as organisation from users u join tenants t on t.id = u.tenant_id
    where u.account_id = ${accountId} and u.erased_at is null order by t.name`;
  if (!members.length) return { consents: [], history: [] };
  const rows = await sql<
    {
      userId: string;
      kind: ConsentKind;
      textVersion: string;
      locale: string | null;
      givenAt: Date;
      givenVia: ConsentRecordView["givenVia"];
      withdrawnAt: Date | null;
      withdrawnVia: ConsentEnding | null;
    }[]
  >`
    select user_id, kind, text_version, locale, given_at, given_via, withdrawn_at, withdrawn_via from person_consents
    where user_id in ${sql(members.map((m) => m.id))} order by given_at desc, withdrawn_at desc nulls first`;
  const org = new Map(members.map((m) => [m.id, m.organisation]));
  const consents: ConsentView[] = [];
  for (const m of members) {
    const mine = rows.filter((r) => r.userId === m.id);
    const open = mine.filter((r) => !r.withdrawnAt);
    const kinds = new Set<ConsentKind>([...kindsFor(m.roles, m.external), ...open.map((r) => r.kind)]);
    for (const kind of CONSENT_KINDS.filter((k) => kinds.has(k))) {
      const r = open.find((x) => x.kind === kind);
      // The latest record of the kind: switched off for lack of proof, and not given again since.
      const latest = mine.find((x) => x.kind === kind);
      consents.push({
        kind,
        membershipId: m.id,
        organisation: m.organisation,
        given: !!r,
        givenAt: r?.givenAt.toISOString() ?? null,
        version: r?.textVersion ?? null,
        currentVersion: CONSENT_TEXTS[kind].version,
        suspendedAt: !r && latest?.withdrawnVia === "unproven" ? (latest.withdrawnAt?.toISOString() ?? null) : null,
      });
    }
  }
  const history: ConsentRecordView[] = rows.slice(0, 200).map((r) => ({
    kind: r.kind,
    organisation: org.get(r.userId) ?? "",
    version: r.textVersion,
    locale: r.locale,
    givenAt: r.givenAt.toISOString(),
    givenVia: r.givenVia,
    withdrawnAt: r.withdrawnAt?.toISOString() ?? null,
    withdrawnVia: r.withdrawnVia,
  }));
  return { consents, history };
}
