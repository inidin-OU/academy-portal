import { refreshOperatorSettings } from "../operator/settings.js";
import { rtcOf } from "../realtime/rtc-targets.js";
import type { JobContext } from "./context.js";

/** The settings the admin console sets, read at the start (awaited) and every minute. */
export async function startSettingsReaders({ services, log, config }: JobContext) {
  const rtc = rtcOf(services, config);
  const probeFailed = (err: unknown) => log.error({ err }, "probing the RTC targets failed");
  // The marketplace's payout runs are prepared and scheduled by the admin console (ADR 0469); the portal only executes them.
  // The payment providers' accounts, how Content Credentials are signed (ADR 0364) and the operator's
  // settings, as the console sets them: read at start and every minute.
  const readers = [
    ["Stripe account", services.platformStripe],
    ["Mollie account", services.platformMollie],
    ["Mangopay account", services.platformMangopay],
    ["Adyen account", services.platformAdyen],
    ["Viva account", services.platformViva],
    ["Content Credentials settings", services.platformContentCredentials],
    ["operator settings", { refresh: () => refreshOperatorSettings(services.sql, config, services.kms) }],
    // The RTC targets (ADR 0477): read, then probed in the background, so a slow media server never holds the start up.
    ["RTC targets", { refresh: () => rtc.refresh().then(() => void rtc.probe().catch(probeFailed)) }],
  ] as const;
  const readAll = () =>
    Promise.all(
      readers.map(([what, r]) =>
        r.refresh().catch((err: unknown) => log.error({ err }, `reading the platform's ${what} failed`)),
      ),
    );
  await readAll();
  const stripeTimer = setInterval(() => void readAll(), 60_000);
  stripeTimer.unref();
  // The platform's Stripe webhook is the console's to keep complete (Finance, Providers shows what it lacks); the portal writes nothing there.
  return stripeTimer;
}
