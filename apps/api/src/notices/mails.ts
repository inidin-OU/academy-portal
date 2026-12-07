/** The mails of the notices module: to the reporter, to the organisation's administrators, and the statements of reasons. */
import type {
  DecisionGround,
  Locale,
  NoticeCategory,
  NoticeDecision,
  NoticeEnteredKind,
  NoticeHandler,
  StatementAction,
} from "@academy/contracts";
import { orgAdminPaused } from "../auth/two-factor.js";
import { siteNameOf } from "../auth/invitations.js";
import type { Sql } from "../db/client.js";
import type { Config } from "../config.js";
import { renderMail } from "../mail/templates.js";
import { operatorSettings } from "../operator/operator.js";
import { statementTopic } from "../mascot/blocks.js";
import { noticeOrganisationDays } from "./deadline.js";
import { decisionDetails, mailDay, mailTime, noticeLines, statementDetails } from "./texts.js";
import { userZoneSql } from "../time/recipient.js";
import { reporterOf, statementRecipients } from "./recipients.js";
import type { MailDeps } from "./common.js";

const decider = async (sql: Sql, config: Config, by: NoticeHandler, tenantId: string | null) => {
  if (by === "organisation" && tenantId) {
    const [t] = await sql<
      { name: string; email: string | null }[]
    >`select t.name, p.email from tenants t left join organisation_profiles p on p.tenant_id = t.id where t.id = ${tenantId}`;
    if (t) return { name: t.name, contact: t.email || null };
  }
  const o = await operatorSettings(sql);
  return { name: o.companyName || o.productName || siteNameOf(config), contact: o.email };
};
const mailable = (email: string | null | undefined): email is string => !!email && !email.endsWith(".invalid");
const complaintLink = (config: Config) => `${config.webUrl}/help/tickets/new?category=complaint`;

/** Where, by what name and in what language a notice's reporter is mailed, and the zone of the mail's days. */
async function reporterAddress(
  sql: Sql,
  n: {
    reporterAccountId: string | null;
    reporterName: string;
    reporterEmail: string | null;
    reporterLocale: Locale | null;
    tenantId: string | null;
  },
) {
  // A portal reporter is mailed at their account's address as it is now.
  const { account: acc, zone } = await reporterOf(sql, n.reporterAccountId, n.tenantId);
  const email = acc?.email ?? n.reporterEmail,
    name = acc?.name || n.reporterName || email || "",
    locale = acc?.locale ?? n.reporterLocale;
  return { email, name, locale, zone };
}

/** Sends what a notice still owes its reporter: the receipt, then the latest decision. True when nothing is left. */
export async function deliverNotice(deps: MailDeps, id: string): Promise<boolean> {
  const { sql, mailer, config } = deps;
  const [n] = await sql<
    {
      ref: string;
      source: string;
      reporterAccountId: string | null;
      reporterName: string;
      reporterEmail: string | null;
      reporterLocale: Locale | null;
      itemKind: string;
      itemLabel: string;
      tenantId: string | null;
      handler: NoticeHandler;
      category: NoticeCategory;
      receivedAt: Date;
      receiptSentAt: Date | null;
      status: string;
      decidedAt: Date | null;
      reporterToldAt: Date | null;
    }[]
  >`
    select ref, source, reporter_account_id, reporter_name, reporter_email, reporter_locale, item_kind, item_label, tenant_id, handler, category, received_at,
      receipt_sent_at, status, decided_at, reporter_told_at from content_notices where id = ${id}`;
  if (!n) return true;
  const { email, name, locale, zone } = await reporterAddress(sql, n);
  if (!mailable(email)) {
    await sql`update content_notices set receipt_sent_at = coalesce(receipt_sent_at, now()), reporter_told_at = case when status = 'decided' then now() else reporter_told_at end where id = ${id}`;
    return true;
  }
  const ref = Number(n.ref),
    l = noticeLines(locale);
  const topic = n.itemLabel || l.categories[n.category];
  const o = await operatorSettings(sql);
  const home = n.source === "email" ? o.websiteUrl || config.webUrl : `${config.webUrl}/help/reports`;
  const review =
    n.source === "email" ? (o.email ? `mailto:${o.email}` : o.websiteUrl || config.webUrl) : complaintLink(config);
  try {
    if (!n.receiptSentAt) {
      const by = await decider(sql, config, n.handler, n.tenantId);
      await mailer.send(
        renderMail("notice_received", locale, email, {
          name,
          organisation: by.name,
          topic,
          when: mailDay(n.receivedAt, locale, zone),
          count: ref,
          link: home,
          details: [l.reported(l.categories[n.category]), l.number(ref)].join("\n"),
        }),
      );
      await sql`update content_notices set receipt_sent_at = now() where id = ${id}`;
    }
    if (n.status === "decided" && !n.reporterToldAt) {
      const [d] = await sql<
        {
          decidedBy: NoticeHandler;
          decision: NoticeDecision;
          facts: string;
          ground: DecisionGround | null;
          rule: string;
          automated: boolean;
          createdAt: Date;
        }[]
      >`
        select decided_by, decision, facts, ground, rule, automated, created_at from content_notice_decisions where notice_id = ${id} order by created_at desc limit 1`;
      if (d) {
        const by = await decider(sql, config, d.decidedBy, n.tenantId);
        await mailer.send(
          renderMail("notice_decided", locale, email, {
            name,
            organisation: by.name,
            topic,
            when: mailDay(d.createdAt, locale, zone),
            count: ref,
            link: review,
            details: decisionDetails(locale, {
              decision: d.decision,
              facts: d.facts,
              ground: d.ground,
              rule: d.rule,
              automated: d.automated,
              ref,
              courts: o.courts,
            }).join("\n"),
          }),
        );
      }
      await sql`update content_notices set reporter_told_at = now() where id = ${id}`;
    }
    return true;
  } catch (err) {
    deps.log?.warn({ err, notice: id }, "notice mail failed");
    await sql`update content_notices set mail_attempts = mail_attempts + 1 where id = ${id}`;
    return false;
  }
}

/**
 * Tells the administrators of the organisation responsible for the content that a notice came in
 * (ADR 0351): one mail per notice to each, in their language, with the kind of content and the
 * time only: no reporter, no reported text, no reason; the details are behind sign-in. Only the
 * organisation's own open notices (the platform's do not reach an organisation), to the administrators
 * whose rights are in force; all of them when every one is paused for want of a second step. The notice is
 * claimed before the mails, so a second run sends nothing; a refused mail hands it back to the sweep.
 * True when nothing is left to send.
 */
export async function mailOrganisationAdmins(deps: MailDeps, id: string): Promise<boolean> {
  const { sql, mailer, config } = deps;
  const [n] = await sql<{ tenantId: string; itemKind: NoticeEnteredKind; receivedAt: Date }[]>`
    update content_notices set admins_mailed_at = now()
    where id = ${id} and admins_mailed_at is null and handler = 'organisation' and status = 'open' and tenant_id is not null
      and category <> 'illegal_child_safety'
    returning tenant_id, item_kind, received_at`;
  if (!n) return true;
  const [t] = await sql<{ name: string }[]>`select name from tenants where id = ${n.tenantId}`;
  const all = (
    await sql<{ id: string; email: string; name: string; locale: Locale | null; zone: string }[]>`
    select id, email, name, locale, ${userZoneSql(sql, "users.id")} as zone from users
    where tenant_id = ${n.tenantId} and roles && array['global_admin', 'org_admin'] and erased_at is null and suspended_at is null`
  ).filter((a) => mailable(a.email));
  // Only administrators whose rights are in force decide (ADR 0076, 0332); while every one of them
  // is paused for want of a second step, all of them still hear of it, or the deadline passes unseen.
  const active = [];
  for (const a of all)
    if (!(await orgAdminPaused(sql, config.allowSignup, { sub: a.id, tid: n.tenantId }))) active.push(a);
  const admins = active.length ? active : all;
  const days = await noticeOrganisationDays(sql, config.contentNotices.organisationDays);
  try {
    for (const a of admins) {
      const l = noticeLines(a.locale);
      await mailer.send(
        renderMail("notice_to_organisation", a.locale, a.email, {
          name: a.name || a.email,
          organisation: t?.name ?? "",
          when: mailTime(n.receivedAt, a.locale, a.zone),
          count: days,
          link: `${config.webUrl}/admin/reported-content`,
          details: l.kind(l.kinds[n.itemKind]),
        }),
      );
    }
    return true;
  } catch (err) {
    deps.log?.warn({ err, notice: id }, "notice mail to the organisation's administrators failed");
    await sql`update content_notices set admins_mailed_at = null, admins_mail_attempts = admins_mail_attempts + 1 where id = ${id}`;
    return false;
  }
}

interface StatementRow {
  accountId: string | null;
  userId: string | null;
  tenantId: string | null;
  decidedBy: NoticeHandler;
  action: StatementAction;
  itemKind: string | null;
  itemId: string | null;
  itemLabel: string;
  facts: string;
  ground: DecisionGround;
  rule: string;
  until: Date | null;
  noticeId: string | null;
  automatedDetection: boolean;
  automatedDecision: boolean;
  createdAt: Date;
  sentAt: Date | null;
  undeliverable: boolean;
}

/**
 * Item kinds whose statements go to the organisation's global administrators: its page, and its own
 * mascot blocked by the platform (ADR 0375; the item is the block).
 */
const TO_ORGANISATION = ["organisation", "organisation_mascot"];

/** Mails a statement of reasons to the person it concerns (an organisation's content: its global administrators). True when it is done. */
export async function deliverStatement(deps: MailDeps, id: string): Promise<boolean> {
  const { sql, mailer, config } = deps;
  const [s] = await sql<StatementRow[]>`select * from statements_of_reasons where id = ${id}`;
  if (!s || s.sentAt || s.undeliverable) return true;
  // Each with their zone, for the day the statement names (ADR 0535 addendum Z6).
  const to = (await statementRecipients(sql, s, !!s.itemKind && TO_ORGANISATION.includes(s.itemKind))).filter((r) =>
    mailable(r.email),
  );
  if (!to.length) {
    await sql`update statements_of_reasons set undeliverable = true where id = ${id}`;
    return true;
  }
  const [notice] = s.noticeId
    ? await sql<{ ref: string }[]>`select ref from content_notices where id = ${s.noticeId}`
    : [];
  const by = await decider(sql, config, s.decidedBy, s.tenantId);
  const o = await operatorSettings(sql);
  const lasting = ["muted", "account_restricted", "account_suspended", "seller_restricted"].includes(s.action);
  try {
    for (const r of to) {
      const l = noticeLines(r.locale);
      // A mascot's block is named in the reader's language (the stored label is English).
      const topic = s.itemKind === "organisation_mascot" ? await statementTopic(sql, s.itemId, r.locale) : null;
      await mailer.send(
        renderMail("statement_of_reasons", r.locale, r.email, {
          name: r.name || r.email,
          organisation: by.name,
          topic: topic || s.itemLabel || l.yourAccount,
          inviter: s.action,
          when: mailDay(s.createdAt, r.locale, r.zone),
          link: s.action === "account_suspended" && o.email ? `mailto:${o.email}` : complaintLink(config),
          details: statementDetails(r.locale, r.zone, {
            action: s.action,
            facts: s.facts,
            ground: s.ground,
            rule: s.rule,
            until: s.until,
            noticeRef: notice ? Number(notice.ref) : null,
            automatedDetection: s.automatedDetection,
            automatedDecision: s.automatedDecision,
            lasting,
            courts: o.courts,
            contact: by.contact,
            mascotBlock: s.itemKind === "organisation_mascot",
          }).join("\n"),
          ...(s.tenantId ? { tenantId: s.tenantId } : {}),
        }),
      );
    }
    await sql`update statements_of_reasons set sent_at = now() where id = ${id}`;
    return true;
  } catch (err) {
    deps.log?.warn({ err, statement: id }, "statement of reasons mail failed");
    await sql`update statements_of_reasons set send_attempts = send_attempts + 1 where id = ${id}`;
    return false;
  }
}
