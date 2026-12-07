import type { BadgeIssuer } from "../interop/badges.js";
import { issueRoundCertificates, mailRoundCertificates } from "../modules/teams/certificates.js";
import { sendTrainingReminders } from "../modules/teams/reminders.js";
import { sendTrainingReports } from "../modules/teams/report-subscriptions.js";
import { sendReportDefinitions } from "../modules/teams/report-definition-schedule.js";
import { orgAdminPaused } from "../auth/two-factor.js";
import { runAutomation } from "../modules/rules/engine.js";
import { revokeTokens } from "../auth/plugin.js";
import { emitTimedWebhookEvents } from "../webhooks/timed.js";
import { runDueHrSyncs, runPendingHrWebhooks } from "../hr/sync.js";
import { sendHrEvidence } from "../hr/evidence.js";
import { deliverToPerson } from "../notify/deliver.js";
import type { JobContext, JobHandles } from "./context.js";

/**
 * The hourly round of required trainings, reports, rules, timed webhook events and HR systems. Its
 * first run is set here (after 90 seconds); its hourly timer comes later, in startHourlyTrainings.
 */
export function startTrainings({ services, log, config }: JobContext, issuer: BadgeIssuer) {
  // Required trainings: renewals, assignment mails, due and overdue reminders, Monday overviews.
  const trainings = () => {
    // Reminders go by Slack or Teams where that is the person's channel (ADR 0065, 0072).
    const deliver = (
      tenantId: string,
      userId: string,
      msg: { title: string; text: string; link: { url: string; label: string } },
    ) =>
      deliverToPerson(
        { sql: services.sql, keyring: services.keyring, kms: services.kms, config },
        tenantId,
        userId,
        msg,
      );
    void sendTrainingReminders(services.sql, services.mailer, config.webUrl, new Date(), deliver)
      .then(() => issueRoundCertificates(services.sql, issuer))
      .then(() => mailRoundCertificates(services.sql, issuer, services.mailer, config.webUrl))
      .catch((err) => log.error({ err }, "training reminders failed"));
    // Report subscriptions share the hourly sweep, but a failed reminder must not block them.
    const paused = (tenantId: string, userId: string) =>
      orgAdminPaused(services.sql, config.allowSignup, { sub: userId, tid: tenantId });
    void sendTrainingReports(services.sql, services.mailer, config.webUrl, new Date(), paused).catch((err) =>
      log.error({ err }, "training reports failed"),
    );
    // Saved reports on a schedule, to each recipient as they may see them (ADR 0052).
    void sendReportDefinitions(services.sql, services.mailer, config.webUrl, new Date(), paused).catch((err) =>
      log.error({ err }, "saved reports failed"),
    );
    // Rules and teams that follow conditions (ADR 0053).
    void runAutomation(services.sql, services.mailer, config.webUrl, async (ids) => {
      for (const id of ids) await revokeTokens(services.redis, id);
    }).catch((err) => log.error({ err }, "rules failed"));
    // Webhook events of time passing: due soon, overdue, validity ending (ADR 0033).
    void emitTimedWebhookEvents(services.sql).catch((err) => log.error({ err }, "timed webhook events failed"));
    // HR systems: each connection's daily run at its hour (ADR 0039).
    void runDueHrSyncs(
      {
        sql: services.sql,
        keyring: services.keyring,
        identities: services.identities,
        redis: services.redis,
        mailer: services.mailer,
        log,
        config,
        connectors: services.connectors,
      },
      log,
    );
    // Completed trainings back to the HR system (ADR 0074), after their certificates are issued.
    void sendHrEvidence({ sql: services.sql, keyring: services.keyring, config, issuer }, log).catch((err) =>
      log.error({ err }, "HR evidence failed"),
    );
  };
  const trainingsFirst = setTimeout(trainings, 90_000);
  return { trainings, trainingsFirst };
}

/**
 * The trainings' hourly timer, then the HR webhook queue every 15 seconds (and once now), then both
 * trainings timers unref'd: in this order, as it always was.
 */
export function startHourlyTrainings(
  { services, log, config }: JobContext,
  { trainings, trainingsFirst }: JobHandles<typeof startTrainings>,
) {
  const trainingsTimer = setInterval(trainings, 3600_000);
  let hrWebhookSweep: Promise<void> | undefined;
  const processHrHooks = () => {
    if (!hrWebhookSweep)
      hrWebhookSweep = runPendingHrWebhooks(
        {
          sql: services.sql,
          keyring: services.keyring,
          identities: services.identities,
          redis: services.redis,
          mailer: services.mailer,
          log,
          config,
        },
        log,
      )
        .catch((err) => log.error({ err }, "HR webhook queue failed"))
        .finally(() => {
          hrWebhookSweep = undefined;
        });
  };
  const hrWebhookTimer = setInterval(processHrHooks, 15_000);
  hrWebhookTimer.unref();
  processHrHooks();
  trainingsFirst.unref();
  trainingsTimer.unref();
  return { trainingsTimer, hrWebhookTimer, hrWebhookSweep: () => hrWebhookSweep };
}
