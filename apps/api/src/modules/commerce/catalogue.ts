/** The organisations' public catalogue pages: courses, trainers, live sessions and legal texts. */
import type { FastifyReply } from "fastify";
import type { z } from "zod";
import {
  legalLinkOf,
  type CoverCredit,
  type DataForOrganisationQuery,
  type DataForOrganisationView,
  type OrganisationLegalDocumentView,
  type PublicCatalog,
  type PublicCourse,
  type PublicCourseDetail,
  type PublicLiveEventDetail,
  type PublicTrainer,
  type PublicTrainerDetail,
} from "@academy/contracts";
import { withTenant, type Tx } from "../../db/client.js";
import { notFound } from "../../errors.js";
import type { Claims } from "../../auth/plugin.js";
import { avatarUrl } from "../../auth/session.js";
import { misdirected, type CellDirectory } from "../../cells/directory.js";
import type { Config } from "../../config.js";
import { signOpenMediaToken } from "../../media/tokens.js";
import { coverUrl, ratingOf } from "../catalog/repo.js";
import { legalOf, logoUrl, onWebsite, publishedBySlug, type PublishedOrganisation } from "../organisation/repo.js";
import { sharedForClass, sharedForCourse, sharedForEvent } from "../privacy-notices/shared.js";
import * as live from "../live/repo.js";
import type { Commerce } from "./context.js";
import { hasPayments, sellerOf, twoStepOf, vatOf } from "./selling.js";

// The organisations' pages: the catalogue, courses, trainers, live sessions and legal texts.

/** One course as the catalogue lists it. */
export interface ListedCourse {
  id: string;
  title: string;
  summary: string;
  priceCents: number | null;
  currency: string;
  lessons: number;
  seconds: number;
  coverKey: string | null;
  coverCredit: CoverCredit | null;
  previewVideoId: string | null;
  ratingCount: number;
  ratingSum: number;
}

const toPublic = (c: ListedCourse): PublicCourse => ({
  id: c.id,
  title: c.title,
  summary: c.summary,
  priceCents: c.priceCents,
  currency: c.currency,
  lessons: c.lessons,
  minutes: Math.round(c.seconds / 60),
  coverUrl: coverUrl(c.coverKey),
  coverCredit: c.coverKey ? (c.coverCredit ?? null) : null,
  ...ratingOf(c),
});

/** Published courses an organisation offers on its public catalog (optionally one, or one trainer's). */
export const listed = (tx: Tx, id?: string, createdBy?: string) => tx<ListedCourse[]>`
  select c.id, c.title, c.summary, c.price_cents, c.currency, c.cover_key, c.cover_credit, c.preview_video_id, c.rating_count, c.rating_sum,
    (select count(*)::int from learning_objects lo join course_modules m on m.id = lo.module_id where m.course_id = c.id and m.branch_point_id is null and lo.trashed_at is null) as lessons,
    (select coalesce(sum(lo.duration_seconds), 0)::int from learning_objects lo join course_modules m on m.id = lo.module_id where m.course_id = c.id and m.branch_point_id is null and lo.trashed_at is null) as seconds
  from courses c
  where c.status = 'published' and c.listed_publicly and c.deactivated_at is null and c.trashed_at is null ${id ? tx`and c.id = ${id}` : tx``} ${createdBy ? tx`and c.created_by = ${createdBy}` : tx``}
  order by c.published_at desc
`;

interface TrainerRow {
  id: string;
  name: string;
  headline: string;
  bio: string;
  avatarKey: string | null;
}

const toTrainer = (t: TrainerRow): PublicTrainer => ({
  id: t.id,
  name: t.name,
  headline: t.headline,
  avatarUrl: avatarUrl(t.avatarKey),
});

/**
 * Trainers who chose to be listed and whom the organisation shows on its page, in its order;
 * their photo only when they made it public.
 */
const listedTrainers = (tx: Tx, id?: string) => tx<TrainerRow[]>`
  select u.id, u.name, t.headline, t.bio, case when u.avatar_public then u.avatar_key end as avatar_key
  from trainer_profiles t join users u on u.id = t.user_id
  where t.listed and t.featured_position is not null and u.erased_at is null and roles_can(u.roles, 'teach')
    ${id ? tx`and u.id = ${id}` : tx``}
  order by t.featured_position
`;

/** How course and trainer pages name their organisation. */
const refOf = (o: PublishedOrganisation) => ({ slug: o.slug, name: o.name, logoUrl: o.logoUrl });

/** Whether this cell serves the organisation; otherwise a 421 to the cell that does is sent. */
export async function servedHere(directory: CellDirectory, slug: string, reply: FastifyReply): Promise<boolean> {
  const entry = await directory.lookupSlug(slug);
  if (entry && !directory.isLocal(entry.cellId)) {
    const cell = directory.cell(entry.cellId);
    if (cell) {
      void reply.status(421).send(misdirected(cell));
      return false;
    }
  }
  return true;
}

/**
 * The organisation behind a public URL, or a 421 to the cell that serves it (then null). Only
 * published organisations exist here: unpublished ones are a 404 like unknown ones.
 */
export async function org(c: Commerce, slug: string, reply: FastifyReply): Promise<PublishedOrganisation | null> {
  if (!(await servedHere(c.directory, slug, reply))) return null;
  const row = await publishedBySlug(c.sql, slug);
  if (!row) throw notFound("organisation");
  return row;
}

/** An organisation's catalogue page: its courses, trainers and public live sessions. */
export async function catalogOf(c: Commerce, o: PublishedOrganisation): Promise<PublicCatalog> {
  const { courses, trainers, events } = await withTenant(c.sql, { tenantId: o.id }, async (tx) => ({
    courses: await listed(tx),
    trainers: await listedTrainers(tx),
    events: await live.publicAvailabilities(tx, await live.publicEvents(tx)),
  }));
  const { id: _id, ...organisation } = o;
  return {
    organisation,
    courses: courses.map(toPublic),
    trainers: trainers.map(toTrainer),
    events,
    payments: await hasPayments(c, o.id),
  };
}

/** A listed trainer's public profile page; unlisted people don't exist here. */
export const trainerPage = (c: Commerce, o: PublishedOrganisation, id: string) =>
  withTenant(c.sql, { tenantId: o.id }, async (tx): Promise<PublicTrainerDetail> => {
    const [t] = await listedTrainers(tx, id);
    if (!t) throw notFound("trainer");
    const courses = await listed(tx, undefined, id);
    return { ...toTrainer(t), bio: t.bio, organisation: refOf(o), courses: courses.map(toPublic) };
  });

/** A course's outline: the modules of its main path, each with its lessons (deep dives and choices: ADR 0559). */
async function outlineOf(tx: Tx, courseId: string): Promise<PublicCourseDetail["outline"]> {
  const rows = await tx<{ module: string; title: string; type: string; seconds: number }[]>`
        select m.title as module, lo.title, lo.type, lo.duration_seconds as seconds
        from course_modules m left join learning_objects lo on lo.module_id = m.id
        where m.course_id = ${courseId} and m.branch_point_id is null
        order by m.position, lo.position
      `;
  const outline: PublicCourseDetail["outline"] = [];
  for (const r of rows) {
    let section = outline.at(-1);
    if (!section || section.title !== r.module) outline.push((section = { title: r.module, lessons: [] }));
    if (r.title) section.lessons.push({ title: r.title, type: r.type, minutes: Math.round(r.seconds / 60) });
  }
  return outline;
}

/**
 * The preview plays for signed-in people who can see the listing: a media token valid for a few
 * hours, open to anyone signed in (only listed courses come here), and the session (ADR 0337).
 */
async function previewOf(tx: Tx, config: Config, tenantId: string, previewVideoId: string | null) {
  const [video] = previewVideoId
    ? await tx<{ id: string; hlsKey: string | null; thumbnailKey: string | null; aiProvider: string | null }[]>`
            select id, hls_key, thumbnail_key, ai_provider from video_assets where id = ${previewVideoId} and status = 'ready' and likeness_revoked_at is null
          `
    : [];
  const token = video?.hlsKey ? signOpenMediaToken(config.keys.media, video.id, tenantId, 4 * 3600) : null;
  return token
    ? {
        playbackUrl: `/v1/media/${token}/hls/master.m3u8`,
        posterUrl: video!.thumbnailKey ? `/v1/media/${token}/thumb.jpg` : null,
        aiProvider: video!.aiProvider,
      }
    : null;
}

/** A listed course's page: its outline, preview, and how it is sold. */
export async function coursePage(c: Commerce, o: PublishedOrganisation, id: string) {
  const detail = await withTenant(c.sql, { tenantId: o.id }, async (tx): Promise<PublicCourseDetail> => {
    const [course] = await listed(tx, id);
    if (!course) throw notFound("course");
    const outline = await outlineOf(tx, id);
    const previewVideo = await previewOf(tx, c.config, o.id, course.previewVideoId);
    return {
      ...toPublic(course),
      organisation: refOf(o),
      outline,
      previewVideo,
      payments: false,
      seller: "organisation",
      vat: { mode: "included", reason: null },
      legal: {},
      waiverConfirmations: true,
    };
  });
  return {
    ...detail,
    payments: await hasPayments(c, o.id),
    seller: await sellerOf(c.sql, o.id),
    vat: await vatOf(c, o.id, "course"),
    legal: o.legal,
    waiverConfirmations: await twoStepOf(c.sql, o.id),
  };
}

/**
 * One of an organisation's legal texts on the portal's page (ADR 0350): for anyone while the
 * organisation is listed (published, not hidden), otherwise only for people signed in at it.
 */
export async function legalDocument(
  c: Commerce,
  slug: string,
  doc: OrganisationLegalDocumentView["doc"],
  user: Claims,
): Promise<OrganisationLegalDocumentView> {
  const [row] = await c.sql<
    {
      id: string;
      slug: string;
      name: string;
      logoKey: string | null;
      legal: Record<string, unknown> | null;
      listed: boolean;
    }[]
  >`
      select t.id, t.slug, t.name, p.logo_key, p.legal,
        coalesce(p.published, false) and not exists (select 1 from organisation_restrictions r where r.tenant_id = t.id and r.kind = 'catalogue_hidden' and r.lifted_at is null and r.effective_at <= now()) as listed
      from tenants t left join organisation_profiles p on p.tenant_id = t.id
      where t.slug = ${slug}`;
  const member = !!row && user.kind !== "account" && user.tid === row.id;
  // Unknown, and not listed for someone outside it, look the same.
  if (!row || (!row.listed && !member)) throw notFound("organisation");
  const source = legalOf(row.legal)[doc];
  if (!source) throw notFound("document");
  return {
    organisation: { slug: row.slug, name: row.name, logoUrl: logoUrl(row.logoKey) },
    doc,
    source: legalLinkOf(source),
    html: "text" in source ? source.text.html : null,
    listed: await onWebsite(c.sql, row.listed),
  };
}

/** A session the public may see: listed ones, or any (not private) with the invite link's code. */
async function publicEvent(tx: Tx, id: string, invite: string | undefined) {
  const s = await live.getSession(tx, id);
  if (!s || s.invitees) return null;
  const viaInvite = Boolean(invite && invite === s.inviteCode);
  if (s.visibility !== "public" && !viaInvite) return null;
  return { s, viaInvite };
}

/**
 * Which learning data the organisation receives for a course, live session or class (ADR 0312):
 * a course or session as its public page shows it, a class only to someone signed in at the
 * organisation who may join it or is in it.
 */
export async function learnerData(
  c: Commerce,
  o: PublishedOrganisation,
  q: z.output<typeof DataForOrganisationQuery>,
  user: Claims,
): Promise<DataForOrganisationView> {
  const organisation = {
    name: o.name,
    slug: o.slug,
    privacy: o.legal.privacy ?? null,
    listed: await onWebsite(c.sql, true),
    // Only an organisation with outside participants has a published page (ADR 0485).
    audience: "external" as const,
  };
  return withTenant(c.sql, { tenantId: o.id }, async (tx): Promise<DataForOrganisationView> => {
    if (q.course) {
      const [course] = await listed(tx, q.course);
      if (!course) throw notFound("course");
      return { organisation, for: "course", shared: await sharedForCourse(tx, course.id) };
    }
    if (q.event) {
      const found = await publicEvent(tx, q.event, q.invite);
      if (!found) throw notFound("live session");
      return { organisation, for: "event", shared: await sharedForEvent(tx, (found.s.priceCents ?? 0) > 0) };
    }
    // Classes are seen inside the organisation: public ones it offers, or one the person is in.
    if (user.kind === "account" || user.tid !== o.id) throw notFound("class");
    const [k] = await tx<{ id: string }[]>`
        select k.id from classes k where k.id = ${q.class!}
          and ((k.access = 'public' and k.archived_at is null) or exists (select 1 from class_members m where m.class_id = k.id and m.user_id = ${user.sub}))`;
    if (!k) throw notFound("class");
    return { organisation, for: "class", shared: await sharedForClass(tx, k.id) };
  });
}

/** A live session's public page, with its series' dates. */
export async function eventDetail(c: Commerce, o: PublishedOrganisation, id: string, invite: string | undefined) {
  return withTenant(c.sql, { tenantId: o.id }, async (tx): Promise<PublicLiveEventDetail> => {
    const found = await publicEvent(tx, id, invite);
    if (!found) throw notFound("live session");
    const seriesDates = found.s.seriesId
      ? (await live.seriesSessions(tx, found.s)).map((d) => ({
          id: d.id,
          scheduledStart: d.scheduledStart.toISOString(),
          durationMinutes: d.durationMinutes,
          status: d.status,
        }))
      : [];
    return {
      ...(await live.publicAvailability(tx, found.s)),
      organisation: { slug: o.slug, name: o.name },
      payments: false,
      vat: { mode: "included", reason: null },
      seller: "organisation",
      legal: {},
      seriesDates,
    };
  }).then(async (e) => ({
    ...e,
    payments: await hasPayments(c, o.id),
    vat: await vatOf(c, o.id, "live"),
    // Who sells and whose texts apply, as on a course's page (ADR 0250).
    seller: await sellerOf(c.sql, o.id),
    legal: o.legal,
  }));
}
