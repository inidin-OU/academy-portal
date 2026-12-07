import { sweepNotices } from "../notices/notices.js";
import { noticeOrganisationDays } from "../notices/deadline.js";
import type { JobContext } from "./context.js";

/** Notices about content, every minute. */
export function startContentNotices({ services, log, config }: JobContext) {
  // Notices about content (ADR 0332): an organisation's open ones go to the platform's team after its days; refused mails again.
  let contentNoticeSweep: Promise<unknown> | undefined;
  // Its days are the platform's setting, which the admin console seeds and changes; the configuration is the fallback.
  const noticesTimer = setInterval(() => {
    if (!contentNoticeSweep)
      contentNoticeSweep = noticeOrganisationDays(services.sql, config.contentNotices.organisationDays)
        .then((days) =>
          sweepNotices({ sql: services.sql, redis: services.redis, mailer: services.mailer, config, log }, days),
        )
        .catch((err) => log.error({ err }, "notice sweep failed"))
        .finally(() => {
          contentNoticeSweep = undefined;
        });
  }, 60_000);
  noticesTimer.unref();
  return noticesTimer;
}
