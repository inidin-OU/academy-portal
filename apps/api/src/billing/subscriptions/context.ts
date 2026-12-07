/**
 * What one reconciliation carries from step to step, and the two Stripe steps every part takes: reading the
 * subscription back and releasing a change planned for the next term. Shared by the reconciliation and the
 * plan change, so neither imports the other's file for them.
 */
import type { OrganisationSubscriptionStatus, PendingPlanChange, PricingPlanKey } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { offerStripe, providerId } from "../../payments/offers-stripe.js";
import type { StripeConfig } from "../../payments/stripe.js";
import { encoded, type OrgDeps, type OrgSubRow, type ReconcileOpts } from "./shared.js";

/**
 * One reconciliation of a locked row: its inputs, the Checkout Session, and the values the row is written with
 * at the end. Steps read and change these fields in place, in the order the reconciliation runs them.
 */
export interface ReconcileCtx {
  tx: Tx;
  p: OrgSubRow;
  deps: OrgDeps;
  cfg: StripeConfig;
  opts: ReconcileOpts;
  /** The organisation is being deleted: everything it bought ends. */
  erasing: boolean;
  session: Record<string, any>;
  subId: string | null;
  status: OrganisationSubscriptionStatus;
  subStatus: string | null;
  cancelAtPeriodEnd: boolean;
  periodEnd: Date | null;
  startedAt: Date | null;
  /** The plan, packs and prices the row is written with. */
  terms: {
    plan: PricingPlanKey;
    interval: "month" | "year";
    amount: number;
    packs: number;
    extraCents: number | null;
  };
  pending: PendingPlanChange | null;
  scheduleId: string | null;
}

/** A reconciliation with a Stripe subscription: its id and the subscription as last read. */
export interface SubCtx extends ReconcileCtx {
  subId: string;
  sub: Record<string, any>;
}

/** Reads the subscription back from Stripe. */
export const read = (ctx: { cfg: StripeConfig; subId: string }) =>
  offerStripe(ctx.cfg, "GET", `subscriptions/${encoded(ctx.subId)}`);

/**
 * A change planned for the next term gives way (a new choice, cancelling, erasing): the subscription stays as it
 * is. Changes ctx.sub (read again after a release), ctx.pending and ctx.scheduleId.
 */
export async function release(ctx: SubCtx): Promise<void> {
  const held = providerId(ctx.sub.schedule);
  if (held) {
    await offerStripe(ctx.cfg, "POST", `subscription_schedules/${encoded(held)}/release`, {});
    ctx.sub = await read(ctx);
  }
  ctx.pending = null;
  ctx.scheduleId = null;
}
