/** The buyer's actions on a course purchase: read its state again, cancel it or open the provider's billing page. */
import { accountIdOf } from "../../../auth/accounts.js";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound } from "../../../errors.js";
import { limit } from "../../../auth/ratelimit.js";
import { purchaseViews, reconcilePurchase, type PurchaseRow } from "../offers.js";
import { invoiceMolliePurchase, linkMollieInvoices } from "../offers-mollie.js";
import { confirmOfferCancellation, confirmOfferPurchase } from "../confirmation.js";
import { isConsumer } from "../../terminations/withdrawable.js";
import { Id, orgRef, type OfferRoutesContext } from "./shared.js";
import { failedWith, warnIgnored } from "../../../logging/ignored.js";

/** Registers refresh, cancel and billing on the account's course purchases, in this order. */
export function registerPurchaseActionRoutes(ctx: OfferRoutesContext) {
  const { app, deps, sql, mine } = ctx;
  // Mutation ownership is rechecked under the user lock, even for account-only sessions.
  for (const action of ["refresh", "cancel", "billing"] as const) {
    app.post(`/v1/me/course-offers/:id/${action}`, mine, async (req) => {
      const { id } = Id.parse(req.params);
      await limit(deps.redis, `offer-action:${req.user.sub}`, 60, 60);
      const accountId = await accountIdOf(sql, req.user);
      const [target] = accountId
        ? await sql<{ tenantId: string; userId: string }[]>`select p.tenant_id,p.user_id
        from course_offer_purchases p join users u on u.id = p.user_id where p.id = ${id} and u.account_id = ${accountId}
          and u.erased_at is null and u.suspended_at is null`
        : [];
      if (!target || (req.user.via && target.tenantId !== req.user.tid)) throw notFound("purchase");
      try {
        const out = await withTenant(sql, { tenantId: target.tenantId }, async (tx) => {
          const [owner] = await tx`select id from users where id = ${target.userId} and account_id = ${accountId!}
            and erased_at is null and suspended_at is null for share`;
          if (!owner) throw notFound("purchase");
          const [p] = await tx<
            PurchaseRow[]
          >`select * from course_offer_purchases where id = ${id} and user_id = ${target.userId} for update`;
          if (!p) throw notFound("purchase");
          const result = await reconcilePurchase(tx, p, deps, {
            cancel: action === "cancel",
            portal: action === "billing",
          });
          const org = await orgRef(tx);
          // Cancelled just now: its confirmation of receipt follows by email (§ 312k BGB; ADR 0277).
          let cancelled: { title: string; until: Date | null; org: string } | null = null;
          if (action === "cancel" && !p.cancelAtPeriodEnd) {
            const [after] = await tx<{ cancelAtPeriodEnd: boolean; accessUntil: Date | null; title: string }[]>`
              select p.cancel_at_period_end, p.access_until, o.snapshot->>'title' as title
              from course_offer_purchases p join course_offers o on o.id = p.offer_id where p.id = ${id}`;
            if (after?.cancelAtPeriodEnd) cancelled = { title: after.title, until: after.accessUntil, org: org.name };
          }
          return {
            ok: true,
            ...(action === "billing" ? { url: result.url } : {}),
            buyer: result.buyer,
            cancelled,
            purchases: await purchaseViews(tx, org, target.userId, await isConsumer(sql, accountId)),
          };
        });
        const { buyer, cancelled, ...answer } = out;
        if (cancelled && deps.mailer)
          void confirmOfferCancellation({ ...deps, mailer: deps.mailer }, target.tenantId, accountId!, cancelled).catch(
            (err) => req.log.warn({ err }, "cancellation confirmation mail failed"),
          );
        if (buyer !== undefined)
          await invoiceMolliePurchase(sql, target.tenantId, id, buyer).catch(
            failedWith(
              "commerce.mollie-invoice",
              "Academy's invoice for a Mollie payment couldn't be made: the next check of the purchase tries again",
              undefined,
              { fields: { purchase: id } },
            ),
          );
        // Back from paying, the page's refresh may be the first to see it active (ADR 0254).
        if (deps.mailer)
          void confirmOfferPurchase({ ...deps, mailer: deps.mailer }, target.tenantId, id).catch(
            warnIgnored(
              "commerce.purchase-mail",
              "a purchase's confirmation mail couldn't be sent: the next check of the purchase tries again",
            ),
          );
        return { ...answer, purchases: await linkMollieInvoices(deps, answer.purchases) };
      } catch (err) {
        if (err instanceof HttpError) throw err;
        throw new HttpError(502, "payment_provider", "payment status could not be updated");
      }
    });
  }
}
