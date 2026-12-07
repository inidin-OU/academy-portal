/** Training reminders from managers: the manual one, the escalation to leads and the line, and the leaders' digest. */
import { textLocale, type Locale, type TextLocale } from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { memberTodaySql, memberZoneSql } from "../../time/deadlines.js";
import { notFound } from "../../errors.js";
import type { Mail, Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";
import { mondayMorning } from "../../time/customer.js";
import type { Day } from "../../time/calendar.js";
import { audit } from "../../compliance/audit.js";
import { managedUserIds } from "./management.js";
import { mailDayIn } from "../../time/recipient.js";
import { escalationSettings } from "../rules/escalation.js";
import { personRestrictedError, restricts } from "../../policy/person-rights.js";

/** An organisation as the sweep reads it, with its zone (ADR 0535, stage 2). */
type Org = { id: string; name: string; timeZone: string };

const copy = {
  en: [
    "Overdue training in your team",
    "Weekly team overview",
    "Required trainings overdue in your area",
    "Open My team",
    "You receive this as a team leader or line manager.",
  ],
  de: [
    "Überfällige Schulung in Ihrem Team",
    "Wöchentliche Teamübersicht",
    "Überfällige Pflichtschulungen in Ihrem Bereich",
    "Mein Team öffnen",
    "Sie erhalten diese Nachricht als Teamleitung oder Linienvorgesetzte.",
  ],
  es: [
    "Formación vencida en su equipo",
    "Resumen semanal del equipo",
    "Formaciones obligatorias vencidas en su área",
    "Abrir Mi equipo",
    "Recibe este mensaje como responsable de equipo o superior jerárquico.",
  ],
  fr: [
    "Formation en retard dans votre équipe",
    "Synthèse hebdomadaire de l’équipe",
    "Formations obligatoires en retard dans votre périmètre",
    "Ouvrir Mon équipe",
    "Vous recevez ce message en tant que responsable d’équipe ou responsable hiérarchique.",
  ],
  it: [
    "Formazione scaduta nel Suo team",
    "Riepilogo settimanale del team",
    "Formazioni obbligatorie scadute nella Sua area",
    "Apri Il mio team",
    "Riceve questo messaggio in qualità di responsabile del team o superiore gerarchico.",
  ],
  et: [
    "Teie meeskonnas on tähtaja ületanud koolitus",
    "Meeskonna iganädalane ülevaade",
    "Tähtaja ületanud kohustuslikud koolitused teie vastutusalas",
    "Ava „Minu meeskond“",
    "Saate selle teate meeskonnajuhi või vahetu juhina.",
  ],
} satisfies Record<TextLocale, string[]>;
const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** What a manager's mail says: one overdue round, or the weekly digest's count. */
interface ManagerMailParts {
  to: string;
  locale: Locale | null;
  organisation: string;
  link: string;
  count: number;
  digest: boolean;
}

function managerMail({ to, locale, organisation, link, count, digest }: ManagerMailParts): Mail {
  const words = copy[textLocale(locale ?? "en")];
  const subject = `${organisation}: ${words[digest ? 1 : 0]}`;
  const message = `${words[2]}: ${count}.`;
  return {
    to,
    subject,
    text: `${message}\n\n${words[3]}: ${link}\n\n${words[4]}`,
    html: `<p>${escape(message)}</p><p><a href="${escape(link)}">${escape(words[3]!)}</a></p><p>${escape(words[4]!)}</p>`,
  };
}

/** Which notification a claim is for: a round, the person it goes to, and why. */
interface ClaimKey {
  tenantId: string;
  recordId: string;
  recipientId: string;
  kind: "manual" | "lead" | "line";
}

async function claim(tx: Tx, { tenantId, recordId, recipientId, kind }: ClaimKey, now: Date): Promise<string | null> {
  // A manual reminder once per day of the person it goes to, in their zone (ADR 0535, stage 2).
  const bucket = kind === "manual" ? tx`${memberTodaySql(tx, tx`${recipientId}::uuid`, now)}::text` : tx`${"once"}`;
  const [row] = await tx<{ id: string }[]>`
    insert into training_manager_notifications (tenant_id, record_id, recipient_id, kind, bucket, claimed_until)
    values (${tenantId}, ${recordId}, ${recipientId}, ${kind}, ${bucket}, ${new Date(now.getTime() + 300_000)})
    on conflict (record_id, recipient_id, kind, bucket) do update set claimed_until = excluded.claimed_until
      where training_manager_notifications.sent_at is null and training_manager_notifications.claimed_until < ${now}
    returning id`;
  return row?.id ?? null;
}
/** A claimed notification ready to go: its organisation, claim id and mail. */
interface ClaimedNotice {
  tenantId: string;
  id: string;
  mail: Mail;
}

async function deliver(sql: Sql, mailer: Mailer, { tenantId, id, mail }: ClaimedNotice, now: Date) {
  try {
    await mailer.send({ ...mail, brandingTenantId: tenantId });
    await withTenant(
      sql,
      { tenantId },
      (tx) => tx`update training_manager_notifications set sent_at = ${now} where id = ${id}`,
    );
  } catch (err) {
    await withTenant(
      sql,
      { tenantId },
      (tx) =>
        tx`update training_manager_notifications set claimed_until = '-infinity' where id = ${id} and sent_at is null`,
    );
    throw err;
  }
}

/** A manager's request to remind one person of one required training. */
export interface ManualReminderRequest {
  actor: Claims;
  personId: string;
  requirementId: string;
}

/**
 * A manager reminds a person in their area of an open mandatory training, at most once per day of that person.
 * False: today's reminder was already claimed.
 */
export async function sendManualTrainingReminder(
  sql: Sql,
  mailer: Mailer,
  webUrl: string,
  { actor, personId, requirementId }: ManualReminderRequest,
  now = new Date(),
): Promise<boolean> {
  const pending = await withTenant(sql, { tenantId: actor.tid }, async (tx) => {
    if (!(await managedUserIds(tx, actor.sub)).includes(personId)) throw notFound("training");
    // A reminder drawn from the person's training data: not while they restrict reminders (ADR 0297).
    if (await restricts(tx, personId, "reminders")) throw personRestrictedError("reminders");
    const [r] = await tx<
      {
        id: string;
        name: string;
        email: string;
        locale: Locale | null;
        organisation: string;
        title: string;
        courseId: string;
        dueAt: Date;
        zone: string;
      }[]
    >`
      select r.id, u.name, u.email, u.locale, t.name as organisation, c.title, c.id as course_id, r.due_at,
        ${memberZoneSql(tx, tx`u.id`)} as zone
      from training_records r join training_requirements q on q.id = r.requirement_id and q.archived_at is null
      join team_members m on m.team_id = q.team_id and m.user_id = r.user_id
      join courses c on c.id = q.course_id join users u on u.id = r.user_id join tenants t on t.id = r.tenant_id
      where r.user_id = ${personId} and q.id = ${requirementId} and r.status = 'open' and q.kind = 'mandatory'`;
    if (!r) throw notFound("training");
    const id = await claim(tx, { tenantId: actor.tid, recordId: r.id, recipientId: personId, kind: "manual" }, now);
    if (!id) return null;
    await audit(tx, {
      tenantId: actor.tid,
      actorId: actor.sub,
      action: "training.reminder_requested",
      target: `training:${r.id}`,
    });
    return {
      id,
      mail: renderMail(r.dueAt < now ? "training_overdue" : "training_due", r.locale, r.email, {
        name: r.name,
        organisation: r.organisation,
        topic: r.title,
        link: `${webUrl}/courses/${r.courseId}`,
        when: mailDayIn(r.dueAt, r.locale, r.zone),
      }),
    };
  });
  if (!pending) return false;
  await deliver(sql, mailer, { tenantId: actor.tid, id: pending.id, mail: pending.mail }, now);
  return true;
}

/**
 * SQL: N days past a round's deadline (`r.due_at`) in the learner's days (ADR 0535): N calendar days later at the same
 * time of day in their zone, right over a change of summer time, as the rule triggers.
 */
/** A round past its deadline, and whether past the line's days too. */
type OpenRound = { id: string; userId: string; teamId: string; managerId: string | null; line: boolean };

const daysPast = (tx: Tx, days: number, now: Date) =>
  tx`((r.due_at at time zone ${memberZoneSql(tx, tx`r.user_id`)}) + make_interval(days => ${days}))
    at time zone ${memberZoneSql(tx, tx`r.user_id`)} <= ${now}`;

/**
 * The order all claims of a sweep are taken in, by key: each claim locks its row until the transaction ends, and two
 * sweeps that took the same rows in different orders deadlocked (no query promises a row order).
 */
export function claimOrder<T extends { recordId: string; recipientId: string; kind: string }>(candidates: T[]): T[] {
  const key = (c: T) => `${c.recordId} ${c.recipientId} ${c.kind}`;
  return [...candidates].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/**
 * The standard rule (ADR 0053): after 7 days leads/deputies, or the direct manager; after 21 days the line above the
 * leads. Every organisation, in one fixed order; `scope.tenantIds` only those (a test of its own organisation).
 */
export async function sendManagementReminders(
  sql: Sql,
  mailer: Mailer,
  webUrl: string,
  now = new Date(),
  scope: { tenantIds?: readonly string[] } = {},
): Promise<number> {
  const tenants = await sql<Org[]>`select id, name, time_zone from tenants
    ${scope.tenantIds ? sql`where id = any(${[...scope.tenantIds]}::uuid[])` : sql``} order by id`;
  let sent = 0;
  for (const tenant of tenants) {
    const pending = await withTenant(sql, { tenantId: tenant.id }, async (tx) =>
      escalationMessages(tx, tenant, webUrl, now),
    );
    for (const p of pending) {
      await deliver(sql, mailer, { tenantId: tenant.id, id: p.id, mail: p.mail }, now);
      sent++;
    }
    // The leaders' digest: Mondays from 08:00 in the organisation's zone, keyed by its Monday (ADR 0535, stage 2).
    const week = mondayMorning(tenant.timeZone, now);
    if (!week) continue;
    const digests = await withTenant(sql, { tenantId: tenant.id }, async (tx) =>
      leaderDigests(tx, tenant, week, webUrl, now),
    );
    for (const d of digests) {
      try {
        await mailer.send({ ...d.mail, brandingTenantId: tenant.id });
        await withTenant(
          sql,
          { tenantId: tenant.id },
          (tx) => tx`update manager_digests set sent_at = ${now} where user_id = ${d.userId} and week = ${week}`,
        );
        sent++;
      } catch (err) {
        await withTenant(
          sql,
          { tenantId: tenant.id },
          (tx) =>
            tx`update manager_digests set claimed_until = '-infinity' where user_id = ${d.userId} and week = ${week}`,
        );
        throw err;
      }
    }
  }
  return sent;
}

/** The escalation mails of one organisation's open rounds, claimed in claimOrder; none while its rule is off. */
async function escalationMessages(
  tx: Tx,
  tenant: Org,
  webUrl: string,
  now: Date,
): Promise<{ id: string; mail: Mail }[]> {
  const rule = await escalationSettings(tx);
  if (!rule.enabled) return [];
  const rounds = await tx<OpenRound[]>`
    select r.id, r.user_id, q.team_id, u.manager_id, ${daysPast(tx, rule.lineDays, now)} as line from training_records r
    join training_requirements q on q.id = r.requirement_id and q.archived_at is null and q.kind = 'mandatory'
    join team_members m on m.team_id = q.team_id and m.user_id = r.user_id
    join users u on u.id = r.user_id and not u.external and u.erased_at is null and u.suspended_at is null
    where r.status = 'open' and ${daysPast(tx, rule.leadDays, now)}
      -- No escalation about a person who restricts reminders (ADR 0297).
      and not person_restricts(r.user_id, 'reminders')`;
  // Sweeps can run side by side (two API instances, a retry). Each claim locks its row until the
  // transaction ends, so all claims are taken in one fixed order (claimOrder).
  const candidates: {
    recordId: string;
    recipientId: string;
    kind: "lead" | "line";
    email: string;
    locale: Locale | null;
  }[] = [];
  const scopes = new Map<string, string[]>();
  for (const r of rounds) {
    const leads = await tx<
      { id: string; managerId: string | null }[]
    >`select u.id, u.manager_id from team_leads l join users u on u.id = l.user_id
      where l.team_id = ${r.teamId} and not u.external and u.erased_at is null and u.suspended_at is null and u.id <> ${r.userId}`;
    const recipients = new Map<string, "lead" | "line">();
    for (const lead of leads) recipients.set(lead.id, "lead");
    if (!leads.length && r.managerId) recipients.set(r.managerId, "line");
    if (r.line) {
      for (const lead of leads) if (lead.managerId) recipients.set(lead.managerId, "line");
    }
    for (const [recipientId, kind] of recipients) {
      const scope = scopes.get(recipientId) ?? (await managedUserIds(tx, recipientId));
      scopes.set(recipientId, scope);
      if (!scope.includes(r.userId)) continue;
      const [person] = await tx<
        { email: string; locale: Locale | null }[]
      >`select email, locale from users where id = ${recipientId}`;
      if (!person) continue;
      candidates.push({ recordId: r.id, recipientId, kind, email: person.email, locale: person.locale });
    }
  }
  const messages: { id: string; mail: Mail }[] = [];
  for (const c of claimOrder(candidates)) {
    const id = await claim(
      tx,
      { tenantId: tenant.id, recordId: c.recordId, recipientId: c.recipientId, kind: c.kind },
      now,
    );
    if (id)
      messages.push({
        id,
        mail: managerMail({
          to: c.email,
          locale: c.locale,
          organisation: tenant.name,
          link: `${webUrl}/my-team`,
          count: 1,
          digest: false,
        }),
      });
  }
  return messages;
}

/** The leaders' digests of one organisation for this week, claimed in user id order. */
async function leaderDigests(
  tx: Tx,
  tenant: Org,
  week: Day,
  webUrl: string,
  now: Date,
): Promise<{ userId: string; mail: Mail }[]> {
  const leaders = await tx<
    { id: string; email: string; locale: Locale | null }[]
  >`select u.id, u.email, u.locale from users u
    where not u.external and u.erased_at is null and u.suspended_at is null
      and (exists (select 1 from team_leads l where l.user_id = u.id) or exists (select 1 from users p where p.manager_id = u.id))
    order by u.id`; // the digests are claimed in this order, the same in every sweep (see above)
  const messages: { userId: string; mail: Mail }[] = [];
  for (const leader of leaders) {
    const ids = await managedUserIds(tx, leader.id);
    if (!ids.length) continue;
    const [count] = await tx<{ total: number }[]>`select count(*)::int as total from training_records r
      join training_requirements q on q.id = r.requirement_id and q.archived_at is null
      join team_members m on m.team_id = q.team_id and m.user_id = r.user_id
      where r.user_id in ${tx(ids)} and r.status = 'open' and q.kind = 'mandatory' and r.due_at < ${now} and not person_restricts(r.user_id, 'reminders')`;
    if (!count?.total) continue;
    const [claimed] = await tx`insert into manager_digests (tenant_id, user_id, week, claimed_until)
      values (${tenant.id}, ${leader.id}, ${week}, ${new Date(now.getTime() + 300_000)})
      on conflict (user_id, week) do update set claimed_until = excluded.claimed_until
      where manager_digests.sent_at is null and manager_digests.claimed_until < ${now} returning user_id`;
    if (claimed)
      messages.push({
        userId: leader.id,
        mail: managerMail({
          to: leader.email,
          locale: leader.locale,
          organisation: tenant.name,
          link: `${webUrl}/my-team`,
          count: count.total,
          digest: true,
        }),
      });
  }
  return messages;
}
