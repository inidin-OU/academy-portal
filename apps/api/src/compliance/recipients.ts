import {
  LIFT_NOTICE_DAYS,
  type RecipientView,
  type RestrictionGround,
  type RestrictionPurpose,
  type RightsChange,
  type RightsNoticeView,
} from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { fileTicket, type TicketDeps } from "../modules/tickets/routes.js";

/**
 * The recipients of a person's data, and telling them of a change (Art. 19 GDPR, ADR 0293).
 *
 * Who receives what:
 * - each organisation the person belongs to or learns at. For an organisation's own accounts the
 *   organisation is the controller and keeps the data itself; for the platform's learners it
 *   received their name, email and progress with the booking (a learner record).
 * - the organisation's automations (webhooks): they get the person events as they happen;
 *   `person.updated` and `person.erased` already, `person.restricted` and
 *   `person.restriction_lifted` from now.
 * - the organisation's HR system, Slack or Teams, and the person's own calendar subscription;
 * - the AI services that processed what the person asked or wrote (from the usage records).
 *
 * Told automatically: the organisations (a notice in their support queue, for a restriction always;
 * for a correction or an erasure where the platform passed the data on, the learner records), and
 * their automations (the events). Not automatically: the HR system, Slack, Teams and calendar
 * (the organisation's or the person's own systems; the organisation's notice says to check them),
 * and the AI services (they keep nothing beyond answering, by their terms; listed only).
 */

export interface NoticeDeps extends TicketDeps {}

export interface NoticeMember {
  tenantId: string;
  userId: string;
  external: boolean;
}

const GROUNDS: Record<RestrictionGround, string> = {
  accuracy: "they contest the accuracy of their data (Art. 18(1)(a))",
  unlawful: "they consider the processing unlawful and want it restricted instead of erased (Art. 18(1)(b))",
  legal_claims: "they need the data for a legal claim (Art. 18(1)(c))",
  objection: "they objected to the processing and the decision is pending (Art. 18(1)(d))",
};

const PURPOSES: Record<RestrictionPurpose, string> = {
  ai: "AI processing of what they write, say or hand in (the companion, practice, placement, language feedback, learning evidence, dictation, reading aloud)",
  evaluation:
    "evaluation and profiling of their learning (mastery estimate, adaptive path, estimates and analytics for teachers, recommendations, the Pro report)",
  reminders:
    "reminders and notifications drawn from their learning data (required trainings and their escalation to managers, the companion's reminders and news, automation rules' emails)",
  coursework:
    "processing of their course work (progress, quiz attempts, hand-ins and grading, lab and Creative Space submissions, speaking recordings)",
  communications: "their messages (sending messages and questions, and emails about messages)",
};

const SUBJECTS: Record<RightsChange, string> = {
  rectified: "Data protection: a learner corrected their data",
  erased: "Data protection: a learner deleted their account",
  restricted: "Data protection: a person restricted the processing of their data",
  restriction_lifted: "Data protection: a person lifted the restriction of their data",
};

const INACTIVE_SUBJECT = "Data protection: a learner's account was deleted after 24 months without sign-in";
const INACTIVE_BODY = [
  "Nobody signed in to the platform account of a learner of your catalog for 24 months; the platform deleted it after an email 30 days before (Art. 5(1)(e) and Art. 17 GDPR). Their data in your organisation is erased; training records stay pseudonymised.",
  "Delete or anonymise the copies you made outside the Academy (exports, invoices beyond what the law makes you keep, mailing lists), and tell those you passed the data on to (Art. 19 GDPR).",
].join("\n\n");

const ASK =
  "If you passed this person's data on outside the Academy (an HR system, Slack or Teams, a spreadsheet, a mailing list, another service), tell those recipients too (Art. 19 GDPR). Your automations that receive person events got the event already.";

function bodyOf(
  change: RightsChange,
  name: string,
  fields: string[],
  ground?: RestrictionGround,
  purposes?: RestrictionPurpose[],
): string {
  switch (change) {
    case "rectified":
      return [
        `${name} corrected their ${fields.length ? fields.join(" and ") : "data"} in their own account. The Academy shows the new data already.`,
        ASK,
      ].join("\n\n");
    case "erased":
      return [
        "A learner of your catalog deleted their account (Art. 17 GDPR). Their data in your organisation is erased; training records stay pseudonymised.",
        "Delete or anonymise the copies you made outside the Academy (exports, invoices beyond what the law makes you keep, mailing lists), and tell those you passed the data on to (Art. 19 GDPR).",
      ].join("\n\n");
    case "restricted":
      return [
        `${name} asked to restrict the processing of their data (Art. 18 GDPR), because ${ground ? GROUNDS[ground] : "of a reason under Art. 18(1)"}.`,
        `The restriction covers:\n${(purposes ?? []).map((p) => `- ${PURPOSES[p]}`).join("\n")}`,
        "The Academy applied it provisionally at once: for these purposes their data is kept but not processed further, with no exception by default (not for required trainings or course work either). Their sign-in, their own access to their data, erasure, and their contracts and invoices are not covered.",
        `As the controller, review the request (normally within a month). Where a processing must go on, record an exception for its purpose with the reason under Art. 18(2) (the person's consent to that processing, legal claims, protecting another person's rights, an important public interest) under Manage → People. If the ground does not apply, you can lift the restriction there: the person is told first, by email, and it ends ${LIFT_NOTICE_DAYS} days later (Art. 18(3)). Nothing is lifted automatically, and the person can lift or narrow it themselves.`,
        ASK,
      ].join("\n\n");
    case "restriction_lifted":
      return [
        `${name} lifted the restriction of the processing of their data. The Academy processes it as before.`,
        ASK,
      ].join("\n\n");
  }
}

/**
 * Tells the recipients of a change: a notice (a ticket of category "privacy") to each organisation
 * concerned, an event to its automations for a restriction, and for a restriction of a platform
 * account (the platform is then the controller) a notice to the platform's team. Each notice is
 * recorded, so the person sees whom we told. A failing notice is logged, never fails the change.
 */
export async function notifyRecipients(
  deps: NoticeDeps,
  input: {
    accountId: string | null;
    name: string;
    change: RightsChange;
    members: NoticeMember[];
    fields?: string[];
    ground?: RestrictionGround;
    purposes?: RestrictionPurpose[];
    platformAccount?: boolean;
    /** An erasure of an account nobody signed in to for 24 months (ADR 0324), not one the person asked for. */
    inactive?: boolean;
  },
): Promise<void> {
  const { sql } = deps;
  const fields = input.fields ?? [];
  const restriction = input.change === "restricted" || input.change === "restriction_lifted";
  // For a correction or an erasure, only where the platform passed the data on: the learner records.
  // An organisation's own accounts are its own records; it sees the change, its automations get it.
  const told = restriction ? input.members : input.members.filter((m) => m.external);
  for (const m of told) {
    try {
      // One correction notice per organisation and day is enough: renaming again doesn't flood its queue.
      if (input.change === "rectified") {
        const [recent] =
          await sql`select 1 from person_rights_notices where user_id = ${m.userId} and change = 'rectified' and created_at > now() - interval '1 day'`;
        if (recent) continue;
      }
      if (restriction) {
        await sql`select webhook_emit(${m.tenantId}, ${input.change === "restricted" ? "person.restricted" : "person.restriction_lifted"}, ${`people/${m.userId}`}, ${sql.json({ personId: m.userId })})`;
      }
      const ticket = await fileTicket(deps, {
        tenantId: m.tenantId,
        // The membership, not the account: the notice outlives an erasure (the row stays pseudonymised).
        reporterAccountId: null,
        reporterUserId: m.userId,
        reporterName: input.name,
        queue: "organisation",
        subject: input.inactive && input.change === "erased" ? INACTIVE_SUBJECT : SUBJECTS[input.change],
        category: "privacy",
        priority: "normal",
        body:
          input.inactive && input.change === "erased"
            ? INACTIVE_BODY
            : bodyOf(input.change, input.name, fields, input.ground, input.purposes),
        context: {},
      });
      await sql`
        insert into person_rights_notices (account_id, tenant_id, user_id, change, fields, ticket_id)
        values (${input.accountId}, ${m.tenantId}, ${m.userId}, ${input.change}, ${fields}, ${ticket.id})`;
    } catch (err) {
      deps.log.warn({ err, tenantId: m.tenantId, change: input.change }, "notice to an organisation failed (Art. 19)");
    }
  }
  if (restriction && input.platformAccount && input.accountId) {
    try {
      const ticket = await fileTicket(deps, {
        tenantId: null,
        reporterAccountId: input.accountId,
        reporterUserId: null,
        reporterName: input.name,
        queue: "platform",
        subject: SUBJECTS[input.change],
        category: "privacy",
        priority: "normal",
        body: [
          bodyOf(input.change, input.name, fields, input.ground, input.purposes),
          `The platform is the controller for this platform account. Organisations told: ${told.length}. Check the processors that hold data of the account beyond the Academy (payments, mail) and whether the reason applies; record exceptions or announce the lifting in the console (platform jobs person_restriction_*).`,
        ].join("\n\n"),
        context: {},
      });
      await sql`insert into person_rights_notices (account_id, change, fields, ticket_id) values (${input.accountId}, ${input.change}, ${fields}, ${ticket.id})`;
    } catch (err) {
      deps.log.warn({ err, change: input.change }, "notice to the platform's team failed (Art. 19)");
    }
  }
}

/** The memberships of an account a notice goes to: every organisation not erased from. */
export async function noticeMembers(sql: Sql, accountId: string): Promise<NoticeMember[]> {
  return sql<
    NoticeMember[]
  >`select tenant_id, id as user_id, external from users where account_id = ${accountId} and erased_at is null order by tenant_id`;
}

/** The notices sent for the account, newest first. */
export async function noticesOf(sql: Sql, accountId: string): Promise<RightsNoticeView[]> {
  const rows = await sql<{ change: RightsChange; organisation: string | null; createdAt: Date }[]>`
    select n.change, t.name as organisation, n.created_at from person_rights_notices n left join tenants t on t.id = n.tenant_id
    where n.account_id = ${accountId} order by n.created_at desc limit 100`;
  return rows.map((r) => ({ change: r.change, organisation: r.organisation, at: r.createdAt.toISOString() }));
}

/** The provider name as the usage records keep it: "platform:anthropic" → "anthropic". */
const serviceName = (provider: string) => provider.replace(/^platform:/, "").replace(/^embeddings:.*/, "embeddings");

/** Who received the person's data (Art. 19, last sentence: the person can ask). */
export async function recipientsOf(sql: Sql, accountId: string): Promise<RecipientView[]> {
  const members = await sql<{ id: string; tenantId: string; organisation: string; external: boolean }[]>`
    select u.id, u.tenant_id, t.name as organisation, u.external from users u join tenants t on t.id = u.tenant_id
    where u.account_id = ${accountId} and u.erased_at is null order by t.name`;
  const out: RecipientView[] = [];
  for (const m of members) {
    out.push({
      kind: "organisation",
      name: m.organisation,
      organisation: m.organisation,
      detail: m.external ? "learner" : "member",
      notified: "notice",
    });
    const [hooks] = await sql<{ n: number }[]>`
      select count(*)::int as n from webhook_subscriptions where tenant_id = ${m.tenantId} and active and events && array['person.created', 'person.updated', 'person.erased', 'person.restricted']::text[]`;
    if (hooks?.n)
      out.push({
        kind: "automation",
        name: m.organisation,
        organisation: m.organisation,
        detail: String(hooks.n),
        notified: "event",
      });
    const [hr] = await sql<
      { kind: string }[]
    >`select c.kind from hr_person_links l join hr_connections c on c.id = l.connection_id where l.user_id = ${m.id} limit 1`;
    if (hr)
      out.push({
        kind: "hr_system",
        name: hr.kind,
        organisation: m.organisation,
        detail: hr.kind,
        notified: "not_automatic",
      });
    const [chat] = await sql<{ slack: boolean; teams: boolean }[]>`
      select exists (select 1 from slack_members where user_id = ${m.id}) as slack, exists (select 1 from teams_members where user_id = ${m.id}) as teams`;
    if (chat?.slack)
      out.push({
        kind: "chat",
        name: "Slack",
        organisation: m.organisation,
        detail: "slack",
        notified: "not_automatic",
      });
    if (chat?.teams)
      out.push({
        kind: "chat",
        name: "Microsoft Teams",
        organisation: m.organisation,
        detail: "teams",
        notified: "not_automatic",
      });
    const [feed] = await sql`select 1 from calendar_feeds where user_id = ${m.id}`;
    if (feed)
      out.push({
        kind: "calendar",
        name: m.organisation,
        organisation: m.organisation,
        detail: null,
        notified: "not_automatic",
      });
  }
  if (members.length) {
    const services = await sql<{ provider: string; platform: boolean }[]>`
      select distinct provider, coalesce(served_by_platform, provider like 'platform:%') as platform from ai_usage
      where user_id in ${sql(members.map((m) => m.id))} and created_at > now() - interval '13 months'`;
    const seen = new Set<string>();
    for (const s of services) {
      const name = serviceName(s.provider);
      if (seen.has(name)) continue;
      seen.add(name);
      out.push({
        kind: "ai_service",
        name,
        organisation: null,
        detail: s.platform ? "platform" : "organisation",
        notified: "not_automatic",
      });
    }
  }
  return out;
}
