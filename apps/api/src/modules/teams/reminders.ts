/** Training reminders: the regular sweep that mails learners about their trainings and admins a weekly digest. */
import type { Locale } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import type { Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";
import { mondayMorningSql } from "../../time/customer.js";
import { userZoneSql } from "../../time/deadlines.js";
import { mailDayIn } from "../../time/recipient.js";
import { reconcile } from "./records.js";
import { sendManagementReminders } from "./management-reminders.js";
import { warnIgnored } from "../../logging/ignored.js";

/** A reminder Slack or Teams didn't take: it goes by mail instead. */
const channelFailed = warnIgnored(
  "teams.reminder-channel",
  "the reminder couldn't go to Slack or Teams: it goes by mail",
  null,
);

interface Due {
  tenantId: string;
  userId: string;
  name: string;
  email: string;
  locale: Locale | null;
  organisation: string;
  courseId: string;
  title: string;
  kind: "mandatory" | "optional";
  dueAt: Date;
  /** The learner's zone: the deadline's day is theirs (ADR 0535 W2, addendum Z6). */
  zone: string;
}

/** Tells a person by Slack or Teams when that is their channel (ADR 0065, 0072); null: send the mail. */
export type Deliver = (
  tenantId: string,
  userId: string,
  msg: { title: string; text: string; link: { url: string; label: string } },
) => Promise<string | null>;

/**
 * Not at night (ADR 0535, stage 2): a person hears of their trainings from 08:00 to 22:00 in their own zone; a later run
 * of the hourly sweep sends what waits.
 */
const daytime = (sql: Sql, now: Date) =>
  sql`extract(hour from ${now}::timestamptz at time zone ${userZoneSql(sql, "r.user_id")}) between 8 and 21`;

/**
 * The regular sweep of required trainings: brings every organisation's rounds in line (renewals
 * open on time), then tells people about their trainings: when one is assigned, 14 and 3 days
 * before a mandatory one is due, and weekly while it is overdue. On Mondays administrators get an
 * overview of what is overdue. Each mail is marked before it goes, so several API instances send
 * it once between them. Runs on the owner connection, across organisations.
 * Nobody hears of a training while they restrict reminders (ADR 0297): their rounds stay unclaimed,
 * so the reminders come once the restriction ends or the organisation records an exception.
 */
export async function sendTrainingReminders(
  sql: Sql,
  mailer: Mailer,
  webUrl: string,
  now = new Date(),
  deliver?: Deliver,
): Promise<number> {
  const tenants = await sql<
    { tenantId: string }[]
  >`select distinct tenant_id from training_requirements where archived_at is null`;
  for (const { tenantId } of tenants) await withTenant(sql, { tenantId }, (tx) => reconcile(tx, tenantId));

  let sent = 0;
  const mail = async (
    kind: "training_assigned" | "training_suggested" | "training_due" | "training_overdue",
    rows: Due[],
  ) => {
    for (const r of rows) {
      const link = `${webUrl}/courses/${r.courseId}`;
      const m = renderMail(kind, r.locale, r.email, {
        tenantId: r.tenantId,
        name: r.name,
        organisation: r.organisation,
        link,
        topic: r.title,
        when: mailDayIn(r.dueAt, r.locale, r.zone),
      });
      // The mail's first paragraph without the link: the message in Slack or Teams.
      const text =
        m.text
          .split(/\n\s*\n/)
          .find((p) => p.trim() && !p.includes(link))
          ?.trim() ?? m.subject;
      // A failing channel falls back to the mail.
      const told = deliver
        ? await deliver(r.tenantId, r.userId, {
            title: m.subject,
            text: text.slice(0, 600),
            link: { url: link, label: r.title },
          }).catch(channelFailed)
        : null;
      if (!told) await mailer.send(m);
      sent++;
    }
  };
  const people = () => sql`
    select t.id as tenant_id, u.id as user_id, u.name, u.email, u.locale, t.name as organisation, c.id as course_id, c.title, q.kind, r.due_at, ${userZoneSql(sql, "u.id")} as zone
  `;

  // Newly assigned: one mail; reminders already due by then count as sent.
  const assigned = await sql<Due[]>`
    with claimed as (
      update training_records r set assigned_mail_at = ${now},
        reminder_stage = case when r.due_at <= ${now}::timestamptz + interval '3 days' then 2
                              when r.due_at <= ${now}::timestamptz + interval '14 days' then 1 else 0 end
      where r.status = 'open' and r.assigned_mail_at is null and not person_restricts(r.user_id, 'reminders') and ${daytime(sql, now)}
      returning r.*
    )
    ${people()}
    from claimed r join training_requirements q on q.id = r.requirement_id join courses c on c.id = q.course_id
    join users u on u.id = r.user_id join tenants t on t.id = r.tenant_id
    where u.erased_at is null and u.email not like '%.invalid'
  `;
  await mail(
    "training_assigned",
    assigned.filter((r) => r.kind === "mandatory"),
  );
  await mail(
    "training_suggested",
    assigned.filter((r) => r.kind === "optional"),
  );

  const due = await sql<Due[]>`
    with claimed as (
      update training_records r set reminder_stage = case when r.due_at <= ${now}::timestamptz + interval '3 days' then 2 else 1 end
      from training_requirements q
      where q.id = r.requirement_id and q.kind = 'mandatory' and r.status = 'open' and r.assigned_mail_at is not null and not person_restricts(r.user_id, 'reminders') and ${daytime(sql, now)}
        and r.due_at > ${now}
        and ((r.reminder_stage < 1 and r.due_at <= ${now}::timestamptz + interval '14 days')
          or (r.reminder_stage < 2 and r.due_at <= ${now}::timestamptz + interval '3 days'))
      returning r.*
    )
    ${people()}
    from claimed r join training_requirements q on q.id = r.requirement_id join courses c on c.id = q.course_id
    join users u on u.id = r.user_id join tenants t on t.id = r.tenant_id
    where u.erased_at is null and u.email not like '%.invalid'
  `;
  await mail("training_due", due);

  const overdue = await sql<Due[]>`
    with claimed as (
      update training_records r set overdue_mail_at = ${now}
      from training_requirements q
      where q.id = r.requirement_id and q.kind = 'mandatory' and r.status = 'open' and r.due_at <= ${now} and not person_restricts(r.user_id, 'reminders') and ${daytime(sql, now)}
        and (r.overdue_mail_at is null or r.overdue_mail_at <= ${now}::timestamptz - interval '7 days')
      returning r.*
    )
    ${people()}
    from claimed r join training_requirements q on q.id = r.requirement_id join courses c on c.id = q.course_id
    join users u on u.id = r.user_id join tenants t on t.id = r.tenant_id
    where u.erased_at is null and u.email not like '%.invalid'
  `;
  await mail("training_overdue", overdue);

  sent += await sendComplianceDigests(sql, mailer, webUrl, now);
  return sent + (await sendManagementReminders(sql, mailer, webUrl, now));
}

/**
 * Mondays from 08:00 in the organisation's zone (ADR 0535, stage 2): its administrators hear how many mandatory
 * trainings are overdue, once a week. Returns the number of mails sent.
 */
async function sendComplianceDigests(sql: Sql, mailer: Mailer, webUrl: string, now: Date): Promise<number> {
  let sent = 0;
  const digests = await sql<{ tenantId: string; organisation: string; overdue: number }[]>`
      with late as (
        select r.tenant_id, count(*)::int as overdue from training_records r join training_requirements q on q.id = r.requirement_id
        where q.kind = 'mandatory' and q.archived_at is null and r.status = 'open' and r.due_at <= ${now} and not person_restricts(r.user_id, 'reminders')
          and ${mondayMorningSql(sql, "r.tenant_id", now)}
        group by r.tenant_id
      ), claimed as (
        insert into compliance_digests (tenant_id, sent_at) select tenant_id, ${now} from late
        on conflict (tenant_id) do update set sent_at = excluded.sent_at
          where compliance_digests.sent_at <= ${now}::timestamptz - interval '6 days'
        returning tenant_id
      )
      select c.tenant_id, t.name as organisation, l.overdue from claimed c join late l on l.tenant_id = c.tenant_id join tenants t on t.id = c.tenant_id
    `;
  for (const d of digests) {
    const admins = await sql<{ name: string; email: string; locale: Locale | null }[]>`
        select name, email, locale from users
        where tenant_id = ${d.tenantId} and erased_at is null and roles_can(roles, 'manageOrg') and email not like '%.invalid'
      `;
    for (const a of admins) {
      await mailer.send(
        renderMail("compliance_digest", a.locale, a.email, {
          tenantId: d.tenantId,
          name: a.name,
          organisation: d.organisation,
          link: `${webUrl}/admin/compliance`,
          topic: String(d.overdue),
        }),
      );
      sent++;
    }
  }
  return sent;
}
