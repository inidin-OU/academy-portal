/** Applies the organisation’s publishing and sales policy to its external offers. */
import {
  REQUIRED_FOR_PUBLISHING,
  REQUIRED_FOR_SALES,
  missingLegalTexts,
  type OrganisationAudience,
  type OrganisationAudienceView,
  type OrganisationLegalDocument,
  type OrganisationOutsideBusiness,
} from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { legalOf } from "./legal-profile.js";

/*
 * Who an organisation serves (ADR 0485): only its own people (internal), or outsiders too
 * (external). An internal organisation publishes no page, takes no free learners, sets no prices
 * and sells nothing; it needs none of the texts that go with that. An external one needs them
 * before it does: imprint and privacy notice to go online, terms of sale and withdrawal notice too
 * while anything with a price is offered there. Everything here runs in the organisation's own
 * scope (withTenant), so the tenant is the transaction's.
 */

/** Subscriptions that still charge or may charge again (Stripe and Mollie states). */
const RUNNING = ["active", "trialing", "past_due", "unpaid", "pending", "paused", "suspended"];

/** The organisation's audience. */
export async function audienceOf(tx: Tx): Promise<OrganisationAudience> {
  const [t] = await tx<{ audience: OrganisationAudience }[]>`
    select audience from tenants where id = current_setting('app.tenant_id')::uuid`;
  return t?.audience ?? "internal";
}

export const internalOnly = () =>
  new HttpError(
    409,
    "internal_only",
    "your organisation uses the Academy for its own people only: switch to use with outside participants under Organisation → Use first",
  );

/** Refuses what only an organisation with outside participants does. */
export async function requireExternalAudience(tx: Tx): Promise<void> {
  if ((await audienceOf(tx)) !== "external") throw internalOnly();
}

/** The legal texts the organisation still lacks for this step, as stored under Legal texts. */
export async function missingFor(tx: Tx, step: "publish" | "sell"): Promise<OrganisationLegalDocument[]> {
  const [row] = await tx<{ legal: Record<string, unknown> | null }[]>`select legal from organisation_profiles`;
  return missingLegalTexts(legalOf(row?.legal ?? null), step === "sell" ? REQUIRED_FOR_SALES : REQUIRED_FOR_PUBLISHING);
}

/** Refuses the step while a text it needs is missing (ADR 0485: a block, no longer only a warning). */
export async function requireLegalTexts(tx: Tx, step: "publish" | "sell"): Promise<void> {
  const missing = await missingFor(tx, step);
  if (missing.length)
    throw new HttpError(
      409,
      "legal_texts_required",
      `add your ${missing.join(", ")} under Organisation → Legal texts first`,
      { missing },
    );
}

/** Whether the page is online now (published, whatever the platform hides). */
async function isPublished(tx: Tx): Promise<boolean> {
  const [p] = await tx<{ published: boolean }[]>`select published from organisation_profiles`;
  return p?.published ?? false;
}

async function pricedOffers(tx: Tx): Promise<number> {
  const [r] = await tx<{ n: number }[]>`
    select (select count(*) from courses where status <> 'archived' and price_cents is not null)
      + (select count(*) from live_sessions where price_cents is not null and status in ('scheduled', 'live'))
      + (select count(*) from mentoring_packages where price_cents is not null and active)
      + (select count(*) from course_offers where status = 'published') as n`;
  return Number(r?.n ?? 0);
}

/**
 * Before a price goes on something (a course, live session, mentoring package or course offer):
 * only an external organisation sets one, and while its page is online it needs the texts of a
 * seller. An unpublished page sells to nobody outside; publishing it later asks for them then.
 */
export async function refuseUnlessMaySell(tx: Tx): Promise<void> {
  await requireExternalAudience(tx);
  if (await isPublished(tx)) await requireLegalTexts(tx, "sell");
}

/** Before the page goes online: external only, with imprint and privacy notice, and a seller's texts while it sells. */
export async function refuseUnlessMayPublish(tx: Tx): Promise<void> {
  await requireExternalAudience(tx);
  await requireLegalTexts(tx, (await pricedOffers(tx)) > 0 ? "sell" : "publish");
}

/**
 * Before something new goes out to outsiders: a price (sell) or a public listing. Nothing new (no
 * price, not public) passes for every organisation; what was set before stays (ADR 0485).
 */
export async function outsideOffer(tx: Tx, change: { price: number | null; public?: boolean }): Promise<void> {
  if (change.price !== null) await refuseUnlessMaySell(tx);
  else if (change.public) await requireExternalAudience(tx);
}

/**
 * The texts an external organisation's page lacks while it is online (ADR 0485): pages and prices
 * that were online before the texts became a condition stay, with this as a to-do.
 */
export async function missingOnline(tx: Tx): Promise<OrganisationLegalDocument[]> {
  if ((await audienceOf(tx)) !== "external" || !(await isPublished(tx))) return [];
  return missingFor(tx, (await pricedOffers(tx)) > 0 ? "sell" : "publish");
}

/** What the organisation does with outsiders now (the card shows it before a change to internal). */
export async function outsideBusiness(tx: Tx): Promise<OrganisationOutsideBusiness> {
  const [r] = await tx<{ learners: number; subscriptions: number }[]>`
    select (select count(*)::int from users where external and erased_at is null) as learners,
      (select count(*)::int from course_offer_purchases where subscription_id is not null and subscription_status = any(${RUNNING})) as subscriptions`;
  return {
    published: await isPublished(tx),
    externalLearners: r?.learners ?? 0,
    pricedOffers: await pricedOffers(tx),
    activeSubscriptions: r?.subscriptions ?? 0,
  };
}

export async function audienceView(tx: Tx): Promise<OrganisationAudienceView> {
  const [t] = await tx<{ audience: OrganisationAudience; at: Date | null; byName: string | null }[]>`
    select t.audience, t.audience_set_at as at, case when u.erased_at is null then u.name end as by_name
    from tenants t left join users u on u.id = t.audience_set_by where t.id = current_setting('app.tenant_id')::uuid`;
  return {
    audience: t?.audience ?? "internal",
    confirmation: t?.at ? { at: t.at.toISOString(), byName: t.byName ?? null } : null,
    outside: await outsideBusiness(tx),
  };
}

/**
 * Sets (or confirms) who the organisation serves. To internal: its outside business stops for new
 * people (the page goes offline, prices come off courses, live sessions and mentoring packages,
 * course offers are archived, no trainers on the page); what was bought or booked goes on. Running
 * subscriptions must end first. Internal needs the statement that the organisation informs its own
 * people itself (ADR 0485).
 */
export async function setAudience(
  tx: Tx,
  actorId: string,
  next: OrganisationAudience,
  staffInformed: boolean,
): Promise<void> {
  if (next === "internal" && !staffInformed)
    throw new HttpError(
      422,
      "staff_informed_required",
      "confirm that your organisation informs its own people about their data itself",
    );
  const before = await audienceOf(tx);
  if (next === "internal" && before === "external") {
    const outside = await outsideBusiness(tx);
    if (outside.activeSubscriptions > 0)
      throw new HttpError(409, "subscriptions_running", "end the running subscriptions of your course offers first", {
        activeSubscriptions: outside.activeSubscriptions,
      });
    await stopOutsideBusiness(tx);
  }
  const [t] = await tx<{ id: string }[]>`
    update tenants set audience = ${next}, audience_set_at = now(), audience_set_by = ${actorId}::uuid
    where id = current_setting('app.tenant_id')::uuid returning id`;
  await audit(tx, {
    tenantId: t!.id,
    actorId,
    action: before === next ? "organisation.audience_confirmed" : "organisation.audience_changed",
    target: `tenant:${t!.id}`,
    details: { from: before, to: next, ...(next === "internal" ? { staffInformed: true } : {}) },
  });
}

/** No new outside business: offline, no prices, no public live sessions or trainers on the page, offers archived. */
async function stopOutsideBusiness(tx: Tx): Promise<void> {
  await tx`update organisation_profiles set published = false, updated_at = now() where published`;
  await tx`update courses set listed_publicly = false, price_cents = null where listed_publicly or price_cents is not null`;
  await tx`update live_sessions set price_cents = null, visibility = 'internal'
    where (price_cents is not null or visibility = 'public') and status in ('scheduled', 'live')`;
  await tx`update mentoring_packages set price_cents = null where price_cents is not null`;
  await tx`update course_offers set status = 'archived' where status = 'published'`;
  await tx`update trainer_profiles set featured_position = null where featured_position is not null`;
}
