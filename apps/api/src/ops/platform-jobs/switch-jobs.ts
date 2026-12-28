/** The jobs of the switch: payout runs, knowledge providers, notices and moderation, course orders. */
import { z } from "zod";
import { TestKnowledgeProviderRequest, type PayoutWithheld } from "@academy/contracts";
import { HttpError } from "../../errors.js";
import { release, remindSellers } from "../../payments/marketplace-payout-io.js";
import { cancelKitJob } from "../../kits/factory.js";
import { notifyRestriction } from "../../modules/organisation/contract-duties.js";
import {
  categoryFits,
  DECISION_GROUNDS,
  NOTICE_CATEGORIES,
  NOTICE_DECISIONS,
  NOTICE_ENTERED_KINDS,
  NOTICE_GROUNDS,
} from "@academy/contracts";
import { excerptOf, resolveItem } from "../../notices/items.js";
import { decideNotice, fileNotice, liftAccountModeration, moderateAccount } from "../../notices/notices.js";
import {
  muteAsPlatform,
  PlatformMute,
  PlatformRemove,
  PlatformResolve,
  PlatformUnmute,
  removePostAsPlatform,
  resolveReportAsPlatform,
  unmuteAsPlatform,
} from "../../community/platform-decisions.js";

import { Handler, JobRefused, decided, refusedAs } from "./common.js";
import { warnIgnored } from "../../logging/ignored.js";

// ── Extensions for the switch ──────────────────────────────────────────

const RunId = z.object({ runId: z.uuid() }).strict();

/** Releases what the portal pays through a provider's API; the console releases Stripe and manual runs itself. */
const PROVIDER_RUNS = ["mollie", "mangopay", "adyen", "viva"];

/** Platform jobs the console orders (payout releases, notices, moderation): each one's run, by its kind. */
export const switchJobs = {
  /**
   * Releases a prepared marketplace payout run through Mollie, Mangopay, Adyen or Viva, exactly as
   * the platform area does (release() in payments/marketplace-payout-io.ts): the run is locked and
   * moved from prepared to released in one transaction before anything is paid, so a run is never
   * paid twice; asking again fails with payout_run_not_prepared. Each payout's result is in
   * marketplace_payouts. A run cut off by a restart fails as interrupted and is never retried.
   */
  async payout_run_release(job, { sql, config }, log) {
    const { runId } = RunId.parse(job.payload);
    const [run] = await sql<
      { provider: string; status: string }[]
    >`select provider, status from marketplace_payout_runs where id = ${runId}`;
    if (!run) throw new JobRefused("not_found", "no such payout run");
    if (!PROVIDER_RUNS.includes(run.provider))
      throw new JobRefused("wrong_provider", `a ${run.provider} run is released by the console itself`);
    await release({ sql, config }, runId, null);
    await log.platform("payout_run_released", `payout_run:${runId}`);
    const payouts = await sql<
      {
        payoutId: string;
        tenantId: string;
        status: string;
        amountCents: number;
        currency: string;
        providerReference: string | null;
        failedReason: string | null;
      }[]
    >`
      select id as payout_id, tenant_id, status, amount_cents, currency, provider_transfer_id as provider_reference, failed_reason
      from marketplace_payouts where run_id = ${runId} order by created_at, id`;
    return { runId, payouts };
  },

  /** Mails the administrators of the organisations a run withheld for missing seller data. */
  async remind_sellers(job, { sql, mailer, config, log: logger }) {
    const { runId } = RunId.parse(job.payload);
    const [run] = await sql`select 1 from marketplace_payout_runs where id = ${runId}`;
    if (!run) throw new JobRefused("not_found", "no such payout run");
    const withheld = await sql<{ tenantId: string; reasons: PayoutWithheld[] }[]>`
      select tenant_id, withheld as reasons from marketplace_payouts where run_id = ${runId} and status = 'withheld'`;
    await remindSellers({ sql, mailer, webUrl: config.webUrl }, withheld, logger);
    return { organisations: withheld.length };
  },

  /** A test search through one of the platform's knowledge providers; nothing of it is kept. */
  async knowledge_provider_test(job, { knowledgeProviders }) {
    const { providerId, query } = z
      .object({ providerId: z.uuid(), query: TestKnowledgeProviderRequest.shape.query })
      .strict()
      .parse(job.payload);
    try {
      return { test: await knowledgeProviders.test(null, providerId, query) };
    } catch (err) {
      if (err instanceof HttpError && err.code === "not_found")
        throw new JobRefused("not_found", "no such knowledge provider of the platform");
      throw err;
    }
  },

  /**
   * Mails the organisation's global administrators the statement of reasons for a restriction the
   * console imposed in organisation_restrictions, or that it was lifted (ADR 0267). The restriction
   * stands whatever happens to the mail; asking again mails again.
   */
  async organisation_restriction_notice(job, { sql, mailer, config }, log) {
    const { restrictionId, event } = z
      .object({ restrictionId: z.uuid(), event: z.enum(["imposed", "lifted"]) })
      .strict()
      .parse(job.payload);
    const [r] = await sql<
      { tenantId: string }[]
    >`select tenant_id from organisation_restrictions where id = ${restrictionId}`;
    if (!r) throw new JobRefused("not_found", "no such restriction");
    try {
      const { told } = await notifyRestriction({ sql, mailer, config }, restrictionId, event);
      await log.org(
        r.tenantId,
        event === "imposed" ? "restriction_notified" : "restriction_lift_notified",
        `restriction:${restrictionId}`,
        { told },
      );
      return { restrictionId, event, told };
    } catch (err) {
      if (err instanceof HttpError && err.code === "not_lifted") throw new JobRefused("not_lifted", err.message);
      throw new JobRefused("mail_failed", "the mail server refused; ask again later");
    }
  },

  /**
   * A notice that came by email to the address on the website's contact point page, entered by the
   * platform's team (ADR 0332): from here it runs as one from the portal, with its receipt mailed at once.
   */
  async content_notice_enter(job, deps, log) {
    const p = z
      .object({
        reporterName: z.string().trim().max(200).default(""),
        reporterEmail: z.email().max(320),
        reporterLocale: z.enum(["en", "de", "fr", "es", "it", "et"]).nullable().default(null),
        kind: z.enum(NOTICE_ENTERED_KINDS),
        itemId: z.uuid().nullable().default(null),
        link: z.string().trim().max(2000).nullable().default(null),
        label: z.string().trim().max(300).default(""),
        ground: z.enum(NOTICE_GROUNDS),
        category: z.enum(NOTICE_CATEGORIES),
        explanation: z.string().trim().min(10).max(5000),
        goodFaith: z.literal(true),
        receivedAt: z.iso.datetime(),
      })
      .strict()
      .parse(job.payload);
    if (!categoryFits(p.ground, p.category))
      throw new JobRefused("validation_failed", "the category doesn't fit the ground");
    const receivedAt = new Date(p.receivedAt);
    if (receivedAt.getTime() > Date.now() + 60_000)
      throw new JobRefused("validation_failed", "the notice can't arrive in the future");
    if (p.kind !== "other" && !p.itemId && !p.link)
      throw new JobRefused("validation_failed", "say where the content is: the item or a link");
    const item = await resolveItem(deps.sql, p.kind, p.itemId);
    if (!item) throw new JobRefused("not_found", `no such ${p.kind.replace(/_/g, " ")}`);
    const filed = await fileNotice(deps, {
      source: "email",
      reporter: { accountId: null, name: p.reporterName, email: p.reporterEmail, locale: p.reporterLocale },
      item: { ...item, label: item.label || p.label },
      ground: p.ground,
      category: p.category,
      explanation: p.explanation,
      receivedAt,
      enteredBy: job.requestedBy,
      link: p.link ?? item.link,
      excerpt: await excerptOf(deps.sql, deps.keyring, item).catch(
        warnIgnored("ops.switch-excerpt", "an item's excerpt can't be opened: it is listed without one", null),
      ),
    });
    const [n] = await deps.sql<
      { receiptSentAt: Date | null; handler: string }[]
    >`select receipt_sent_at, handler from content_notices where id = ${filed.id}`;
    await log.platform("notice_entered", `notice:${filed.id}`, { ref: filed.ref, kind: p.kind, handler: n!.handler });
    return { noticeId: filed.id, ref: filed.ref, handler: n!.handler, receiptSent: !!n!.receiptSentAt };
  },

  /** The platform's decision on a notice (ADR 0332): the measure, the decision's mail to the reporter, the statement of reasons. */
  async content_notice_decide(job, deps) {
    const p = z
      .object({
        noticeId: z.uuid(),
        decision: z.enum(NOTICE_DECISIONS),
        facts: z.string().trim().min(10).max(3000),
        ground: z.enum(DECISION_GROUNDS).nullable().default(null),
        rule: z.string().trim().max(500).default(""),
        automated: z.boolean().default(false),
        until: z.iso.datetime().nullable().default(null),
      })
      .strict()
      .parse(job.payload);
    const { statementId } = await refusedAs(() =>
      decideNotice(
        deps,
        p.noticeId,
        { ...p, until: p.until ? new Date(p.until) : null },
        { by: "platform", operator: job.requestedBy },
      ),
    );
    const [n] = await deps.sql<
      { reporterToldAt: Date | null }[]
    >`select reporter_told_at from content_notices where id = ${p.noticeId}`;
    const [st] = statementId
      ? await deps.sql<
          { sentAt: Date | null; undeliverable: boolean }[]
        >`select sent_at, undeliverable from statements_of_reasons where id = ${statementId}`
      : [];
    return {
      noticeId: p.noticeId,
      statementId,
      reporterTold: !!n?.reporterToldAt,
      statementSent: st ? !!st.sentAt : null,
    };
  },

  /** Restricts or suspends an account with a statement of reasons, outside a notice too (ADR 0332). */
  async account_moderation(job, deps) {
    const p = z
      .object({
        accountId: z.uuid(),
        kind: z.enum(["restricted", "suspended"]),
        facts: z.string().trim().min(10).max(3000),
        ground: z.enum(DECISION_GROUNDS),
        rule: z.string().trim().min(3).max(500),
        until: z.iso.datetime().nullable().default(null),
      })
      .strict()
      .parse(job.payload);
    const m = await refusedAs(() =>
      moderateAccount(deps, {
        ...p,
        until: p.until ? new Date(p.until) : null,
        noticeId: null,
        operator: job.requestedBy,
      }),
    );
    const [st] = await deps.sql<
      { sentAt: Date | null }[]
    >`select sent_at from statements_of_reasons where id = ${m.statementId}`;
    return { measureId: m.id, statementId: m.statementId, statementSent: !!st?.sentAt };
  },

  /** Ends the platform's measure on an account. */
  async account_moderation_lift(job, deps) {
    const p = z
      .object({ accountId: z.uuid(), note: z.string().trim().min(5).max(2000) })
      .strict()
      .parse(job.payload);
    if (!(await liftAccountModeration(deps, { accountId: p.accountId, note: p.note, operator: job.requestedBy })))
      throw new JobRefused("not_restricted", "no measure is in force on this account");
    return { accountId: p.accountId, lifted: true };
  },

  // ── The platform's decisions on the community board (ADR 0450): general areas, the platform's Creative rooms ──

  /** Keeps or hides a reported post, with the statement of reasons and the post's notices decided. */
  async community_report_resolve(job, deps, log) {
    const out = await decided(() => resolveReportAsPlatform(deps, PlatformResolve.parse(job.payload), job.requestedBy));
    await log.platform("community_report_resolved", `community_post:${out.postId}`, {
      outcome: out.outcome,
      statementId: out.statementId,
      reports: out.reports,
    });
    return out;
  },

  /** Removes a post (into its author's trash, marked as moderated), with the statement of reasons. */
  async community_post_remove(job, deps, log) {
    const out = await decided(() => removePostAsPlatform(deps, PlatformRemove.parse(job.payload), job.requestedBy));
    await log.platform("community_post_removed", `community_post:${out.postId}`, { statementId: out.statementId });
    return out;
  },

  /** Mutes an author in a platform area, with the statement of reasons. */
  async community_mute(job, deps, log) {
    const out = await decided(() => muteAsPlatform(deps, PlatformMute.parse(job.payload), job.requestedBy));
    await log.platform("community_muted", `account:${out.accountId}`, {
      area: out.areaId,
      until: out.until,
      statementId: out.statementId,
    });
    return out;
  },

  /** Ends a mute in a platform area. */
  async community_unmute(job, deps, log) {
    const out = await decided(() => unmuteAsPlatform(deps, PlatformUnmute.parse(job.payload)));
    await log.platform("community_unmuted", `account:${out.accountId}`, { area: out.areaId });
    return out;
  },

  /** Cancels a person's course order in the course factory: the order hears of it, with its refund and notice (ADR 0251). */
  async kit_order_cancel(job, { sql }, log) {
    const { jobId } = z.object({ jobId: z.uuid() }).strict().parse(job.payload);
    const [kit] = await sql<{ kind: string }[]>`select kind from kit_jobs where id = ${jobId}`;
    if (!kit) throw new JobRefused("not_found", "no such course factory job");
    if (kit.kind !== "order") throw new JobRefused("not_an_order", `a ${kit.kind} job isn't a person's order`);
    await cancelKitJob(sql, jobId);
    await log.platform("kit.job_cancelled", `kit_job:${jobId}`);
    return { jobId, status: "cancelled" };
  },
} satisfies Record<string, Handler>;
