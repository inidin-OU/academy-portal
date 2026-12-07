import { chargeRelaySessions, sweepRelaySessions } from "../relay/sessions.js";
import { sweepLiveWaitlists } from "../modules/live/waitlist.js";
import type { JobContext } from "./context.js";

/** Relayed live sessions: their sweep every five minutes and their booking every 30 seconds. */
export function startRelaySessionSweeps({ services, log }: JobContext) {
  // Relayed live sessions (ADR 0334): unused tickets lose their sealed secret, rows go after 30 days.
  const sweepRelay = () =>
    void sweepRelaySessions(services.sql).catch((err) => log.error({ err }, "relay session sweep failed"));
  const relayTimer = setInterval(sweepRelay, 5 * 60 * 1000);
  relayTimer.unref();
  // Their minutes and cost, from the seconds the node recorded at the end, not from the browser (ADR 0358).
  let relayCharging: Promise<unknown> | undefined;
  const relayChargeTimer = setInterval(() => {
    if (!relayCharging)
      relayCharging = chargeRelaySessions({ sql: services.sql, redis: services.redis, router: services.aiRouter, log })
        .catch((err) => log.error({ err }, "relay session booking failed"))
        .finally(() => {
          relayCharging = undefined;
        });
  }, 30_000);
  relayChargeTimer.unref();
  return { relayTimer, relayChargeTimer };
}

/** Waiting lists of live sessions, every minute. */
export function startLiveWaitlists({ services, log, config }: JobContext) {
  let waitlistSweep: Promise<void> | undefined;
  const waitlistTimer = setInterval(() => {
    if (!waitlistSweep)
      waitlistSweep = sweepLiveWaitlists(services.sql, services.mailer, config.webUrl, log)
        .catch((err) => log.error({ err }, "live waitlist worker failed"))
        .finally(() => {
          waitlistSweep = undefined;
        });
  }, 60_000);
  waitlistTimer.unref();
  return { waitlistTimer, waitlistSweep: () => waitlistSweep };
}
