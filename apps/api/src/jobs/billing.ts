/** Scheduled billing work for purchases, subscriptions, administrator notices and settlements. */
import { sweepCourseOffers } from "../modules/commerce/offers.js";
import { sweepPremium } from "../premium/subscriptions.js";
import { sweepOrgSubscriptions } from "../billing/subscriptions.js";
import { sendBlockedPlanNotices } from "../billing/subscriptions/plan-notices.js";
import { sweepAddonOrders } from "../billing/addon-orders.js";
import { sweepRecurringAddons } from "../billing/recurring-addons.js";
import { sweepPlanUsage } from "../billing/usage.js";
import { sweepBetaPlanEnds } from "../billing/beta-plans.js";
import { sendMonthlyReports } from "../pro/report.js";
import { sweepTermChanges } from "../payments/marketplace-term-changes.js";
import { countRecipients } from "../compliance/dsa-recipients.js";
import { issueCommissionCorrections, issueFinishedMonths } from "../payments/commission-invoices.js";
import type { JobContext } from "./context.js";

/** Course offers, every minute. */
export function startCourseOffers({ services, log, config }: JobContext) {
  let offerSweep: Promise<void> | undefined;
  const offerTimer = setInterval(() => {
    if (!offerSweep)
      offerSweep = sweepCourseOffers(
        { sql: services.sql, keyring: services.keyring, kms: services.kms, config, mailer: services.mailer },
        log,
      )
        .catch((err) => log.error({ err }, "course offer sweep failed"))
        .finally(() => {
          offerSweep = undefined;
        });
  }, 60_000);
  offerTimer.unref();
  return { offerTimer, offerSweep: () => offerSweep };
}

/** Changes of the marketplace's terms, every five minutes. */
export function startTermChanges({ services, log, config }: JobContext) {
  // Changes of the marketplace's terms (ADR 0331): announced within minutes, applied 15 days after the mail.
  let termSweep: Promise<unknown> | undefined;
  const termTimer = setInterval(() => {
    if (!termSweep)
      termSweep = sweepTermChanges({ sql: services.sql, mailer: services.mailer, config }, log)
        .catch((err) => log.error({ err }, "marketplace term change sweep failed"))
        .finally(() => {
          termSweep = undefined;
        });
  }, 5 * 60_000);
  termTimer.unref();
}

/**
 * Commission invoices (ADR 0552): the finished months' own (F5) and corrective ones for late bookings, first after
 * three minutes, then every six hours. Several late payment notices of a month share one correction; each invoice is
 * issued once also with several API processes (a lock).
 */
export function startCommissionCorrections({ services, log }: JobContext) {
  const issue = () =>
    void issueFinishedMonths(services.sql, log)
      .then(() => issueCommissionCorrections(services.sql, log))
      .catch((err) => log.error({ err }, "issuing commission invoices failed"));
  const correctionsFirst = setTimeout(issue, 180_000);
  correctionsFirst.unref();
  const correctionsTimer = setInterval(issue, 6 * 3600_000);
  correctionsTimer.unref();
}

/** The monthly active recipients under the DSA: first after two minutes, then hourly. */
export function startDsaCount({ services, log }: JobContext) {
  // The monthly active recipients (Art. 24(3) DSA, ADR 0331): noted every hour, first soon after the start.
  const countDsa = () =>
    void countRecipients(services.sql).catch((err) => log.error({ err }, "counting the DSA recipients failed"));
  const dsaFirst = setTimeout(countDsa, 120_000);
  dsaFirst.unref();
  const dsaTimer = setInterval(countDsa, 3600_000);
  dsaTimer.unref();
}

/** Pro subscriptions of learners, every minute. */
export function startPremium({ services, log, config }: JobContext) {
  let premiumSweep: Promise<void> | undefined;
  const premiumTimer = setInterval(() => {
    if (!premiumSweep)
      premiumSweep = sweepPremium({ sql: services.sql, config, mailer: services.mailer }, log)
        .catch((err) => log.error({ err }, "premium sweep failed"))
        .finally(() => {
          premiumSweep = undefined;
        });
  }, 60_000);
  premiumTimer.unref();
  return { premiumTimer, premiumSweep: () => premiumSweep };
}

/** Organisation plans every minute; their usage first after 150 seconds, then every six hours. */
export function startOrganisationPlans({ services, log, config }: JobContext) {
  // Organisation plans (ADR 0098): Stripe read back every minute where due; usage and warnings every six hours.
  let orgSweep: Promise<void> | undefined, usageSweep: Promise<void> | undefined;
  const orgTimer = setInterval(() => {
    // Add-ons bought once (ADR 0413) are read back in the same round.
    if (!orgSweep)
      orgSweep = sweepOrgSubscriptions({ sql: services.sql, config }, log)
        .then(() => sendBlockedPlanNotices(services.sql, services.mailer, config.webUrl))
        .then(() => sweepAddonOrders({ sql: services.sql, config, mailer: services.mailer, log }))
        .then(() => sweepRecurringAddons({ sql: services.sql, config, mailer: services.mailer, log }))
        .catch((err) => log.error({ err }, "organisation plan sweep failed"))
        .finally(() => {
          orgSweep = undefined;
        });
  }, 60_000);
  orgTimer.unref();
  const measure = () => {
    if (!usageSweep)
      usageSweep = sweepPlanUsage({ sql: services.sql, mailer: services.mailer, webUrl: config.webUrl }, log)
        .catch((err) => log.error({ err }, "plan usage sweep failed"))
        .finally(() => {
          usageSweep = undefined;
        });
  };
  const usageFirst = setTimeout(measure, 150_000);
  usageFirst.unref();
  const usageTimer = setInterval(measure, 6 * 3600_000);
  usageTimer.unref();
  return { orgTimer, usageFirst, usageTimer, orgSweep: () => orgSweep, usageSweep: () => usageSweep };
}

/** The end of beta plans, every 15 minutes. */
export function startBetaPlanEnds({ services, log, config }: JobContext) {
  // The end of beta plans (ADR 0408): mailed when the team sets or moves it, and a week before.
  let betaSweep: Promise<unknown> | undefined;
  const betaTimer = setInterval(() => {
    if (!betaSweep)
      betaSweep = sweepBetaPlanEnds({ sql: services.sql, mailer: services.mailer, webUrl: config.webUrl }, log)
        .catch((err) => log.error({ err }, "beta plan end sweep failed"))
        .finally(() => {
          betaSweep = undefined;
        });
  }, 15 * 60_000);
  betaTimer.unref();
}

/** Pro learners' monthly reports, looked at every six hours. */
export function startMonthlyReports({ services, log, config }: JobContext) {
  // Pro learners' monthly reports (ADR 0100): looked at every six hours, sent once a month.
  const reportTimer = setInterval(() => {
    void sendMonthlyReports({ sql: services.sql, mailer: services.mailer, config }, log).catch((err) =>
      log.error({ err }, "monthly reports failed"),
    );
  }, 6 * 3600_000);
  reportTimer.unref();
  return reportTimer;
}
