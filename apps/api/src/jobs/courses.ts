import { onOrderJobChanged, startPaidOrders } from "../companion/orders.js";
import { makeDueAudio } from "../audio/worker.js";
import { onKitOrderChanged } from "../kits/order.js";
import type { JobContext } from "./context.js";

/** Courses on request: the factory's news about an order, and paid orders started every minute. */
export function startCourseOrders({ services, log, config }: JobContext) {
  // Courses on request (ADR 0148, 0166, 0251): the course factory's news about a person's order, their
  // own or at their organisation, become notices in their vault; orders paid with money start once Stripe says so.
  const orderDeps = {
    sql: services.sql,
    keys: services.personKeys,
    kms: services.kms,
    config,
    log,
    mailer: services.mailer,
  };
  const stopOrderJobs = onKitOrderChanged((e) => onOrderJobChanged(orderDeps, e));
  let ordersStarting: Promise<unknown> | undefined;
  const ordersTimer = setInterval(() => {
    ordersStarting ??= startPaidOrders(orderDeps)
      .catch((err: unknown) => log.error({ err }, "starting paid course orders failed"))
      .finally(() => (ordersStarting = undefined));
  }, 60_000);
  ordersTimer.unref();
  return { stopOrderJobs, ordersTimer };
}

/** The audio versions of courses that are due, every minute. */
export function startCourseAudio({ services, log, config }: JobContext) {
  // The audio versions of courses that are due (ADR 0438), one run at a time.
  let audioMaking: Promise<unknown> | undefined;
  const audioTimer = setInterval(() => {
    audioMaking ??= makeDueAudio({ sql: services.sql, router: services.aiRouter, store: services.store, config, log })
      .catch((err: unknown) => log.error({ err }, "making course audio failed"))
      .finally(() => (audioMaking = undefined));
  }, 60_000);
  audioTimer.unref();
  return audioTimer;
}
