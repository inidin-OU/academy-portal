/**
 * Course orders to the course factory and back: the sealed brief, starting the order job, the job's news
 * as notices, and points or money back for a course that won't come (ADR 0147, 0251).
 */
import { COURSE_COST_CAPS, courseCostCaps } from "../../kits/cost-caps.js";
import type { Mailer } from "../../mail/mailer.js";
import { confirmCourseOrder } from "../../modules/commerce/confirmation.js";
import { StartCourseRequest, type LearningWish, type OrderSize } from "@academy/contracts";
import type { Config } from "../../config.js";
import type { PlatformKms } from "../../crypto/kms.js";
import type { PersonKeyring } from "../../crypto/person-keys.js";
import type { Sql } from "../../db/client.js";
import { offerStripe } from "../../payments/offers-stripe.js";
import { platformStripe } from "../../premium/subscriptions.js";
import { startKitOrder, type KitOrderEvent } from "../../kits/order.js";
import { outsideMerge } from "../merge-lock.js";
import { orgCourseSettings } from "../../commons/org-courses.js";
import { asPerson } from "../memory.js";
import { wishesOf } from "../plan.js";
import { leaveNotice } from "../radar.js";
import { courseOrderDone, courseOrderGivenBack } from "../features.js";
import type { OrderRow } from "./common.js";
import { refundPoints } from "./points.js";

const LEVEL: Record<string, "beginner" | "intermediate" | "advanced"> = {
  none: "beginner",
  beginner: "beginner",
  intermediate: "intermediate",
  advanced: "advanced",
};

/**
 * The factory's brief from a learning wish: what it says about the person goes sealed (ADR 0147).
 * The budget is Pro's, or the organisation's for one course (ADR 0161).
 */
export function briefOf(
  wish: LearningWish,
  size: OrderSize,
  language: string,
  caps: { costCap: number; hardCap: number } = {
    costCap: COURSE_COST_CAPS.proSoftEur,
    hardCap: COURSE_COST_CAPS.proHardEur,
  },
): StartCourseRequest {
  const notes = [
    wish.area && `Area: ${wish.area}`,
    wish.technologies.length && `Technologies: ${wish.technologies.join(", ")}`,
    wish.formats.length && `Preferred formats: ${wish.formats.join(", ")}`,
    wish.hoursPerWeek && `About ${wish.hoursPerWeek} hours a week`,
    wish.deadline && `Wanted by ${wish.deadline}`,
  ]
    .filter(Boolean)
    .join(". ");
  return StartCourseRequest.parse({
    title: (wish.topic ?? "My course").slice(0, 200).padEnd(3, "."),
    language: wish.language ?? (["de", "en", "fr", "es", "it"].includes(language) ? language : "en"),
    domain: "general",
    audience: wish.purpose ? `one learner (${wish.purpose})` : "one learner",
    level: LEVEL[wish.level ?? "beginner"] ?? "beginner",
    size,
    ...(notes ? { notes: notes.slice(0, 2000) } : {}),
    ...(wish.goal ? { goal: wish.goal.slice(0, 1000) } : {}),
    ...(wish.prior ? { prior: wish.prior.slice(0, 1000) } : {}),
    ...(wish.context ? { context: wish.context.slice(0, 1000) } : {}),
    approveObjectives: true,
    costCap: caps.costCap,
    ...(caps.hardCap > caps.costCap ? { hardCap: caps.hardCap } : {}),
  });
}

/**
 * What starting, finishing and giving back orders needs: the database, the person keys, the platform's KMS, the
 * configuration, a log and, for money orders, the mailer.
 */
export interface OrderDeps {
  sql: Sql;
  keys: PersonKeyring;
  kms: PlatformKms;
  config: Config;
  log: { error(obj: unknown, msg?: string): void };
  /** For the confirmation of a course bought with money (ADR 0278). */
  mailer?: Mailer;
}

/**
 * Starts the course factory's order job for a paid order (ADR 0251); when that fails, the order is
 * refunded. A person's course comes from the platform's topics, a member's from the organisation's.
 */
export async function startOrder(deps: OrderDeps, orderId: string): Promise<boolean> {
  const { sql, keys, kms } = deps;
  // Claimed before the job starts: the minute's sweep and the start after an order paid by the
  // organisation can't both take it, on one API process or several.
  const [o] = await sql<
    OrderRow[]
  >`update course_orders set status = 'started' where id = ${orderId} and status = 'paid' and kit_job_id is null returning *`;
  if (!o) return false;
  try {
    const p = { tenantId: o.tenantId, userId: o.userId };
    const { wish, language } = await asPerson(sql, p, async (tx) => {
      const w = o.wishId ? (await wishesOf(tx, keys, p)).find((x) => x.id === o.wishId) : undefined;
      const [u] = await tx<{ locale: string | null }[]>`select locale from users where id = ${o.userId}`;
      return { wish: w?.wish ?? null, language: u?.locale ?? "en" };
    });
    if (!wish) throw new Error("the wish is gone");
    let jobId: string;
    if (o.pay === "organisation") {
      // At the organisation, on its AI and within its budget for one course (ADR 0161, 0166).
      const settings = await orgCourseSettings(sql, o.tenantId);
      if (!settings.requests) throw new Error("the organisation no longer offers courses on request");
      jobId = await startKitOrder(sql, kms, {
        request: briefOf(wish, o.size, language, settings),
        owner: { tenantId: o.tenantId, userId: o.userId },
      });
    } else {
      // Pro: the caps as the console keeps them (platform_settings 'courseCostCaps').
      const caps = await courseCostCaps(sql);
      jobId = await startKitOrder(sql, kms, {
        request: briefOf(wish, o.size, language, { costCap: caps.proSoftEur, hardCap: caps.proHardEur }),
        owner: { accountId: o.accountId! },
      });
    }
    await sql`update course_orders set kit_job_id = ${jobId} where id = ${o.id} and status = 'started' and kit_job_id is null`;
    if (o.pay === "money" && deps.mailer)
      await confirmCourseOrder({ sql, config: deps.config, mailer: deps.mailer }, o.id).catch((err) =>
        deps.log.error(
          { order: o.id, err: err instanceof Error ? err.message : String(err) },
          "course order confirmation not sent",
        ),
      );
    return true;
  } catch (err) {
    deps.log.error(
      { order: o.id, err: err instanceof Error ? err.message : String(err) },
      "course order could not start",
    );
    await giveBack(deps, o.id, "failed");
    return false;
  }
}

/** Points or money back, once: for an order whose course won't come. */
async function giveBack(deps: OrderDeps, orderId: string, status: "failed" | "cancelled"): Promise<void> {
  const { sql, config } = deps;
  const [o] = await sql<
    OrderRow[]
  >`update course_orders set status = ${status}, finished_at = now() where id = ${orderId} and status in ('paid', 'started') returning *`;
  if (!o) return;
  await courseOrderGivenBack(sql, o.id);
  if (o.pay === "points") await refundPoints(sql, o.id);
  else if (o.paymentIntent) {
    const cfg = platformStripe(config);
    if (!cfg) return;
    try {
      await offerStripe(
        cfg,
        "POST",
        "refunds",
        { payment_intent: o.paymentIntent, reason: "requested_by_customer", metadata: { academy_course_order: o.id } },
        `course-order-refund-${o.id}`,
      );
      await sql`update course_orders set status = 'refunded' where id = ${o.id}`;
    } catch (err) {
      deps.log.error(
        { order: o.id, err: err instanceof Error ? err.message : String(err) },
        "course order refund failed; refund it in Stripe",
      );
    }
  }
}

/** The course factory's news about a person's order job (ADR 0251): their order and their notices. */
export async function onOrderJobChanged(deps: OrderDeps, e: KitOrderEvent): Promise<void> {
  const { sql } = deps;
  const [first] = await sql<{ userId: string }[]>`select user_id from course_orders where kit_job_id = ${e.jobId}`;
  if (!first) return;
  // Not while the order's membership moves into the platform's memory (ADR 0352); read again after it.
  await outsideMerge(sql, first.userId, () => orderJobChanged(deps, e));
}

async function orderJobChanged(deps: OrderDeps, e: KitOrderEvent): Promise<void> {
  const { sql, keys } = deps;
  const [o] = await sql<OrderRow[]>`select * from course_orders where kit_job_id = ${e.jobId}`;
  if (!o) return;
  const p = { tenantId: o.tenantId, userId: o.userId };
  const topic = `${e.title}\n${e.title}`;
  if (e.status === "done" && e.courseId) {
    await sql`update course_orders set status = 'done', course_id = ${e.courseId}, finished_at = now() where id = ${o.id} and status = 'started'`;
    // The features bought with it now name the course; their audio is made (ADR 0437).
    await courseOrderDone(sql, o.id, e.courseId);
    await asPerson(sql, p, (tx) =>
      leaveNotice(tx, keys, p, { kind: "course_ready", courseId: e.courseId!, wishId: o.wishId ?? undefined, topic }),
    );
    return;
  }
  if (e.status === "failed" || e.status === "cancelled") {
    await giveBack(deps, o.id, e.status);
    await asPerson(sql, p, (tx) =>
      leaveNotice(tx, keys, p, { kind: "course_failed", wishId: o.wishId ?? undefined, topic }),
    );
  }
}

/** Paid orders whose job hasn't started (money orders, after the webhook): started every minute. */
export async function startPaidOrders(deps: OrderDeps): Promise<number> {
  // A start that was claimed but never got its job (the process stopped in between) is given back.
  const stuck = await deps.sql<
    { id: string }[]
  >`select id from course_orders where status = 'started' and kit_job_id is null and paid_at < now() - interval '30 minutes' limit 20`;
  for (const o of stuck) await giveBack(deps, o.id, "failed");
  const due = await deps.sql<
    { id: string }[]
  >`select id from course_orders where status = 'paid' and kit_job_id is null order by paid_at limit 20`;
  let n = 0;
  for (const o of due) if (await startOrder(deps, o.id)) n++;
  return n;
}
