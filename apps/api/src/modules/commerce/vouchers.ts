/** The organisation's voucher routes: listing, creating and revoking vouchers, and a learner's own ones. */
import type { FastifyInstance, RouteShorthandOptions } from "fastify";
import { randomInt } from "node:crypto";
import { z } from "zod";
import {
  CreateVoucherRequest,
  type Locale,
  type MyVoucher,
  type VoucherAppliesTo,
  type VoucherView,
} from "@academy/contracts";
import { isUniqueViolation, withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { accountIdOf, memberships } from "../../auth/accounts.js";
import { audit } from "../../compliance/audit.js";
import type { Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";
import { unsubscribeLink } from "../../mail/unsubscribe.js";
import type { Config } from "../../config.js";

const IdParams = z.object({ id: z.uuid() });

interface VoucherRow {
  id: string;
  code: string;
  userId: string | null;
  percentOff: number | null;
  amountOffCents: number | null;
  currency: string | null;
  appliesTo: VoucherAppliesTo;
  itemId: string | null;
  validUntil: Date | null;
  maxRedemptions: number | null;
  note: string;
  duration: "once" | "months";
  durationMonths: number | null;
  stripeCouponId: string | null;
  stripeKeyHint: string | null;
  createdAt: Date;
  revokedAt: Date | null;
}

/** Redemptions so far: paid bookings and course offers, and checkouts still open (Stripe gives them an hour). */
const redeemedSql = (tx: Tx) => tx`
  ((select count(*) from orders o where o.voucher_id = v.id and (o.status = 'paid' or (o.status = 'pending' and o.created_at > now() - interval '1 hour')))
   + (select count(*) from course_offer_purchases p where p.voucher_id = v.id and (p.status in ('active', 'cancelled', 'refunded') or (p.status = 'pending' and p.created_at > now() - interval '1 hour'))))::int
`;

/** Letters and digits that can't be mistaken for each other when read out or typed. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const makeCode = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

const bad = (code: string, message: string) => new HttpError(409, code, message);

/** An offer at checkout, as a voucher is checked against it. */
export interface VoucherItem {
  kind: "course" | "live" | "mentoring" | "offer";
  id: string;
  priceCents: number;
  currency: string;
  /** A course subscription: its payment may go to nothing, a single purchase keeps at least 50 cents. */
  recurring?: boolean;
}

/**
 * The voucher a buyer entered and what it takes off this offer, or a 409 saying why not:
 * unknown, revoked or expired, someone else's, used up, for another offer, in another currency.
 */
export async function voucherFor(
  tx: Tx,
  code: string,
  item: VoucherItem,
  buyerId: string,
): Promise<{ voucher: VoucherRow; discountCents: number }> {
  const [v] = await tx<(VoucherRow & { redeemed: number })[]>`
    select v.*, ${redeemedSql(tx)} as redeemed from vouchers v where v.code = ${code.trim().toUpperCase()}
  `;
  if (!v || v.revokedAt || (v.userId && v.userId !== buyerId))
    throw bad("voucher_invalid", "this voucher code isn't valid");
  if (v.validUntil && v.validUntil.getTime() < Date.now()) throw bad("voucher_expired", "this voucher has expired");
  if (v.maxRedemptions !== null && v.redeemed >= v.maxRedemptions)
    throw bad("voucher_used_up", "this voucher has been used up");
  if ((v.appliesTo !== "all" && v.appliesTo !== item.kind) || (v.itemId && v.itemId !== item.id))
    throw bad("voucher_not_for_this", "this voucher is for something else");
  if (v.amountOffCents !== null && v.currency !== item.currency)
    throw bad("voucher_currency", "this voucher is in another currency");
  const discountCents =
    v.percentOff !== null
      ? Math.floor((item.priceCents * v.percentOff) / 100)
      : Math.min(v.amountOffCents!, item.priceCents);
  // Stripe takes no payment under 50 cents: either all of it is off, or at least that much stays.
  if (!item.recurring && discountCents < item.priceCents && item.priceCents - discountCents < 50)
    throw bad("voucher_minimum", "this voucher leaves too little to pay online");
  return { voucher: v, discountCents };
}

/** Records the Stripe coupon made for a voucher, for the secret key it was made with. */
export const keepCoupon = (tx: Tx, voucherId: string, couponId: string, keyHint: string) =>
  tx`update vouchers set stripe_coupon_id = ${couponId}, stripe_key_hint = ${keyHint} where id = ${voucherId}`;

const toView = (
  v: VoucherRow & {
    redeemed: number;
    learnerName: string | null;
    learnerEmail: string | null;
    itemTitle: string | null;
  },
): VoucherView => ({
  id: v.id,
  code: v.code,
  learner: v.userId ? { id: v.userId, name: v.learnerName ?? "", email: v.learnerEmail ?? "" } : null,
  percentOff: v.percentOff,
  amountOffCents: v.amountOffCents,
  currency: v.currency,
  appliesTo: v.appliesTo,
  item: v.itemId ? { id: v.itemId, title: v.itemTitle ?? "" } : null,
  validUntil: v.validUntil?.toISOString() ?? null,
  maxRedemptions: v.maxRedemptions,
  duration: v.duration,
  durationMonths: v.durationMonths,
  redeemed: v.redeemed,
  note: v.note,
  createdAt: v.createdAt.toISOString(),
  revokedAt: v.revokedAt?.toISOString() ?? null,
  active:
    !v.revokedAt &&
    (!v.validUntil || v.validUntil.getTime() > Date.now()) &&
    (v.maxRedemptions === null || v.redeemed < v.maxRedemptions),
});

const views = (tx: Tx, where: ReturnType<Tx>) => tx<
  (VoucherRow & {
    redeemed: number;
    learnerName: string | null;
    learnerEmail: string | null;
    itemTitle: string | null;
  })[]
>`
  select v.*, ${redeemedSql(tx)} as redeemed, u.name as learner_name, u.email as learner_email,
    coalesce(c.title, s.title, mp.title, co.snapshot->>'title') as item_title
  from vouchers v
    left join users u on u.id = v.user_id
    left join courses c on v.applies_to = 'course' and c.id = v.item_id
    left join live_sessions s on v.applies_to = 'live' and s.id = v.item_id
    left join mentoring_packages mp on v.applies_to = 'mentoring' and mp.id = v.item_id
    left join course_offers co on v.applies_to = 'offer' and co.id = v.item_id
  where ${where}
  order by v.created_at desc
`;

/**
 * Vouchers (ADR 0023): an organisation's administrators give a learner (or anyone with the code)
 * a lower price on a next booking; learners see their personal ones in My learning and enter the
 * code at checkout.
 */
export async function voucherRoutes(
  app: FastifyInstance,
  { sql, mailer, config }: { sql: Sql; mailer: Mailer; config: Config },
) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageFinance")] };
  const ctx = { sql, mailer, config, admins };
  registerVoucherList(app, ctx);
  registerVoucherCreate(app, ctx);
  registerVoucherRevokeAndMine(app, ctx);
}

/** What the voucher routes share, built once per registration. */
type VoucherContext = { sql: Sql; mailer: Mailer; config: Config; admins: RouteShorthandOptions };

/** The organisation's vouchers, for its administrators. */
function registerVoucherList(app: FastifyInstance, { sql, admins }: VoucherContext) {
  app.get("/v1/admin/vouchers", admins, async (req): Promise<{ vouchers: VoucherView[] }> => {
    const userId = z.object({ userId: z.uuid().optional() }).parse(req.query).userId;
    const rows = await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
      views(tx, userId ? tx`v.user_id = ${userId}` : tx`true`),
    );
    return { vouchers: rows.map(toView) };
  });
}

/** A new voucher; a personal one goes out by email to a learner who agreed to it. */
function registerVoucherCreate(app: FastifyInstance, { sql, mailer, config, admins }: VoucherContext) {
  app.post("/v1/admin/vouchers", admins, async (req, reply) => {
    const body = parseBody(CreateVoucherRequest, req.body);
    const user = req.user;
    try {
      let learner:
        | {
            email: string;
            name: string;
            locale: Locale | null;
            consent: string | null;
            organisation: string;
            slug: string;
          }
        | undefined;
      const view = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
        if (body.userId) {
          [learner] = await tx<NonNullable<typeof learner>[]>`
            select u.email, u.name, u.locale, t.name as organisation, t.slug,
              -- The consent with its record (ADR 0293, 0297), not only the flag.
              (select c.id from person_consents c where c.user_id = u.id and c.kind = 'organisation_offers' and c.withdrawn_at is null) as consent
            from users u join tenants t on t.id = u.tenant_id where u.id = ${body.userId} and u.erased_at is null
          `;
          if (!learner) throw notFound("learner");
        }
        const [v] = await tx<{ id: string }[]>`
          insert into vouchers (tenant_id, code, user_id, percent_off, amount_off_cents, currency, applies_to, item_id, valid_until, max_redemptions, note, created_by, duration, duration_months)
          values (${user.tid}, ${body.code ?? makeCode()}, ${body.userId ?? null}, ${body.percentOff ?? null}, ${body.amountOffCents ?? null}, ${body.currency ?? null},
            ${body.appliesTo}, ${body.itemId ?? null}, ${body.validUntil ?? null},
            ${body.maxRedemptions ?? (body.userId ? 1 : null)}, ${body.note}, ${user.sub}, ${body.duration}, ${body.durationMonths ?? null})
          returning id
        `;
        await audit(tx, {
          tenantId: user.tid,
          actorId: user.sub,
          action: "voucher.created",
          target: `voucher:${v!.id}`,
          details: { learner: body.userId ?? null },
        });
        const [row] = await views(tx, tx`v.id = ${v!.id}`);
        return toView(row!);
      });
      // A personal voucher goes out by email only to a learner who agreed to it (ADR 0023); otherwise My learning shows it.
      // It is promotional: with the link that unsubscribes without signing in (ADR 0297).
      let emailed = false;
      if (learner?.consent) {
        const link = `${config.webUrl}/o/${encodeURIComponent(learner.slug)}`;
        const unsubscribe = unsubscribeLink(
          config.cell.apiUrl,
          config.keys.unsubscribe,
          body.userId!,
          "organisation_offers",
          learner.consent,
        );
        emailed = await mailer
          .send(
            renderMail("voucher", learner.locale, learner.email, {
              name: learner.name,
              organisation: learner.organisation,
              link,
              unsubscribe,
              topic: view.code,
              ...(view.validUntil ? { when: view.validUntil.slice(0, 10) } : {}),
            }),
          )
          .then(
            () => true,
            () => false,
          );
      }
      return reply.status(201).send({ voucher: { ...view, emailed } });
    } catch (err) {
      if (isUniqueViolation(err))
        throw new HttpError(409, "voucher_code_taken", "a voucher with this code exists already");
      throw err;
    }
  });
}

/** Revoking a voucher, and a learner's own vouchers. */
function registerVoucherRevokeAndMine(app: FastifyInstance, { sql, admins }: VoucherContext) {
  /** Revokes a voucher: it can't be redeemed any more; bookings made with it stay. */
  app.delete("/v1/admin/vouchers/:id", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const rows = await tx`update vouchers set revoked_at = coalesce(revoked_at, now()) where id = ${id}`;
      if (!rows.count) throw notFound("voucher");
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "voucher.revoked", target: `voucher:${id}` });
      const [row] = await views(tx, tx`v.id = ${id}`);
      return { voucher: toView(row!) };
    });
  });

  /** A learner's personal vouchers that can be redeemed now, from every organisation they learn at. */
  app.get(
    "/v1/me/vouchers",
    { preHandler: [app.authenticateAccount] },
    async (req): Promise<{ vouchers: MyVoucher[] }> => {
      const accountId = await accountIdOf(sql, req.user);
      const out: MyVoucher[] = [];
      for (const m of accountId ? await memberships(sql, accountId) : []) {
        const rows = await withTenant(sql, { tenantId: m.tenantId }, (tx) => views(tx, tx`v.user_id = ${m.id}`));
        for (const v of rows.map(toView).filter((x) => x.active)) {
          out.push({
            code: v.code,
            organisation: { slug: m.tenantSlug, name: m.tenantName },
            percentOff: v.percentOff,
            amountOffCents: v.amountOffCents,
            currency: v.currency,
            appliesTo: v.appliesTo,
            itemTitle: v.item?.title ?? null,
            validUntil: v.validUntil,
          });
        }
      }
      return { vouchers: out };
    },
  );
}
