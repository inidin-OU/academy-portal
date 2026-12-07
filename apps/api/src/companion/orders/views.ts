/** A person's course orders as the companion shows them, with where each started order's job is. */
import type { CourseOrderView } from "@academy/contracts";
import type { PersonKeyring } from "../../crypto/person-keys.js";
import type { Sql, Tx } from "../../db/client.js";
import type { Person } from "../memory.js";
import { courseOrderWithdrawableUntil } from "../../modules/terminations/withdrawable.js";
import { wishesOf } from "../plan.js";
import { featuresOfOrders } from "../features.js";
import type { OrderRow } from "./common.js";

/** The person's last fifty orders, newest first, with their wish's topic and the features bought with them. */
export async function ordersOf(tx: Tx, keys: PersonKeyring, p: Person): Promise<CourseOrderView[]> {
  const rows = await tx<
    OrderRow[]
  >`select * from course_orders where user_id = ${p.userId} order by created_at desc limit 50`;
  const topics = new Map((await wishesOf(tx, keys, p)).map((w) => [w.id, w.wish.topic]));
  const features = await featuresOfOrders(
    tx,
    rows.map((o) => o.id),
  );
  return rows.map((o) => ({
    id: o.id,
    wishId: o.wishId,
    topic: (o.wishId && topics.get(o.wishId)) || null,
    size: o.size,
    pay: o.pay,
    points: o.points,
    amountCents: o.amountCents,
    status: o.status,
    kitJobId: o.kitJobId,
    step: null,
    courseId: o.courseId,
    createdAt: o.createdAt.toISOString(),
    withdrawableUntil: courseOrderWithdrawableUntil(o),
    features: features.get(o.id) ?? [],
  }));
}

/** Where each started order's job is (ADR 0251), read on the owner connection: the factory's jobs aren't the person's rows. */
export async function withOrderSteps(sql: Sql, orders: CourseOrderView[]): Promise<CourseOrderView[]> {
  const ids = orders.flatMap((o) => (o.kitJobId && o.status === "started" ? [o.kitJobId] : []));
  if (!ids.length) return orders;
  const rows = await sql<
    { id: string; stage: string | null }[]
  >`select id, stage from kit_jobs where id = any(${ids}::uuid[])`;
  const steps = new Map(rows.map((r) => [r.id, r.stage]));
  return orders.map((o) => {
    const stage = o.kitJobId ? steps.get(o.kitJobId) : null;
    return { ...o, step: stage === "design" || stage === "compose" ? stage : stage === "writing" ? "blocks" : null };
  });
}
