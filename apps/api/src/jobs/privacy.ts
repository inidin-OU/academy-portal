import { deliverPrivacyRequestMail } from "../modules/privacy-requests/delivery.js";
import type { JobContext } from "./context.js";

/** Mails about data requests, every 15 seconds. */
export function startPrivacyRequestMail({ services, log, config }: JobContext) {
  let privacyMailSweep: Promise<void> | undefined;
  const privacyMailTimer = setInterval(() => {
    if (!privacyMailSweep)
      privacyMailSweep = deliverPrivacyRequestMail({ sql: services.sql, mailer: services.mailer, config, log })
        .catch(() => log.warn({}, "data request mail worker failed"))
        .finally(() => {
          privacyMailSweep = undefined;
        });
  }, 15_000);
  privacyMailTimer.unref();
  return { privacyMailTimer, privacyMailSweep: () => privacyMailSweep };
}
