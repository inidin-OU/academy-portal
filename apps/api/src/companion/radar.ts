/**
 * The companion speaks up (ADR 0145): a new course that fits one of the person's wishes, a
 * learning path that has rested for a week. Notices live in the person's vault; an email says
 * only that there is something new. The workers know whom to look at from `companion_watchers`
 * (ids only) and act as each person.
 */

import type { CompanionNotice } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";
import type { PersonKeyring } from "../crypto/person-keys.js";
import type { Mailer } from "../mail/mailer.js";
import type { UnsubscribeKeys } from "../crypto/purpose-keys.js";
import { renderMail } from "../mail/templates.js";
import { mailPortrait, withPortrait } from "../mail/mascot.js";
import { asPerson, settingsOf, type Person } from "./memory.js";
import { wishTerms } from "./courses.js";
import { wishesOf } from "./plan.js";
import { indexPublicCourses } from "./catalog.js";
import type { CommonsStore } from "../commons/store.js";
import { profilingOff, restricts } from "../policy/person-rights.js";
import { consentInForce, unsubscribeLink } from "../mail/unsubscribe.js";
import { outsideMerge } from "./merge-lock.js";

const F_NOTICE = "companion_notices.text";
/** At most this many course notices per person and week. */
const COURSES_PER_WEEK = 2;
const WEEK = "7 days";

/** After a notice: an email that there is news, as a job of its own (at most one a day). */
async function scheduleMail(tx: Tx, p: Person): Promise<void> {
  await tx`
    insert into companion_jobs (tenant_id, user_id, kind, due_at) values (${p.tenantId}, ${p.userId}, 'mail', now() + interval '5 minutes')
    on conflict (kind, user_id, conversation_id) do nothing
  `;
}

/** Whether any word of a wish starts a word of the course's title or summary. */
export function touches(terms: string[], text: string): boolean {
  const words = text.toLowerCase().match(/[\p{L}\p{N}#+.]{3,}/gu) ?? [];
  return terms.some((t) => words.some((w) => w.startsWith(t)));
}

/** The person's notices, newest first, at most `limit`. */
export async function noticesOf(tx: Tx, keys: PersonKeyring, p: Person, limit = 50): Promise<CompanionNotice[]> {
  const rows = await tx<
    {
      id: string;
      kind: CompanionNotice["kind"];
      courseId: string | null;
      courseTitle: string | null;
      wishId: string | null;
      text: string;
      createdAt: Date;
      readAt: Date | null;
    }[]
  >`
    select n.id, n.kind, n.course_id, c.title as course_title, n.wish_id, n.text, n.created_at, n.read_at
    from companion_notices n left join courses c on c.id = n.course_id
    where n.user_id = ${p.userId} and n.dismissed_at is null
    order by n.created_at desc limit ${limit}
  `;
  const out: CompanionNotice[] = [];
  for (const r of rows) {
    // Courses of other organisations (the public catalog) aren't visible here: the notice keeps their title after the topic.
    const [topic, title] = (
      await keys.decryptOr(tx, { tenantId: p.tenantId, userId: p.userId, field: F_NOTICE }, r.text, "")
    ).split("\n");
    out.push({
      id: r.id,
      kind: r.kind,
      courseId: r.courseId,
      courseTitle: r.courseTitle ?? title ?? null,
      wishId: r.wishId,
      topic: topic || null,
      createdAt: r.createdAt.toISOString(),
      read: r.readAt !== null,
    });
  }
  return out;
}

/** Puts a notice in the person's vault and schedules the email, unless it's one too many. */
export async function leaveNotice(
  tx: Tx,
  keys: PersonKeyring,
  p: Person,
  n: { kind: CompanionNotice["kind"]; courseId?: string; wishId?: string; topic: string },
): Promise<boolean> {
  // Recommendations and reminders from behaviour: none for a person who objected to profiling or
  // restricted evaluation (ADR 0293, 0297); no reminders while they restrict reminders.
  if (await profilingOff(tx, p.userId)) return false;
  if (n.kind !== "course" && (await restricts(tx, p.userId, "reminders"))) return false;
  if (n.kind === "course") {
    const [{ recent }] = (await tx`
      select count(*)::int as recent from companion_notices where user_id = ${p.userId} and kind = 'course' and created_at > now() - ${WEEK}::interval
    `) as unknown as [{ recent: number }];
    if (recent >= COURSES_PER_WEEK) return false;
  }
  const res = await tx`
    insert into companion_notices (tenant_id, user_id, kind, course_id, wish_id, text)
    values (${p.tenantId}, ${p.userId}, ${n.kind}, ${n.courseId ?? null}, ${n.wishId ?? null}, ${await keys.encrypt(tx, p.userId, F_NOTICE, n.topic)})
    on conflict do nothing
  `;
  if (res.count) await scheduleMail(tx, p);
  return res.count > 0;
}

/** Whether the radar still looks at this membership: the move (ADR 0352) takes its watcher row to the record. */
const watching = async (sql: Sql, userId: string) =>
  (await sql`select 1 from companion_watchers where user_id = ${userId}`).length > 0;

/**
 * The course radar: courses published since the last look, compared with the wishes of the people
 * who can reach them (in the course's organisation; for a publicly listed course also the
 * platform's own learners in the same cell). By words, on the platform's side: no AI is asked.
 */
export async function runRadar(sql: Sql, keys: PersonKeyring): Promise<number> {
  const [state] = await sql<{ scannedTo: Date }[]>`select scanned_to from companion_radar_state`;
  const now = new Date();
  const courses = await sql<{ id: string; tenantId: string; title: string; summary: string | null; listed: boolean }[]>`
    select id, tenant_id, title, summary, listed_publicly as listed from courses
    where status = 'published' and deactivated_at is null and trashed_at is null and published_at > ${state!.scannedTo} and published_at <= ${now}
    order by published_at limit 200
  `;
  const scannedTo =
    courses.length === 200
      ? (await sql<{ at: Date }[]>`select published_at as at from courses where id = ${courses.at(-1)!.id}`)[0]!.at
      : now;
  let sent = 0;
  for (const c of courses) {
    // A free learner's one memory (ADR 0352) also hears of a course of another organisation they are
    // booked into or learn in there (`mine`): read for that enrolment of their account only.
    const reaches = () => sql`(w.tenant_id = ${c.tenantId}
         or (${c.listed} and w.tenant_id <> ${c.tenantId}
             and exists (select 1 from users u where u.id = w.user_id and u.external)
             and (select cell_id from tenants where id = w.tenant_id) = (select cell_id from tenants where id = ${c.tenantId}))
         or (w.tenant_id <> ${c.tenantId} and ${ownElsewhere(sql, c.id, c.tenantId)}))`;
    const people = await sql<
      { tenantId: string; userId: string }[]
    >`select w.tenant_id, w.user_id from companion_watchers w where ${reaches()}`;
    const look = (person: { tenantId: string; userId: string }) =>
      asPerson(sql, person, async (tx) => {
        const own = person.tenantId === c.tenantId;
        // In its organisation, only who may take it; elsewhere, the public catalog is open to them.
        if (own) {
          const [ok] = await tx<
            { ok: boolean }[]
          >`select (course_access(${c.id}, ${person.userId}) or ${c.listed}) as ok`;
          if (!ok?.ok) return 0;
        }
        const wishes = (await wishesOf(tx, keys, person)).filter((w) => w.status !== "open" && w.status !== "dropped");
        const radar = new Set(
          (await tx<{ id: string }[]>`select id from companion_wishes where user_id = ${person.userId} and radar`).map(
            (r) => r.id,
          ),
        );
        const hit = wishes.find((w) => radar.has(w.id) && touches(wishTerms(w.wish), `${c.title} ${c.summary ?? ""}`));
        if (!hit) return 0;
        return (await leaveNotice(tx, keys, person, {
          kind: "course",
          courseId: own ? c.id : undefined,
          wishId: hit.id,
          topic: own ? (hit.wish.topic ?? "") : `${hit.wish.topic ?? ""}\n${c.title}`,
        }))
          ? 1
          : 0;
      });
    for (const person of people) {
      // Read before the person's lock: the move (ADR 0352) may have taken the membership's wishes into
      // the record meanwhile. Then the record looks instead, if the course reaches it and it wasn't listed.
      const moved = await outsideMerge(sql, person.userId, async () => {
        if (!(await watching(sql, person.userId))) return true;
        sent += await look(person);
        return false;
      });
      if (!moved) continue;
      const [record] = await sql<{ tenantId: string; userId: string }[]>`
        select w.tenant_id, w.user_id from companion_watchers w join users r on r.id = w.user_id join personal_academies pa on pa.tenant_id = r.tenant_id
        where r.account_id = (select account_id from users where id = ${person.userId}) and ${reaches()}`;
      if (record && !people.some((p) => p.userId === record.userId)) sent += await look(record);
    }
  }
  await sql`update companion_radar_state set scanned_to = ${scannedTo}`;
  return sent;
}

/**
 * Whether the companion record's account (ADR 0352) is booked into or learns in this course at the
 * course's organisation, through a membership of its own there (`course_access`): a condition on a
 * `companion_watchers w` row, on the owner connection.
 */
const ownElsewhere = (sql: Sql, courseId: string, tenantId: string) => sql`exists (
  select 1 from users r join personal_academies pa on pa.tenant_id = r.tenant_id
    join users m on m.account_id = r.account_id and m.tenant_id = ${tenantId} and m.external and m.erased_at is null
  where r.id = w.user_id and course_access(${courseId}, m.id))`;

/**
 * Progress in the last week on these path courses through the account's own memberships at other
 * organisations, where it is booked into or learns in the course (ADR 0352). Read on the owner
 * connection, for those enrolments only.
 */
async function activeElsewhere(sql: Sql, recordId: string, courseIds: string[]): Promise<boolean> {
  if (!courseIds.length) return false;
  const [r] = await sql<{ active: boolean }[]>`
    select exists (
      select 1 from users rec join personal_academies pa on pa.tenant_id = rec.tenant_id
        join users m on m.account_id = rec.account_id and m.tenant_id <> rec.tenant_id and m.external and m.erased_at is null
        join lo_progress pr on pr.user_id = m.id
        join learning_objects lo on lo.id = pr.learning_object_id join course_modules cm on cm.id = lo.module_id
        join courses c on c.id = cm.course_id and c.tenant_id = m.tenant_id
      where rec.id = ${recordId} and c.id = any(${courseIds}::uuid[]) and course_access(c.id, m.id) and pr.updated_at > now() - ${WEEK}::interval
    ) as active`;
  return r?.active ?? false;
}

/** A learning path untouched for a week gets a reminder, at most one a week. */
export async function remindPaths(sql: Sql, keys: PersonKeyring): Promise<number> {
  const people = await sql<{ tenantId: string; userId: string }[]>`select tenant_id, user_id from companion_watchers`;
  let sent = 0;
  for (const person of people) {
    sent += await outsideMerge(sql, person.userId, async () => {
      // Moved into the record (ADR 0352) since the list was read: the record's path is looked at next time.
      if (!(await watching(sql, person.userId))) return 0;
      return asPerson(sql, person, async (tx) => {
        const [s] = await tx<{ open: number; active: boolean; reminded: boolean }[]>`
        select
          (select count(*)::int from companion_path_steps where user_id = ${person.userId} and done_at is null) as open,
          exists (
            select 1 from lo_progress pr join learning_objects lo on lo.id = pr.learning_object_id join course_modules m on m.id = lo.module_id
            join companion_path_steps s on s.course_id = m.course_id and s.user_id = ${person.userId}
            where pr.user_id = ${person.userId} and pr.updated_at > now() - ${WEEK}::interval
          ) as active,
          exists (select 1 from companion_notices where user_id = ${person.userId} and kind = 'path_reminder' and created_at > now() - ${WEEK}::interval) as reminded
      `;
        const [first] = await tx<
          { at: Date }[]
        >`select min(added_at) as at from companion_path_steps where user_id = ${person.userId} and done_at is null`;
        // A path added in the last week isn't resting yet.
        if (!s || !s.open || s.active || s.reminded || !first?.at || first.at > new Date(Date.now() - 7 * 86_400_000))
          return 0;
        // A free learner's path holds courses they learn in at other organisations (ADR 0352): their progress there counts too.
        const steps = (
          await tx<
            { courseId: string }[]
          >`select course_id from companion_path_steps where user_id = ${person.userId} and done_at is null`
        ).map((r) => r.courseId);
        if (await activeElsewhere(sql, person.userId, steps)) return 0;
        return (await leaveNotice(tx, keys, person, { kind: "path_reminder", topic: "" })) ? 1 : 0;
      });
    });
  }
  return sent;
}

/** Looks for fitting new courses every few minutes and for resting paths a few times a day. */
export class CompanionRadar {
  private timers: NodeJS.Timeout[] = [];
  private running = false;

  constructor(
    private readonly deps: {
      sql: Sql;
      keys: PersonKeyring;
      store?: CommonsStore;
      log: { error(obj: unknown, msg?: string): void };
    },
  ) {}

  start(): void {
    const every = (ms: number, fn: () => Promise<unknown>) => {
      const t = setInterval(() => void this.once(fn), ms);
      t.unref();
      this.timers.push(t);
    };
    every(5 * 60_000, () => runRadar(this.deps.sql, this.deps.keys));
    every(6 * 3600_000, () => remindPaths(this.deps.sql, this.deps.keys));
    // The open catalog's vectors (ADR 0149), for the search by meaning.
    if (this.deps.store) every(5 * 60_000, () => indexPublicCourses(this.deps.sql, this.deps.store!));
  }

  stop(): void {
    for (const t of this.timers) clearInterval(t);
  }

  private async once(fn: () => Promise<unknown>): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await fn();
    } catch (err) {
      this.deps.log.error({ err }, "companion radar failed");
    } finally {
      this.running = false;
    }
  }
}

/** Where the news email's links go: the portal, and the API's unsubscribe link signed with the unsubscribe key. */
export interface NewsLinks {
  webUrl: string;
  apiUrl: string;
  unsubscribe: UnsubscribeKeys;
}

/**
 * The email that there is news: no content, only a link to the companion. It recommends courses, so
 * it is promotional (ADR 0297): sent only with the person's consent `course_recommendations`, with
 * an unsubscribe link that works without signing in. Skipped too while the person objects to
 * profiling or restricts evaluation or reminders, when nothing is unread, or after one in the last day.
 */
export async function mailNews(sql: Sql, mailer: Mailer, links: NewsLinks, p: Person): Promise<boolean> {
  return asPerson(sql, p, async (tx) => {
    const settings = await settingsOf(tx, p.userId);
    const consentId = await consentInForce(tx, p.userId, "course_recommendations");
    if (!consentId) return false;
    if ((await profilingOff(tx, p.userId)) || (await restricts(tx, p.userId, "reminders"))) return false;
    const [s] = await tx<
      { notifyEmail: boolean; notifiedAt: Date | null }[]
    >`select notify_email, notified_at from companion_settings where user_id = ${p.userId}`;
    if (s && !s.notifyEmail) return false;
    if (s?.notifiedAt && s.notifiedAt > new Date(Date.now() - 86_400_000)) return false;
    const [{ unread }] =
      (await tx`select count(*)::int as unread from companion_notices where user_id = ${p.userId} and read_at is null and dismissed_at is null`) as unknown as [
        { unread: number },
      ];
    if (!unread) return false;
    const [u] = await tx<
      { email: string; name: string; locale: "en" | "de" | "fr" | "es" | "it" | null; organisation: string }[]
    >`
      select u.email, u.name, u.locale, t.name as organisation from users u join tenants t on t.id = u.tenant_id where u.id = ${p.userId}
    `;
    if (!u || u.email.endsWith(".invalid")) return false;
    const mail = renderMail("companion_news", u.locale, u.email, {
      name: u.name,
      organisation: u.organisation,
      link: `${links.webUrl}/mentor`,
      unsubscribe: unsubscribeLink(links.apiUrl, links.unsubscribe, p.userId, "course_recommendations", consentId),
    });
    // The companion's face, as the person sees it in the portal (ADR 0373).
    await mailer.send(
      withPortrait(
        "companion_news",
        mail,
        await mailPortrait(sql, { sub: p.userId, tid: p.tenantId }, u.locale ?? "en"),
      ),
    );
    await tx`
      insert into companion_settings (user_id, tenant_id, memory_paused, retention_days, notified_at) values (${p.userId}, ${p.tenantId}, ${settings.paused}, ${settings.retentionDays}, now())
      on conflict (user_id) do update set notified_at = now()
    `;
    return true;
  });
}
