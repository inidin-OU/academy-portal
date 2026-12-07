/**
 * What the Viva routes and the checkout share, built once per app: the services and small helpers,
 * then reading payments and refunds back from Viva, then the webhooks that are a reason to.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withTenant } from "../../../db/client.js";
import { requirePermission } from "../../../auth/plugin.js";
import { audit } from "../../../compliance/audit.js";
import { lockLive } from "../../live/logistics-common.js";
import { offeredProviders, routeOf } from "../../../payments/marketplace.js";
import { recordRefund, recordSale } from "../../../payments/marketplace-balances.js";
import { invoiceSale } from "../../../payments/marketplace-invoices.js";
import { openSeller } from "../../../payments/marketplace-sellers.js";
import { refreshStatus, sweepDisputes, tenantOfAccount } from "../../../payments/marketplace-viva.js";
import { loadOwnViva } from "../../../payments/own-viva.js";
import { getMerchantTransaction, getTransaction, VivaError, type VivaTransaction } from "../../../payments/viva.js";
import type { Confirm } from "../confirmation.js";
import { Event, ORDER_COLUMNS, type Order, type Own, type VivaDeps } from "./common.js";

/** The services and the helpers that close over them. */
function vivaServices(app: FastifyInstance, deps: VivaDeps) {
  const { sql, config } = deps;
  const admins = { preHandler: [app.authenticate, requirePermission("manageFinance")] };
  const backUrl = () => `${config.webUrl}/admin/sales?viva=back#payments`;
  /** Whether the platform has the Viva account a sale model needs (its ISV or its marketplace account). */
  const platformHas = (kind: "isv" | "marketplace") => !!(kind === "isv" ? config.viva?.isv : config.viva?.marketplace);

  /** A marketplace order by its order code, or with `own` one on that organisation's own account. */
  const byCode = async (code: string | null, own?: Own) => {
    if (!code) return null;
    const [o] = own
      ? await sql<
          Order[]
        >`select ${ORDER_COLUMNS(sql)} from orders where viva_order_code = ${code} and payment_provider = 'viva'
          and stripe_account = 'organisation' and tenant_id = ${own.tenantId}`
      : await sql<
          Order[]
        >`select ${ORDER_COLUMNS(sql)} from orders where viva_order_code = ${code} and payment_provider = 'viva' and stripe_account <> 'organisation'`;
    return o ?? null;
  };

  const sweep = () => (config.viva ? sweepDisputes(sql, config.viva, app.log) : Promise.resolve());

  // ── Helpers for the organisation's account at Viva for the marketplace (Admin → Sales) ──
  // Only where the platform can run it for the organisation's sale model (what can't be done isn't offered).
  const allowed = async (tenantId: string) =>
    (await routeOf(sql, tenantId)).allowed.marketplace &&
    (await offeredProviders(sql, config, tenantId)).includes("viva");
  const sellerOf = (tenantId: string) => withTenant(sql, { tenantId }, (tx) => openSeller(tx, tenantId, deps.keyring));

  // ── Helpers for the organisation's own Viva account (ADR 0271, 0259) ──
  const ownOf = (tenantId: string) =>
    withTenant(sql, { tenantId }, (tx) => loadOwnViva(tx, tenantId, deps.keyring, config));
  const allowedOwn = async (tenantId: string) => (await routeOf(sql, tenantId)).allowed.own;
  const ownWebhookUrl = (tenantId: string) => `${config.cell.apiUrl}/v1/payments/viva/own/${tenantId}/webhook`;

  return {
    deps,
    sql,
    config,
    admins,
    backUrl,
    platformHas,
    byCode,
    sweep,
    allowed,
    sellerOf,
    ownOf,
    allowedOwn,
    ownWebhookUrl,
  };
}

type VivaServices = ReturnType<typeof vivaServices>;

/** Payments and refunds read back from Viva and booked: only what Viva answers is booked. */
function vivaReadBack(app: FastifyInstance, s: VivaServices) {
  const { deps, sql, config, byCode } = s;

  /** A payment Viva reports finished, read back from Viva: the order is paid, its invoice issued, its sale booked. */
  async function paid(o: Order, t: VivaTransaction): Promise<string> {
    let confirm: Confirm | null = null;
    await withTenant(sql, { tenantId: o.tenantId }, async (tx) => {
      if (o.liveSessionId) await lockLive(tx, o.tenantId);
      const rows =
        await tx`update orders set status = 'paid', paid_at = now(), viva_transaction_id = ${t.id}, viva_state = ${t.statusId}
        where id = ${o.id} and status in ('pending', 'expired', 'failed')`;
      if (rows.count > 0) confirm = await deps.fulfil(tx, o);
    });
    await invoiceSale(sql, o.id, {
      name: t.fullName,
      email: t.email ?? o.email,
      address: null,
      country: t.cardCountry,
      vatId: null,
    }).catch((err: unknown) => app.log.error({ err, order: o.id }, "marketplace invoice not issued"));
    await recordSale(sql, o.id).catch((err: unknown) =>
      app.log.error({ err, order: o.id }, "marketplace sale not recorded"),
    );
    if (confirm) void deps.confirmPaid(confirm);
    return "paid";
  }

  /** A transaction of a payment order, read back: books it if it is the order's payment and finished. */
  async function payment(transactionId: string, merchantId: string | null, own?: Own): Promise<string> {
    let t: VivaTransaction;
    try {
      t = own
        ? await getMerchantTransaction(own.merchant, transactionId)
        : await getTransaction(config.viva!, transactionId, merchantId);
    } catch (err) {
      // A webhook naming a transaction Viva doesn't know isn't Viva's.
      if (err instanceof VivaError && err.status === 404) return "unknown transaction";
      throw err;
    }
    const o = await byCode(t.orderCode, own);
    if (!o || (o.merchantId ?? null) !== merchantId) return "unknown order";
    if (o.transactionId && o.transactionId !== t.id) return "another payment";
    if (t.statusId !== "F") return `state ${t.statusId}`;
    if (t.amountCents !== o.amountCents) return "amount differs";
    return paid(o, t);
  }

  /** A refund (a reversal of the order's payment), read back: booked by the total of the order's refunds; a full one takes the course away again. */
  async function reversal(
    transactionId: string,
    parentId: string,
    merchantId: string | null,
    own?: Own,
  ): Promise<string> {
    const [o] = await sql<
      Order[]
    >`select ${ORDER_COLUMNS(sql)} from orders where viva_transaction_id = ${parentId} and payment_provider = 'viva'
      and ${own ? sql`stripe_account = 'organisation' and tenant_id = ${own.tenantId}` : sql`stripe_account <> 'organisation'`}`;
    if (!o || (o.merchantId ?? null) !== merchantId) return "unknown payment";
    let t: VivaTransaction;
    try {
      t = own
        ? await getMerchantTransaction(own.merchant, transactionId)
        : await getTransaction(config.viva!, transactionId, merchantId);
    } catch (err) {
      if (own && err instanceof VivaError && err.status === 404) return "unknown transaction";
      throw err;
    }
    if (t.orderCode && t.orderCode !== o.orderCode) return "unknown payment";
    if (t.statusId !== "F" || t.amountCents <= 0) return `state ${t.statusId}`;
    await sql`insert into marketplace_viva_refunds (transaction_id, order_id, amount_cents) values (${t.id}, ${o.id}, ${Math.min(t.amountCents, o.amountCents)}) on conflict do nothing`;
    const [sum] = await sql<
      { total: number }[]
    >`select coalesce(sum(amount_cents), 0)::int as total from marketplace_viva_refunds where order_id = ${o.id}`;
    await recordRefund(sql, o.id, sum!.total);
    if (sum!.total < o.amountCents) return "partial refund";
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

  return { payment, reversal };
}

type VivaReadBack = ReturnType<typeof vivaReadBack>;

/** What a webhook names, read back: from the platform's accounts, and from an organisation's own account. */
function vivaWebhookHandlers(s: VivaServices, r: VivaReadBack) {
  const { sql, config } = s;
  const { payment, reversal } = r;

  /** One webhook, from the marketplace account or the ISV account: a reason to read back what it names. */
  async function handle(event: z.infer<typeof Event>, from: "marketplace" | "isv"): Promise<string> {
    const d = event.EventData;
    const merchantId = from === "isv" ? (d.MerchantId ? String(d.MerchantId) : null) : null;
    if (from === "isv" && !merchantId && [1796, 1797].includes(event.EventTypeId)) return "no merchant";
    switch (event.EventTypeId) {
      case 1796:
        return z.uuid().safeParse(d.TransactionId).success
          ? payment(String(d.TransactionId), merchantId)
          : "no transaction";
      case 1797:
        return z.uuid().safeParse(d.TransactionId).success && z.uuid().safeParse(d.ParentId).success
          ? reversal(String(d.TransactionId), String(d.ParentId), merchantId)
          : "no transaction";
      case 8193:
      case 8194: {
        const tenantId = await tenantOfAccount(sql, String(d.ConnectedAccountId ?? ""));
        if (!tenantId) return "unknown account";
        return (await refreshStatus(sql, config.viva!, config.cell.apiUrl, tenantId))
          ? "account refreshed"
          : "no account";
      }
      default:
        return "ignored";
    }
  }

  /** One webhook from the organisation's own account: a reason to read back, with its credentials, what it names. */
  async function handleOwn(event: z.infer<typeof Event>, own: Own): Promise<string> {
    const d = event.EventData;
    if (d.MerchantId && String(d.MerchantId).toLowerCase() !== own.merchant.merchantId.toLowerCase())
      return "another merchant";
    const merchantId = own.merchant.merchantId;
    switch (event.EventTypeId) {
      case 1796:
        return z.uuid().safeParse(d.TransactionId).success
          ? payment(String(d.TransactionId), merchantId, own)
          : "no transaction";
      case 1797:
        return z.uuid().safeParse(d.TransactionId).success && z.uuid().safeParse(d.ParentId).success
          ? reversal(String(d.TransactionId), String(d.ParentId), merchantId, own)
          : "no transaction";
      default:
        return "ignored";
    }
  }

  return { handle, handleOwn };
}

/** The services, the read-back and the webhook handlers, in one object for the Viva routes and checkout. */
export function openViva(app: FastifyInstance, deps: VivaDeps) {
  const services = vivaServices(app, deps);
  const readBack = vivaReadBack(app, services);
  return { ...services, ...readBack, ...vivaWebhookHandlers(services, readBack) };
}

export type VivaContext = ReturnType<typeof openViva>;
