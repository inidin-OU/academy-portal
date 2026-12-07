/**
 * The Stripe side the plans are sold on: the platform account's id and the plan products, each made once per
 * account, checked before use, and the net line items of a plan.
 */
import type { PricingPlanKey } from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { offerStripe, providerId } from "../../payments/offers-stripe.js";
import { platformCoupon, type PlatformVoucherRow } from "../../payments/platform-vouchers.js";
import { fetchAccount, StripeError, type StripeConfig } from "../../payments/stripe.js";
import { encoded, isAddonItem, PlanRefusal, type PlanPrice } from "./shared.js";

let accountCache: { key: string; id: string | null } | null = null;
/** The id of the Stripe account a secret key belongs to, read once per key; null when Stripe can't say. */
export async function stripeAccountId(cfg: StripeConfig): Promise<string | null> {
  if (accountCache?.key === cfg.secretKey) return accountCache.id;
  const id = (await fetchAccount(cfg.apiUrl, cfg.secretKey).catch(() => ({ id: null }))).id;
  accountCache = { key: cfg.secretKey, id };
  return id;
}

/**
 * The Stripe products the plans are sold as, with fixed ids so each Stripe account (sandbox or live)
 * gets them once, made on first use. Products Checkout makes from `product_data` are inactive, and
 * Stripe refuses an inactive product when a subscription item changes (a plan change);
 * these stay active, and invoices name the plan as people see it (`pro` is shown as Team).
 */
export const PLAN_PRODUCTS: Record<Exclude<PricingPlanKey, "free">, { id: string; name: string }> = {
  pro: { id: "academy_org_plan_team", name: "Academy Team" },
  business: { id: "academy_org_plan_business", name: "Academy Business" },
  enterprise: { id: "academy_org_plan_enterprise", name: "Academy Enterprise" },
};
const PACK_PRODUCT = { id: "academy_org_learner_pack", name: "Academy +100 learners" };
const productChecks = new Map<string, Promise<void>>();

/** Makes sure the product exists and is active under its name in the key's account; returns its id. */
export async function ensureProduct(cfg: StripeConfig, product: { id: string; name: string }): Promise<string> {
  const key = `${cfg.secretKey}:${product.id}`;
  let ready = productChecks.get(key);
  if (!ready) {
    ready = (async () => {
      const found = await offerStripe(cfg, "GET", `products/${encoded(product.id)}`).catch((err: unknown) => {
        if (err instanceof StripeError && err.status === 404) return null;
        throw err;
      });
      if (!found)
        await offerStripe(
          cfg,
          "POST",
          "products",
          { id: product.id, name: product.name, metadata: { academy_product: product.id } },
          `academy-product-${product.id}`,
        );
      else if (found.active !== true || found.name !== product.name)
        await offerStripe(cfg, "POST", `products/${encoded(product.id)}`, { active: true, name: product.name });
    })();
    // Concurrent callers share the check. A later checkout must see a rename or deactivation at Stripe.
    productChecks.set(key, ready);
    void ready.then(
      () => productChecks.delete(key),
      () => productChecks.delete(key),
    );
  }
  await ready;
  return product.id;
}

/** The plan's product and the learner pack's product, both made ready; the free plan has none. */
export async function planProducts(cfg: StripeConfig, plan: PricingPlanKey): Promise<{ plan: string; pack: string }> {
  if (plan === "free") throw new PlanRefusal("plan_unavailable", "this plan can't be bought for this interval");
  const [planId, packId] = await Promise.all([
    ensureProduct(cfg, PLAN_PRODUCTS[plan]),
    ensureProduct(cfg, PACK_PRODUCT),
  ]);
  return { plan: planId, pack: packId };
}

/** A repeating voucher continues to cover the plan after a plan change. Add-ons have separate products. */
export async function planCoupon(
  sql: Sql,
  cfg: StripeConfig,
  voucher: PlatformVoucherRow,
  items: Record<string, any>[] = [],
): Promise<string> {
  const eligible = [...Object.values(PLAN_PRODUCTS), PACK_PRODUCT];
  const products = await Promise.all(eligible.map((p) => ensureProduct(cfg, p)));
  // Checkout assigned its own product ids to plans and packs sold before fixed products (ADR 0222).
  const legacy = items
    .filter((i) => !isAddonItem(i) && !i.metadata?.academy_addon_item)
    .map((i) => providerId(i.price?.product))
    .filter((id): id is string => !!id?.startsWith("prod_"));
  products.push(...new Set(legacy.sort()));
  return platformCoupon(sql, cfg, voucher, products);
}

/** How a plan's line items are billed: the interval, the packs, Stripe Tax, and the products they name. */
export interface LineItemsOpts {
  interval: "month" | "year";
  packs: number;
  automaticTax: boolean;
  products: { plan: string; pack: string };
}

/** Net line items: the plan, and packs of 100 learners if any (for a yearly plan, twelve months of them). */
export function lineItems(p: PlanPrice, amount: number, { interval, packs, automaticTax, products }: LineItemsOpts) {
  const tax = automaticTax ? { tax_behavior: "exclusive" } : {};
  const extra = p.extraLearnersCents ? p.extraLearnersCents * (interval === "year" ? 12 : 1) : null;
  return {
    extra,
    items: [
      {
        quantity: 1,
        price_data: {
          currency: p.currency,
          unit_amount: amount,
          recurring: { interval },
          product: products.plan,
          ...tax,
        },
      },
      ...(packs > 0 && extra
        ? [
            {
              quantity: packs,
              price_data: {
                currency: p.currency,
                unit_amount: extra,
                recurring: { interval },
                product: products.pack,
                ...tax,
              },
            },
          ]
        : []),
    ],
  };
}

/** A plan's line items and the price of one pack per term, as `lineItems` builds them. */
export type PlanLines = ReturnType<typeof lineItems>;
