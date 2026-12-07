/**
 * What the Adyen routes and the checkout share, built once per app: the services and small helpers,
 * then booking what an item of Adyen's standard webhook reports.
 */
import type { FastifyInstance } from "fastify";
import type postgres from "postgres";
import { z } from "zod";
import { withTenant } from "../../../db/client.js";
import { requirePermission } from "../../../auth/plugin.js";
import { audit } from "../../../compliance/audit.js";
import { lockLive } from "../../live/logistics-common.js";
import { offeredProviders, routeOf } from "../../../payments/marketplace.js";
import { recordDispute, recordDisputeWon, recordRefund, recordSale } from "../../../payments/marketplace-balances.js";
import { invoiceSale, type Buyer } from "../../../payments/marketplace-invoices.js";
import { openSeller } from "../../../payments/marketplace-sellers.js";
import { loadOwnAdyen } from "../../../payments/own-adyen.js";
import type { Confirm } from "../confirmation.js";
import { ORDER_COLUMNS, type AdyenDeps, type Order, type Own } from "./common.js";

/** Which orders a webhook item may book: an organisation's own, or the marketplace's. */
type Whose = postgres.PendingQuery<postgres.Row[]>;

/** The services and the helpers that close over them. */
function adyenServices(app: FastifyInstance, deps: AdyenDeps) {
  const { sql, config } = deps;
  const admins = { preHandler: [app.authenticate, requirePermission("manageFinance")] };
  const backUrl = () => `${config.webUrl}/admin/sales?adyen=back#payments`;

  // ── Helpers for the organisation's account holder at Adyen (Admin → Sales) ──
  // Only where the platform can run it for the organisation's sale model (what can't be done isn't offered).
  const allowed = async (tenantId: string) =>
    (await routeOf(sql, tenantId)).allowed.marketplace &&
    (await offeredProviders(sql, config, tenantId)).includes("adyen");
  const sellerOf = (tenantId: string) => withTenant(sql, { tenantId }, (tx) => openSeller(tx, tenantId, deps.keyring));

  // ── Helpers for the organisation's own Adyen account (ADR 0273, 0259) ──
  const ownOf = (tenantId: string) =>
    withTenant(sql, { tenantId }, (tx) => loadOwnAdyen(tx, tenantId, deps.keyring, config));
  const allowedOwn = async (tenantId: string) => (await routeOf(sql, tenantId)).allowed.own;
  const ownWebhookUrl = (tenantId: string) => `${config.cell.apiUrl}/v1/payments/adyen/own/${tenantId}/webhook`;

  return { deps, sql, config, admins, backUrl, allowed, sellerOf, ownOf, allowedOwn, ownWebhookUrl };
}

type AdyenServices = ReturnType<typeof adyenServices>;

/** Payments and refunds an item of the standard webhook reports, booked. */
function adyenBookings(app: FastifyInstance, s: AdyenServices) {
  const { deps, sql } = s;

  const buyerOf = (item: Record<string, any>, email: string | null): Buyer => ({
    name: item.additionalData?.cardHolderName ?? null,
    email,
    address: null,
    country: item.additionalData?.shopperCountry ?? item.additionalData?.cardIssuingCountry ?? null,
    vatId: null,
  });

  /** A payment authorised: the order is paid, its invoice issued, its sale booked. */
  async function paid(o: Order, item: Record<string, any>): Promise<string> {
    let confirm: Confirm | null = null;
    await withTenant(sql, { tenantId: o.tenantId }, async (tx) => {
      if (o.liveSessionId) await lockLive(tx, o.tenantId);
      const rows =
        await tx`update orders set status = 'paid', paid_at = coalesce(${item.eventDate ? new Date(item.eventDate) : null}, now()),
        adyen_psp_reference = ${String(item.pspReference)} where id = ${o.id} and status in ('pending', 'expired', 'failed')`;
      if (rows.count > 0) confirm = await deps.fulfil(tx, o);
    });
    await invoiceSale(sql, o.id, buyerOf(item, o.email)).catch((err: unknown) =>
      app.log.error({ err, order: o.id }, "marketplace invoice not issued"),
    );
    await recordSale(sql, o.id).catch((err: unknown) =>
      app.log.error({ err, order: o.id }, "marketplace sale not recorded"),
    );
    if (confirm) void deps.confirmPaid(confirm);
    return "paid";
  }

  /** A refund Adyen accepted: booked by the total of the order's refunds; a full one takes the course away again. */
  async function refunded(o: Order, item: Record<string, any>): Promise<string> {
    await sql`insert into marketplace_adyen_refunds (psp_reference, order_id, amount_cents) values (${String(item.pspReference)}, ${o.id}, ${Number(item.amount?.value ?? 0)})
      on conflict do nothing`;
    const [t] = await sql<
      { total: number }[]
    >`select coalesce(sum(amount_cents), 0)::int as total from marketplace_adyen_refunds where order_id = ${o.id} and not failed`;
    await recordRefund(sql, o.id, t!.total);
    if (t!.total < o.amountCents) return "partial refund";
    await withTenant(sql, { tenantId: o.tenantId }, async (tx) => {
      if (o.liveSessionId) await lockLive(tx, o.tenantId);
      const rows =
        await tx`update orders set status = 'refunded', refunded_at = now() where id = ${o.id} and status = 'paid'`;
      if (rows.count === 0) return;
      await deps.revoke(tx, o);
      await audit(tx, { tenantId: o.tenantId, actorId: null, action: "order.refunded", target: `order:${o.id}` });
    });
    return "refunded";
  }

  return { paid, refunded };
}

type AdyenBookings = ReturnType<typeof adyenBookings>;

/** One item of a standard webhook, as the authorisation and the modification of a payment are told apart. */
type Item = { item: Parameters<AdyenBookings["paid"]>[1]; success: boolean; whose: Whose; own: Own | undefined };

/** The items of Adyen's standard webhook: from the platform's account, and from an organisation's own account. */
function adyenWebhookItems(app: FastifyInstance, s: AdyenServices, b: AdyenBookings) {
  const { sql } = s;
  const { paid, refunded } = b;

  /** An authorisation: the order it names is paid, if it is ours and (on its own account) of the order's amount. */
  async function authorisation({ item, success, whose, own }: Item): Promise<string> {
    const reference = String(item.merchantReference ?? "");
    if (!z.uuid().safeParse(reference).success) return "not ours";
    const [o] = await sql<
      (Order & { currency: string })[]
    >`select ${ORDER_COLUMNS(sql)}, currency from orders where id = ${reference} and payment_provider = 'adyen' and ${whose}`;
    if (!o) return "unknown order";
    if (o.linkId && item.additionalData?.paymentLinkId && item.additionalData.paymentLinkId !== o.linkId)
      return "unknown order";
    if (
      own &&
      success &&
      (Number(item.amount?.value) !== o.amountCents ||
        String(item.amount?.currency ?? "").toUpperCase() !== o.currency.toUpperCase())
    )
      return "amount differs";
    // A refused attempt leaves the link open for another try.
    return success ? paid(o, item) : "refused";
  }

  /** Anything else about a payment, found by its original reference: refunds and chargebacks. */
  async function modification({ item, success, whose, own }: Item, event: string): Promise<string> {
    const original = String(item.originalReference ?? "");
    const [o] = original
      ? await sql<
          Order[]
        >`select ${ORDER_COLUMNS(sql)} from orders where adyen_psp_reference = ${original} and payment_provider = 'adyen' and ${whose}`
      : [];
    if (!o) return event === "REPORT_AVAILABLE" ? "ignored" : "unknown payment";
    // On its own account there is no balance to book a chargeback in (as with Mollie and Viva).
    if (own && ["CHARGEBACK", "SECOND_CHARGEBACK", "CHARGEBACK_REVERSED"].includes(event))
      return "chargeback: no balance";
    switch (event) {
      case "REFUND":
        return success ? refunded(o, item) : "refund refused";
      case "REFUND_FAILED":
        // The refund booked before didn't reach the buyer: Academy keeps it booked and says so in the log.
        await sql`update marketplace_adyen_refunds set failed = true where psp_reference = ${String(item.pspReference)}`;
        app.log.warn(
          { order: o.id, refund: item.pspReference },
          "adyen refund failed after it was accepted: correct the booking by hand",
        );
        return "refund failed";
      case "CHARGEBACK":
        return `chargeback: ${await recordDispute(sql, o.id, { id: `adyen:${original}`, amountCents: Number(item.amount?.value ?? 0), feeCents: 0 }, false)}`;
      case "SECOND_CHARGEBACK":
        return `second chargeback: ${await recordDispute(sql, o.id, { id: `adyen:${original}:2`, amountCents: Number(item.amount?.value ?? 0), feeCents: 0 }, false)}`;
      case "CHARGEBACK_REVERSED":
        return (await recordDisputeWon(sql, `adyen:${original}`, false))
          ? "chargeback reversed"
          : "chargeback not booked";
      default:
        return "ignored";
    }
  }

  /**
   * One item of a standard webhook, its signature checked before. With `own` (ADR 0273) only that organisation's
   * orders on its own account, of its merchant account and with the order's amount; without, only marketplace orders.
   */
  async function handleItem(item: Record<string, any>, own?: Own): Promise<string> {
    const event = String(item.eventCode ?? "");
    const success = String(item.success) === "true";
    if (own && String(item.merchantAccountCode ?? "") !== own.merchantAccount) return "another merchant account";
    const whose = own
      ? sql`stripe_account = 'organisation' and tenant_id = ${own.tenantId}`
      : sql`stripe_account <> 'organisation'`;
    if (event === "AUTHORISATION") return authorisation({ item, success, whose, own });
    return modification({ item, success, whose, own }, event);
  }

  return { handleItem };
}

/** The services and the webhook item handling, in one object for the Adyen routes and checkout. */
export function openAdyen(app: FastifyInstance, deps: AdyenDeps) {
  const services = adyenServices(app, deps);
  return { ...services, ...adyenWebhookItems(app, services, adyenBookings(app, services)) };
}

/** What every Adyen part is given: built once per app by `openAdyen`. */
export type AdyenContext = ReturnType<typeof openAdyen>;
