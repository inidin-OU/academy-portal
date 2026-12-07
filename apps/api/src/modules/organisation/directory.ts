import type { FastifyInstance } from "fastify";
import {
  PUBLIC_PAGE_SIZE,
  PublicListQuery,
  type CoverCredit,
  type OrganisationCard,
  type PlatformCourse,
  type PublicPage,
  type PublicPlatform,
} from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import type { Config } from "../../config.js";
import type { CellDirectory } from "../../cells/directory.js";
import { coverUrl, ratingOf } from "../catalog/repo.js";
import { logoUrl } from "./repo.js";

/** `ilike` pattern matching the search text anywhere, with its wildcards taken literally. */
const containing = (q: string) => `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

const page = <T>(items: (T & { total: number })[], offset: number): PublicPage<T> => {
  const total = items[0]?.total ?? 0;
  return {
    items: items.map(({ total: _total, ...item }) => item as T),
    total,
    next: offset + items.length < total ? offset + items.length : null,
  };
};

interface CardRow {
  slug: string;
  name: string;
  logoKey: string | null;
  tagline: string;
  courseCount: number;
  total: number;
}

interface CourseRow {
  id: string;
  title: string;
  summary: string;
  priceCents: number | null;
  currency: string;
  coverKey: string | null;
  coverCredit: CoverCredit | null;
  ratingCount: number;
  ratingSum: number;
  lessons: number;
  seconds: number;
  orgSlug: string;
  orgName: string;
  orgLogoKey: string | null;
  total: number;
}

/**
 * The platform's start page: public courses and the directory of providers, across the published
 * organisations of this server. Owner connection, outside tenant scope: every query joins on a
 * published profile and returns only what the organisations' own public pages show.
 */
export async function directoryRoutes(
  app: FastifyInstance,
  { sql, config, directory }: { sql: Sql; config: Config; directory: CellDirectory },
) {
  const cellId = directory.self.id;

  async function organisations({ q, offset }: PublicListQuery): Promise<PublicPage<OrganisationCard>> {
    const rows = await sql<CardRow[]>`
      select t.slug, t.name, p.logo_key, p.tagline,
        (select count(*)::int from courses c where c.tenant_id = t.id and c.status = 'published' and c.listed_publicly and c.deactivated_at is null and c.trashed_at is null) as course_count,
        count(*) over ()::int as total
      from tenants t join organisation_profiles p on p.tenant_id = t.id and p.published
      where t.cell_id = ${cellId} and not exists (select 1 from organisation_restrictions r where r.tenant_id = t.id and r.kind = 'catalogue_hidden' and r.lifted_at is null and r.effective_at <= now()) ${q ? sql`and (t.name ilike ${containing(q)} or p.tagline ilike ${containing(q)})` : sql``}
      order by lower(t.name), t.slug
      limit ${PUBLIC_PAGE_SIZE} offset ${offset}
    `;
    return page(
      rows.map((r) => ({
        slug: r.slug,
        name: r.name,
        logoUrl: logoUrl(r.logoKey),
        tagline: r.tagline,
        courseCount: r.courseCount,
        total: r.total,
      })),
      offset,
    );
  }

  async function courses({ q, offset }: PublicListQuery): Promise<PublicPage<PlatformCourse>> {
    const rows = await sql<CourseRow[]>`
      select c.id, c.title, c.summary, c.price_cents, c.currency, c.cover_key, c.cover_credit, c.rating_count, c.rating_sum,
        (select count(*)::int from learning_objects lo join course_modules m on m.id = lo.module_id where m.course_id = c.id and m.branch_point_id is null and lo.trashed_at is null) as lessons,
        (select coalesce(sum(lo.duration_seconds), 0)::int from learning_objects lo join course_modules m on m.id = lo.module_id where m.course_id = c.id and m.branch_point_id is null and lo.trashed_at is null) as seconds,
        t.slug as org_slug, t.name as org_name, p.logo_key as org_logo_key,
        count(*) over ()::int as total
      from courses c
      join tenants t on t.id = c.tenant_id
      join organisation_profiles p on p.tenant_id = t.id and p.published
      where c.status = 'published' and c.listed_publicly and c.deactivated_at is null and c.trashed_at is null and t.cell_id = ${cellId} and not exists (select 1 from organisation_restrictions r where r.tenant_id = t.id and r.kind = 'catalogue_hidden' and r.lifted_at is null and r.effective_at <= now())
        ${q ? sql`and (c.title ilike ${containing(q)} or c.summary ilike ${containing(q)} or t.name ilike ${containing(q)})` : sql``}
      order by c.published_at desc, c.id
      limit ${PUBLIC_PAGE_SIZE} offset ${offset}
    `;
    return page(
      rows.map((c) => ({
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
        organisation: { slug: c.orgSlug, name: c.orgName, logoUrl: logoUrl(c.orgLogoKey) },
        total: c.total,
      })),
      offset,
    );
  }

  // The platform's catalogue of courses and providers: signed in only (ADR 0337); free learners register first, then browse.
  const signedIn = { preHandler: [app.authenticateAccount] };
  app.get("/v1/public/platform", signedIn, async (): Promise<PublicPlatform> => {
    const first = { offset: 0 };
    const [c, o] = await Promise.all([courses(first), organisations(first)]);
    return { catalogOrg: config.publicCatalogOrg ?? null, courses: c, organisations: o };
  });

  app.get("/v1/public/courses", signedIn, async (req) => courses(PublicListQuery.parse(req.query)));

  app.get("/v1/public/organisations", signedIn, async (req) => organisations(PublicListQuery.parse(req.query)));
}
