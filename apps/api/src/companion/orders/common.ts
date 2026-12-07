/** The course order row as the parts of the orders module read it from course_orders. */
import type { OrderSize, OrderStatus } from "@academy/contracts";

/** One row of course_orders, as `select *` returns it. */
export interface OrderRow {
  id: string;
  accountId: string | null;
  tenantId: string;
  userId: string;
  wishId: string | null;
  size: OrderSize;
  pay: "points" | "money" | "organisation";
  points: number | null;
  amountCents: number | null;
  currency: string | null;
  status: OrderStatus;
  checkoutId: string | null;
  paymentIntent: string | null;
  kitJobId: string | null;
  courseId: string | null;
  createdAt: Date;
  paidAt: Date | null;
  waiverAt: Date | null;
  waiverTwoStep: boolean;
}
