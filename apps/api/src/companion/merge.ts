/**
 * A free learner's companion data from their organisations into their one memory, the platform's
 * (ADR 0352, migration 0399). Until then a free learner had one companion memory in their own
 * session (the learner record in the personal academy, ADR 0340) and another one in each
 * organisation they learn with. Each value of the vault is sealed under a key per membership,
 * bound to the person and the field (ADR 0138), so each is opened with the membership's key and
 * sealed again under the record's; the rows keep their ids, so whatever points at them (a wish's
 * course order, a session's evidence, the Teams or Slack bot's link to its conversation) still does.
 *
 * Nothing is overwritten: where an entry clashes with one the record already has, both are kept
 * (two notes, two texts joined) or, where only one can stay (a setting, a language's levels, the
 * same course twice on the path), they are merged without losing what either knew; a setting keeps
 * the more protective choice. One person per transaction, on the owner connection: a move between
 * two of the same person's records can't be done as either alone under the vault's row rules
 * (ADR 0138), so it reads and writes that person's rows only, and decrypts nothing into logs.
 * Idempotent: done entries leave `companion_merge_pending`, and running it again finds nothing.
 */

import { can, cefrLevels, type Role } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";
import { KeyDestroyedError, KeyUnavailableError } from "../crypto/kms.js";
import type { PersonKeyring } from "../crypto/person-keys.js";
import { companionRecord, freeLearnersHere } from "./home.js";
import { mergeLock } from "./merge-lock.js";

/** Fields sealed under the person's key, per table: text columns and JSON columns. */
const SEALED: { table: string; column: string; json: boolean; key?: string }[] = [
  { table: "mentor_conversations", column: "title", json: false },
  { table: "mentor_messages", column: "text", json: false },
  { table: "mentor_messages", column: "api_content", json: true },
  { table: "mentor_messages", column: "sealed_refs", json: true },
  { table: "mentor_messages", column: "ui", json: true },
  { table: "companion_summaries", column: "text", json: false, key: "conversation_id" },
  { table: "companion_memories", column: "text", json: false },
  { table: "companion_wishes", column: "brief", json: true },
  { table: "companion_notices", column: "text", json: false },
  { table: "companion_path_steps", column: "reason", json: false },
  { table: "companion_placements", column: "questions", json: true },
  { table: "language_sessions", column: "plan", json: true },
  { table: "language_sessions", column: "learned", json: true },
  { table: "language_evidence", column: "detail", json: true },
];
/** Tables whose rows just move, in an order that keeps their links: each row keeps its id. */
const MOVED = [
  "mentor_conversations",
  "mentor_messages",
  "companion_summaries",
  "companion_memories",
  "companion_wishes",
  "companion_notices",
  "companion_placements",
  "language_sessions",
  "language_evidence",
];

interface From {
  tenantId: string;
  userId: string;
}
interface To {
  tenantId: string;
  userId: string;
}

/** One move's parties: the transaction, the person's keyring, the membership moved from and the record moved to. */
interface Move {
  tx: Tx;
  keys: PersonKeyring;
  from: From;
  to: To;
}

/**
 * Opens one value under the membership's key and seals it under the record's, ready for a query
 * parameter; a value no key opens any more stays as it is (it reads as "encrypted" there too).
 */
async function reseal(m: Move, field: string, value: unknown, json: boolean): Promise<{ v: unknown }> {
  const { tx, keys, from, to } = m;
  let out: unknown = value;
  try {
    out = json
      ? await keys.sealJson(
          tx,
          to.userId,
          field,
          await keys.openJson(tx, { tenantId: from.tenantId, userId: from.userId, field, purpose: "reseal" }, value),
        )
      : await keys.encrypt(
          tx,
          to.userId,
          field,
          await keys.decrypt(
            tx,
            { tenantId: from.tenantId, userId: from.userId, field, purpose: "reseal" },
            value as string,
          ),
        );
  } catch (err) {
    if (!(err instanceof KeyDestroyedError)) throw err;
  }
  return { v: json ? tx.json(out as never) : out };
}

const open = async (tx: Tx, keys: PersonKeyring, p: From, field: string, value: unknown): Promise<unknown> => {
  try {
    return await keys.openJson(tx, { tenantId: p.tenantId, userId: p.userId, field, purpose: "reseal" }, value);
  } catch (err) {
    if (err instanceof KeyDestroyedError) return null;
    throw err;
  }
};

/** A language's levels, two profiles of the same language merged: a known level wins over unknown; where both know one, the one updated later. */
interface LanguageProfile {
  helpLanguage?: string;
  goals?: string[];
  purpose?: string | null;
  skills?: Record<string, string>;
  source?: string;
}
function mergeLanguage(home: LanguageProfile, other: LanguageProfile, homeNewer: boolean): LanguageProfile {
  const skills: Record<string, string> = {};
  for (const k of new Set([...Object.keys(home.skills ?? {}), ...Object.keys(other.skills ?? {})])) {
    const a = home.skills?.[k],
      b = other.skills?.[k];
    const known = (x?: string) => !!x && x !== "unknown" && (cefrLevels as readonly string[]).includes(x);
    skills[k] = known(a) && known(b) ? (homeNewer ? a! : b!) : known(a) ? a! : known(b) ? b! : (a ?? b ?? "unknown");
  }
  return {
    ...other,
    ...home,
    goals: [...new Set([...(home.goals ?? []), ...(other.goals ?? [])])].slice(0, 20),
    purpose: home.purpose ?? other.purpose ?? null,
    skills,
    source: home.source && home.source !== "none" ? home.source : (other.source ?? "none"),
  };
}

/** Two texts of the profile: both kept, the record's first. */
const both = (a: string, b: string, max: number, sep: string) =>
  (!b.trim() || a.trim() === b.trim() ? a : !a.trim() ? b : `${a}${sep}${b}`).slice(0, max);

/** A course notice of the organisation's own course kept only the wish's topic: its title goes with it now, as for courses elsewhere. */
async function titleCourseNotices({ tx, keys, from }: Move): Promise<void> {
  const courseNotices = await tx<{ id: string; text: string; title: string }[]>`
    select n.id, n.text, c.title from companion_notices n join courses c on c.id = n.course_id where n.user_id = ${from.userId} and n.course_id is not null
  `;
  for (const n of courseNotices) {
    try {
      const plain = await keys.decrypt(
        tx,
        { tenantId: from.tenantId, userId: from.userId, field: "companion_notices.text", purpose: "reseal" },
        n.text,
      );
      if (!plain.includes("\n"))
        await tx`update companion_notices set text = ${await keys.encrypt(tx, from.userId, "companion_notices.text", `${plain}\n${n.title}`)} where id = ${n.id}`;
    } catch (err) {
      if (!(err instanceof KeyDestroyedError)) throw err;
    }
  }
}

/** The path: a course already on the record's path stays there once, keeping a reason it lacked. */
async function mergePath(m: Move): Promise<void> {
  const { tx, from, to } = m;
  const steps = await tx<{ id: string; courseId: string; reason: string | null; position: number }[]>`
    select id, course_id, reason, position from companion_path_steps where user_id = ${from.userId} order by position
  `;
  const [tail] = await tx<{ last: number }[]>`
    select coalesce(max(position), 0)::int as last from companion_path_steps where user_id = ${to.userId}
  `;
  if (!tail) throw new Error("could not read the last learning path position during the companion merge");
  for (const [i, s] of steps.entries()) {
    const [there] = await tx<
      { id: string; reason: string | null }[]
    >`select id, reason from companion_path_steps where user_id = ${to.userId} and course_id = ${s.courseId}`;
    if (there) {
      if (!there.reason && s.reason)
        await tx`update companion_path_steps set reason = ${(await reseal(m, "companion_path_steps.reason", s.reason, false)).v as string} where id = ${there.id}`;
      await tx`delete from companion_path_steps where id = ${s.id}`;
    } else {
      await tx`update companion_path_steps set position = ${tail.last + i + 1} where id = ${s.id}`;
    }
  }
}

/** Every sealed value, opened and sealed again under the record's key; then the rows move. Returns the rows moved. */
async function resealAndMove(m: Move): Promise<number> {
  const { tx, from, to } = m;
  let moved = 0;
  for (const f of SEALED) {
    const key = f.key ?? "id";
    const rows = await tx<{ id: string; value: unknown }[]>`
      select ${tx(key)} as id, ${tx(f.column)} as value from ${tx(f.table)} where user_id = ${from.userId} and ${tx(f.column)} is not null`;
    for (const r of rows) {
      await tx`update ${tx(f.table)} set ${tx(f.column)} = ${(await reseal(m, `${f.table}.${f.column}`, r.value, f.json)).v as string} where ${tx(key)} = ${r.id}`;
    }
  }
  for (const table of [...MOVED, "companion_path_steps"]) {
    moved += (
      await tx`update ${tx(table)} set tenant_id = ${to.tenantId}, user_id = ${to.userId} where user_id = ${from.userId}`
    ).count;
  }
  return moved;
}

/** Languages: one profile per language; two of the same are merged. Returns the rows moved. */
async function mergeLanguages(m: Move): Promise<number> {
  const { tx, keys, from, to } = m;
  let moved = 0;
  const languages = await tx<
    { id: string; language: string; profile: unknown; placedAt: Date | null; updatedAt: Date }[]
  >`
    select id, language, profile, placed_at, updated_at from language_profiles where user_id = ${from.userId}`;
  for (const l of languages) {
    const [there] = await tx<{ id: string; profile: unknown; placedAt: Date | null; updatedAt: Date }[]>`
      select id, profile, placed_at, updated_at from language_profiles where user_id = ${to.userId} and language = ${l.language}`;
    if (!there) {
      await tx`update language_profiles set profile = ${(await reseal(m, "language_profiles.profile", l.profile, true)).v as string}, tenant_id = ${to.tenantId}, user_id = ${to.userId} where id = ${l.id}`;
      moved++;
      continue;
    }
    const mine = (await open(tx, keys, to, "language_profiles.profile", there.profile)) as LanguageProfile | null;
    const theirs = (await open(tx, keys, from, "language_profiles.profile", l.profile)) as LanguageProfile | null;
    if (mine && theirs) {
      const merged = mergeLanguage(mine, theirs, there.updatedAt >= l.updatedAt);
      await tx`update language_profiles set profile = ${tx.json((await keys.sealJson(tx, to.userId, "language_profiles.profile", merged)) as never)},
        placed_at = greatest(placed_at, ${l.placedAt}), updated_at = now() where id = ${there.id}`;
      await tx`delete from language_profiles where id = ${l.id}`;
    } else if (!mine && theirs) {
      // The record's own can't be read any more: the readable one takes its place.
      await tx`delete from language_profiles where id = ${there.id}`;
      await tx`update language_profiles set profile = ${(await reseal(m, "language_profiles.profile", l.profile, true)).v as string}, tenant_id = ${to.tenantId}, user_id = ${to.userId} where id = ${l.id}`;
    } else {
      await tx`delete from language_profiles where id = ${l.id}`;
    }
    moved++;
  }
  return moved;
}

/** Settings: one row; the more protective choice of the two. Returns the rows moved. */
async function mergeSettings({ tx, from, to }: Move): Promise<number> {
  const [mySettings] = await tx`select 1 from companion_settings where user_id = ${to.userId}`;
  if (mySettings) {
    const done = await tx`
      update companion_settings h set
        memory_paused = h.memory_paused or o.memory_paused,
        retention_days = case when h.retention_days is null then o.retention_days when o.retention_days is null then h.retention_days else least(h.retention_days, o.retention_days) end,
        record_evidence = h.record_evidence and o.record_evidence,
        notified_at = greatest(h.notified_at, o.notified_at),
        updated_at = now()
      from companion_settings o where h.user_id = ${to.userId} and o.user_id = ${from.userId}`;
    await tx`delete from companion_settings where user_id = ${from.userId}`;
    return done.count;
  }
  return (
    await tx`update companion_settings set tenant_id = ${to.tenantId}, user_id = ${to.userId} where user_id = ${from.userId}`
  ).count;
}

/** The role aimed for named one of that organisation's roles, meaningless on the platform: kept as a note. Returns the rows moved. */
async function careerAsNote({ tx, keys, from, to }: Move, memberOf: string): Promise<number> {
  let moved = 0;
  const [career] = await tx<
    { target: string | null }[]
  >`select target_profile as target from companion_career where user_id = ${from.userId}`;
  if (career?.target) {
    try {
      const id = await keys.decrypt(
        tx,
        { tenantId: from.tenantId, userId: from.userId, field: "companion_career.target_profile", purpose: "reseal" },
        career.target,
      );
      const [profile] = await tx<{ name: string }[]>`select name from job_profiles where id::text = ${id}`;
      if (profile) {
        await tx`
          insert into companion_memories (tenant_id, user_id, kind, text, source)
          values (${to.tenantId}, ${to.userId}, 'career', ${await keys.encrypt(tx, to.userId, "companion_memories.text", `Aims for the role "${profile.name}" at ${memberOf}.`.slice(0, 300))}, 'manual')`;
        moved++;
      }
    } catch (err) {
      if (!(err instanceof KeyDestroyedError)) throw err;
    }
  }
  await tx`delete from companion_career where user_id = ${from.userId}`;
  return moved;
}

/** The learner profile (not sealed): one row; both texts kept. Returns the rows moved. */
async function mergeLearnerProfile({ tx, from, to }: Move): Promise<number> {
  const [theirProfile] = await tx<
    { level: string | null; interests: string; background: string }[]
  >`select level, interests, background from learner_profiles where user_id = ${from.userId}`;
  if (!theirProfile) return 0;
  const [mine] = await tx<
    { level: string | null; interests: string; background: string }[]
  >`select level, interests, background from learner_profiles where user_id = ${to.userId}`;
  if (mine) {
    await tx`update learner_profiles set level = ${mine.level ?? theirProfile.level}, interests = ${both(mine.interests, theirProfile.interests, 500, "; ")},
      background = ${both(mine.background, theirProfile.background, 1000, "\n")}, updated_at = now() where user_id = ${to.userId}`;
    await tx`delete from learner_profiles where user_id = ${from.userId}`;
  } else {
    await tx`update learner_profiles set tenant_id = ${to.tenantId}, user_id = ${to.userId} where user_id = ${from.userId}`;
  }
  return 1;
}

/** Moves one membership's companion data into the record's. Returns how many rows moved (no content). */
export async function mergeOne(tx: Tx, keys: PersonKeyring, from: From, to: To): Promise<number> {
  const m: Move = { tx, keys, from, to };
  let moved = 0;
  const memberOf =
    (await tx<{ name: string }[]>`select name from tenants where id = ${from.tenantId}`)[0]?.name ?? "an organisation";

  // Conversations about a course or the knowledge stay bound to that organisation's material.
  await tx`update mentor_conversations set context_tenant_id = coalesce(context_tenant_id, case when course_id is not null or scope = 'knowledge' then tenant_id end) where user_id = ${from.userId}`;

  await titleCourseNotices(m);
  await mergePath(m);
  moved += await resealAndMove(m);
  moved += await mergeLanguages(m);
  moved += await mergeSettings(m);
  moved += await careerAsNote(m, memberOf);

  // Work for later (ids only): the record's own job of a kind wins; the rest runs on the platform's AI.
  await tx`
    delete from companion_jobs j where j.user_id = ${from.userId}
      and exists (select 1 from companion_jobs h where h.user_id = ${to.userId} and h.kind = j.kind and h.conversation_id is not distinct from j.conversation_id)`;
  moved += (
    await tx`update companion_jobs set tenant_id = ${to.tenantId}, user_id = ${to.userId}, platform = true where user_id = ${from.userId}`
  ).count;

  // Whom the radar looks at.
  const watched = await tx`delete from companion_watchers where user_id = ${from.userId} returning 1`;
  if (watched.count)
    await tx`insert into companion_watchers (tenant_id, user_id) values (${to.tenantId}, ${to.userId}) on conflict do nothing`;

  moved += await mergeLearnerProfile(m);

  // Course orders the platform sold them (not an organisation's own orders): listed with the wish they came from.
  moved += (
    await tx`update course_orders set tenant_id = ${to.tenantId}, user_id = ${to.userId} where user_id = ${from.userId} and pay <> 'organisation'`
  ).count;
  // Their old values are sealed under the record's key now.
  await tx`delete from companion_vault_pending where user_id = ${from.userId}`;
  return moved;
}

/**
 * Works through `companion_merge_pending` (migration 0399). An entry whose membership is no free
 * learner's (a staff role there, erased, an organisation's own account) just goes. When the key
 * service can't be reached, or anything else fails for that person, the entry stays for the next
 * start and the others go on.
 */
export async function mergeIntoPlatformMemory(
  sql: Sql,
  keys: PersonKeyring,
  academy: () => Promise<{ tenantId: string }>,
  log: { info(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void },
): Promise<number> {
  const pending = await sql<
    { userId: string; accountId: string }[]
  >`select user_id, account_id from companion_merge_pending order by queued_at, user_id`;
  if (!pending.length) return 0;
  if (!(await freeLearnersHere(sql))) {
    await sql`delete from companion_merge_pending`;
    return 0;
  }
  let people = 0;
  for (const p of pending) {
    const [u] = await sql<{ tenantId: string; roles: Role[]; ok: boolean }[]>`
      select u.tenant_id, u.roles, (u.external and u.erased_at is null and a.tenant_id is null
        and not exists (select 1 from personal_academies x where x.tenant_id = u.tenant_id)) as ok
      from users u join accounts a on a.id = u.account_id where u.id = ${p.userId} and u.account_id = ${p.accountId}`;
    const staff =
      !!u &&
      (can({ roles: u.roles }, "teach") || can({ roles: u.roles }, "mentor") || can({ roles: u.roles }, "manageOrg"));
    if (!u?.ok || staff) {
      await sql`delete from companion_merge_pending where user_id = ${p.userId}`;
      continue;
    }
    const tenantId = u.tenantId;
    try {
      const record = await companionRecord(sql, academy, p.accountId);
      if (!record) {
        log.warn(
          { userId: p.userId },
          "companion memory: no platform record for this free learner (suspended or erased); left for later",
        );
        continue;
      }
      const moved = await sql.begin(async (tx) => {
        // The workers that write for this membership wait for it (`outsideMerge`).
        await mergeLock(tx, p.accountId);
        const [still] = await tx`select 1 from companion_merge_pending where user_id = ${p.userId} for update`;
        if (!still) return 0;
        const n = await mergeOne(
          tx,
          keys,
          { tenantId, userId: p.userId },
          { tenantId: record.tenantId, userId: record.id },
        );
        await tx`delete from companion_merge_pending where user_id = ${p.userId}`;
        return n;
      });
      people++;
      log.info(
        { userId: p.userId, rows: moved },
        "companion memory: an organisation's companion data merged into the platform memory",
      );
    } catch (err) {
      if (err instanceof KeyUnavailableError) {
        log.warn(
          { userId: p.userId },
          "companion memory: the key service is unavailable; trying again at the next start",
        );
        continue;
      }
      // One person's failure doesn't hold up everyone after them: their entry stays for the next start.
      // The error's kind and message only, never the values it was working on.
      const e =
        err instanceof Error
          ? { name: err.name, message: err.message, code: (err as { code?: unknown }).code }
          : { message: String(err) };
      log.warn(
        { userId: p.userId, err: e },
        "companion memory: moving this person's companion data failed; left for the next start",
      );
    }
  }
  return people;
}
