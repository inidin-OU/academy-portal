import { remindExpiringSecrets } from "../modules/sso/reminders.js";
import type { JobContext } from "./context.js";

/** People from before the sign-in directory, added to it once. */
export function startSignInBackfill({ services, log, config }: JobContext) {
  // People who existed before the sign-in directory can sign in by email too.
  void services.identities
    .backfill(services.sql, config.cell.id)
    .then((n) => n && log.info({ added: n }, "sign-in directory backfilled"))
    .catch((err) => log.error({ err }, "sign-in directory backfill failed"));
}

/** Reminders of company sign-ins' client secrets: first after a minute, then every six hours. */
export function startSecretReminders({ services, log, config }: JobContext) {
  // Administrators hear in time when their company sign-in's client secret runs out.
  const remind = () =>
    void remindExpiringSecrets(services.sql, services.mailer, config.webUrl).catch((err) =>
      log.error({ err }, "sign-in secret reminders failed"),
    );
  const remindFirst = setTimeout(remind, 60_000);
  const remindTimer = setInterval(remind, 6 * 3600_000);
  remindFirst.unref();
  remindTimer.unref();
  return { remindFirst, remindTimer };
}
