/** Reads and updates organisation profiles, their public listings and featured trainers. */
import type postgres from "postgres";
import {
  WebLink,
  legalLinksOf,
  type OrganisationLegalOwnText,
  type OrganisationLegalSource,
  type OrganisationLegalTexts,
  type OrganisationLink,
  type OrganisationProfile,
  type PublicOrganisation,
  type TrainerOption,
  type UpdateOrganisationProfileRequest,
} from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import { avatarUrl } from "../../auth/session.js";
import { confirmationsOf } from "../commerce/withdrawal-confirmations.js";
import { renderLegalMarkdown } from "./legal-text.js";
import { operatorSettings } from "../../operator/operator.js";
import { refuseUnlessMayPublish } from "./audience.js";
import { checkedRegion, forgetRegion } from "../../ai/region.js";
import { legalOf } from "./legal-profile.js";
export { legalOf } from "./legal-profile.js";

/** Logos are served by the API at /v1/<key> (see routes.ts). */
export const logoUrl = (key: string | null) => (key ? `/v1/${key}` : null);

interface ProfileRow {
  slug: string;
  name: string;
  published: boolean;
  publishedAt: Date | null;
  tagline: string;
  about: string;
  logoKey: string | null;
  website: string | null;
  email: string | null;
  phone: string | null;
  links: OrganisationLink[];
  legal: Record<string, unknown> | null;
  region: string | null;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * What an administrator pasted for a legal document (ADR 0250): a Termly policy id, its viewer
 * address or embed code (the id is the first UUID in it), or else an https address of its own.
 * Undefined when it is neither.
 */
export function legalSourceOf(raw: string): OrganisationLegalSource | undefined {
  const text = raw.trim();
  const url = WebLink.safeParse(text);
  const termly = !url.success || /^https:\/\/([a-z0-9-]+\.)*termly\.io\//i.test(text);
  const id = UUID.exec(text)?.[0]?.toLowerCase();
  if (termly && id) return { termlyId: id };
  if (url.success && /^https:/i.test(text)) return { url: url.data };
  return undefined;
}

/**
 * An own text as saved (ADR 0350): rendered and sanitised here from the Markdown; the same Markdown
 * as before keeps its HTML and date. Undefined for an empty text, which removes the document.
 */
export function ownTextOf(
  markdown: string,
  before: OrganisationLegalSource | undefined,
  now = new Date(),
): { text: OrganisationLegalOwnText } | undefined {
  if (!markdown.trim()) return undefined;
  if (before && "text" in before && before.text.markdown === markdown) return { text: before.text };
  const html = renderLegalMarkdown(markdown);
  if (!html) return undefined;
  return { text: { markdown, html, updatedAt: now.toISOString() } };
}

/**
 * Whether the organisation's pages are on the website (ADR 0350): published and not hidden by the
 * platform (ADR 0267), the same rule as publishedBySlug. Runs on the owner connection.
 */
export async function isListed(sql: Sql, tenantId: string): Promise<boolean> {
  const [r] = await sql<{ listed: boolean }[]>`
    select exists (
      select 1 from organisation_profiles p where p.tenant_id = ${tenantId} and p.published
        and not exists (select 1 from organisation_restrictions r where r.tenant_id = p.tenant_id and r.kind = 'catalogue_hidden' and r.lifted_at is null and r.effective_at <= now())
    ) as listed`;
  return r?.listed ?? false;
}

/** Whether a listed organisation's pages are on the website: not in a single instance, which has none (ADR 0269, 0350). */
export const onWebsite = async (sql: Sql, listed: boolean) =>
  listed && (await operatorSettings(sql)).operationMode !== "single";

/** The organisation's profile as its administrators edit it (an organisation without one gets the defaults). */
export async function profileOf(tx: Tx, tenantId: string): Promise<OrganisationProfile> {
  const [row] = await tx<ProfileRow[]>`
    select t.slug, t.name, coalesce(p.published, false) as published, p.published_at,
      coalesce(p.tagline, '') as tagline, coalesce(p.about, '') as about, p.logo_key,
      p.website, p.email, p.phone, coalesce(p.links, '[]') as links, coalesce(p.legal, '{}') as legal,
      p.region
    from tenants t left join organisation_profiles p on p.tenant_id = t.id
    where t.id = ${tenantId}
  `;
  const trainers = await tx<{ userId: string }[]>`
    select t.user_id from trainer_profiles t join users u on u.id = t.user_id
    where t.featured_position is not null and t.listed and u.erased_at is null and roles_can(u.roles, 'teach')
    order by t.featured_position
  `;
  // Anything with a price it offers: courses, live sessions, mentoring packages, course offers (ADR 0485).
  const [sells] = await tx<{ yes: boolean }[]>`
    select exists (select 1 from courses where status = 'published' and listed_publicly and deactivated_at is null and price_cents is not null)
      or exists (select 1 from live_sessions where price_cents is not null and status in ('scheduled', 'live'))
      or exists (select 1 from mentoring_packages where price_cents is not null and active)
      or exists (select 1 from course_offers where status = 'published') as yes
  `;
  const r = row!;
  const confirmations = await confirmationsOf(tx);
  return {
    slug: r.slug,
    name: r.name,
    tagline: r.tagline,
    about: r.about,
    logoUrl: logoUrl(r.logoKey),
    website: r.website,
    email: r.email,
    phone: r.phone,
    links: r.links,
    legal: legalOf(r.legal),
    seatCountry: confirmations.seatCountry,
    region: r.region,
    effectiveRegion: r.region ?? confirmations.effectiveSeatCountry,
    sellerCountry: confirmations.sellerCountry,
    effectiveSeatCountry: confirmations.effectiveSeatCountry,
    withdrawalConfirmations: confirmations.apply,
    withdrawalConfirmationsRequired: confirmations.required,
    sellsPublicly: sells!.yes,
    trainerIds: trainers.map((t) => t.userId),
    published: r.published,
    publishedAt: r.publishedAt?.toISOString() ?? null,
  };
}

/** Trainers who opted in to public listing: the ones an administrator may put on the page. */
export async function trainerOptions(tx: Tx): Promise<TrainerOption[]> {
  const rows = await tx<
    { id: string; name: string; headline: string; avatarKey: string | null; avatarPublic: boolean }[]
  >`
    select u.id, u.name, t.headline, u.avatar_key, u.avatar_public
    from trainer_profiles t join users u on u.id = t.user_id
    where t.listed and u.erased_at is null and roles_can(u.roles, 'teach')
    order by u.name
  `;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    headline: r.headline,
    avatarUrl: avatarUrl(r.avatarKey),
    avatarPublic: r.avatarPublic,
  }));
}

/** Makes sure the organisation has a profile row and locks it; returns the logo it has now. */
export async function lockProfile(tx: Tx, tenantId: string): Promise<{ logoKey: string | null; published: boolean }> {
  await tx`insert into organisation_profiles (tenant_id) values (${tenantId}) on conflict (tenant_id) do nothing`;
  const [row] = await tx<{ logoKey: string | null; published: boolean }[]>`
    select logo_key, published from organisation_profiles where tenant_id = ${tenantId} for update
  `;
  return row!;
}

/** Saves the fields that were sent (the name lives on the tenant, the rest on the profile). */
export async function updateProfile(
  tx: Tx,
  tenantId: string,
  body: Omit<UpdateOrganisationProfileRequest, "name" | "trainerIds" | "legal">,
  legal?: OrganisationLegalTexts,
) {
  const set: Record<string, unknown> = {};
  if (legal !== undefined) set.legal = tx.json(legal as unknown as postgres.JSONValue);
  if (body.tagline !== undefined) set.tagline = body.tagline;
  if (body.about !== undefined) set.about = body.about;
  if (body.website !== undefined) set.website = body.website;
  if (body.email !== undefined) set.email = body.email?.toLowerCase() ?? null;
  if (body.phone !== undefined) set.phone = body.phone || null;
  if (body.links !== undefined) set.links = tx.json(body.links as unknown as postgres.JSONValue);
  if (body.published !== undefined) set.published = body.published;
  if (body.seatCountry !== undefined) set.seat_country = body.seatCountry;
  if (body.region !== undefined) set.region = checkedRegion(body.region);
  if (body.withdrawalConfirmations !== undefined) set.withdrawal_confirmations = body.withdrawalConfirmations;
  if (Object.keys(set).length === 0) return;
  const [was] = await tx<
    { published: boolean }[]
  >`select published from organisation_profiles where tenant_id = ${tenantId}`;
  await tx`
    update organisation_profiles set ${tx(set)}, updated_at = now(),
      published_at = case when ${body.published ?? null}::boolean then coalesce(published_at, now()) else published_at end
    where tenant_id = ${tenantId}
  `;
  // Its region (or the seat standing in) counts at once in this process (ADR 0514).
  forgetRegion(tenantId);
  // Online only for an organisation with outside participants, with its texts as saved just now (ADR 0485).
  if (body.published === true && !was?.published) await refuseUnlessMayPublish(tx);
}

/** Puts exactly these trainers on the page, in this order. */
export async function setFeaturedTrainers(tx: Tx, ids: string[]) {
  await tx`update trainer_profiles set featured_position = null where featured_position is not null`;
  for (const [i, id] of ids.entries()) {
    await tx`update trainer_profiles set featured_position = ${i + 1} where user_id = ${id}`;
  }
}

// ── Public reads ──────────────────────────────────────────────────────────────
// These run on the owner connection (outside tenant scope) and only ever see published organisations.

export interface PublishedOrganisation extends PublicOrganisation {
  id: string;
}

type PublishedRow = Omit<ProfileRow, "published" | "publishedAt"> & { id: string };

const toPublished = (r: PublishedRow): PublishedOrganisation => ({
  id: r.id,
  slug: r.slug,
  name: r.name,
  logoUrl: logoUrl(r.logoKey),
  tagline: r.tagline,
  about: r.about,
  website: r.website,
  email: r.email,
  phone: r.phone,
  links: r.links,
  legal: legalLinksOf(legalOf(r.legal)),
});

/** A published organisation by its slug, or undefined (unknown and unpublished look the same). */
export async function publishedBySlug(sql: Sql, slug: string): Promise<PublishedOrganisation | undefined> {
  const [row] = await sql<PublishedRow[]>`
    select t.id, t.slug, t.name, p.tagline, p.about, p.logo_key, p.website, p.email, p.phone, p.links, p.legal
    from tenants t join organisation_profiles p on p.tenant_id = t.id
    where t.slug = ${slug} and p.published
      -- Hidden by the platform with a statement of reasons (ADR 0267).
      and not exists (select 1 from organisation_restrictions r where r.tenant_id = t.id and r.kind = 'catalogue_hidden' and r.lifted_at is null and r.effective_at <= now())
  `;
  return row && toPublished(row);
}

/** The published organisation of this cell offering the most public courses (the main page's catalog). */
export async function busiestPublished(sql: Sql, cellId: string): Promise<PublishedOrganisation | undefined> {
  const [row] = await sql<PublishedRow[]>`
    select t.id, t.slug, t.name, p.tagline, p.about, p.logo_key, p.website, p.email, p.phone, p.links, p.legal
    from tenants t join organisation_profiles p on p.tenant_id = t.id and p.published
    left join courses c on c.tenant_id = t.id and c.status = 'published' and c.listed_publicly and c.deactivated_at is null and c.trashed_at is null
    where t.cell_id = ${cellId} and not exists (select 1 from organisation_restrictions r where r.tenant_id = t.id and r.kind = 'catalogue_hidden' and r.lifted_at is null and r.effective_at <= now())
    group by t.id, p.tenant_id
    order by count(c.id) desc, t.created_at
    limit 1
  `;
  return row && toPublished(row);
}
