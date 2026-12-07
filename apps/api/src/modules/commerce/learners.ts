/** The organisation's learner routes: the list, the sales figures and one learner's detail. */
import type { FastifyInstance, RouteShorthandOptions } from "fastify";
import { z } from "zod";
import type { CurrencyAmount, LearnerDetail, LearnerOrder, LearnerStats, LearnerSummary } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { notFound } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { myCourses } from "../learning/courses.js";
import { now } from "../../time/clock.js";
import { tenantZoneSql } from "../../time/customer.js";

const IdParams = z.object({ id: z.uuid() });
const ListQuery = z.object({ kind: z.enum(["external", "internal"]).default("external") });

type SummaryRow = Omit<LearnerSummary, "since" | "lastActiveAt" | "paid"> & {
  since: Date;
  lastActiveAt: Date | null;
  paid: LearnerSummary["paid"] | null;
};

/**
 * The organisation's learners with their bookings: free learners from the catalog (learner
 * records of platform accounts) or its own people who only learn. `where` narrows to one.
 */
const summaries = (tx: Tx, where: ReturnType<Tx>) => tx<SummaryRow[]>`
  select u.id, u.name, u.email, u.external, u.created_at as since, u.last_sign_in_at as last_active_at,
    (select count(*) from course_enrollments e where e.user_id = u.id and e.status = 'active')::int as courses,
    (select count(*) from orders o where o.user_id = u.id and o.status = 'paid')::int as bookings,
    (select json_agg(json_build_object('currency', p.currency, 'cents', p.cents) order by p.currency)
     from (select o.currency, sum(o.amount_cents)::int as cents from orders o where o.user_id = u.id and o.status = 'paid' group by o.currency) p) as paid,
    (select count(*) from orders o where o.user_id = u.id and o.status = 'pending')::int as open,
    (select count(*) from orders o where o.user_id = u.id and o.status = 'refunded')::int as refunded,
    u.contact_consent_at is not null as contact_consent
  from users u
  where u.erased_at is null and u.email not like '%.invalid' and ${where}
  order by u.last_sign_in_at desc nulls last, u.name
`;

const toSummary = (r: SummaryRow): LearnerSummary => ({
  ...r,
  since: r.since.toISOString(),
  lastActiveAt: r.lastActiveAt?.toISOString() ?? null,
  paid: r.paid ?? [],
});

/**
 * Learners (ADR 0023): for the organisation's administrators, apart from its people. Free
 * learners are read-only here (their platform account is their own); the organisation sees what
 * it sold and taught them, nothing from other organisations and nothing of their sign-in.
 * Mentoring stays between mentor and mentee: only the packages bought show, as orders.
 */
export async function learnerRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg", "manageFinance")] };
  registerLearnerListAndStats(app, sql, admins);
  registerLearnerDetail(app, sql, admins);
}

/** The organisation's learners and what it sold to them. */
function registerLearnerListAndStats(app: FastifyInstance, sql: Sql, admins: RouteShorthandOptions) {
  app.get("/v1/admin/learners", admins, async (req): Promise<{ learners: LearnerSummary[] }> => {
    const { kind } = ListQuery.parse(req.query);
    const rows = await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
      summaries(
        tx,
        kind === "external" ? tx`u.external` : tx`not u.external and u.roles <@ array['student', 'mentee']::text[]`,
      ),
    );
    return { learners: rows.map(toSummary) };
  });

  /** What the organisation sold and how its learners do: the last 12 months and all time. */
  app.get("/v1/admin/learners/stats", admins, async (req): Promise<LearnerStats> =>
    withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const amounts = (rows: CurrencyAmount[] | null) => rows ?? [];
      const months = await tx<
        { month: string; revenue: CurrencyAmount[] | null; bookings: number; newBuyers: number }[]
      >`
        with z as (select ${tenantZoneSql(tx)} as zone), m as (select to_char(d, 'YYYY-MM') as month from z, generate_series((date_trunc('month', ${now()}::timestamptz, z.zone) at time zone z.zone) - interval '11 months', date_trunc('month', ${now()}::timestamptz, z.zone) at time zone z.zone, interval '1 month') d),
        firsts as (select user_id, min(paid_at) as first_paid from orders where status = 'paid' and user_id is not null group by user_id)
        select m.month,
          (select json_agg(json_build_object('currency', x.currency, 'cents', x.cents) order by x.currency) from (
             select o.currency, sum(o.amount_cents)::int as cents from orders o
             where o.status = 'paid' and to_char(o.paid_at at time zone (select zone from z), 'YYYY-MM') = m.month group by o.currency) x) as revenue,
          (select count(*) from orders o where o.status = 'paid' and to_char(o.paid_at at time zone (select zone from z), 'YYYY-MM') = m.month)::int as bookings,
          (select count(*) from firsts f where to_char(f.first_paid at time zone (select zone from z), 'YYYY-MM') = m.month)::int as new_buyers
        from m order by m.month
      `;
      const revenue = await tx<LearnerStats["revenue"]>`
        select currency,
          (sum(amount_cents) filter (where status = 'paid'))::int as paid_cents,
          coalesce(sum(tax_cents) filter (where status = 'paid'), 0)::int as tax_cents,
          coalesce(sum(discount_cents) filter (where status = 'paid'), 0)::int as discount_cents,
          coalesce(sum(amount_cents) filter (where status = 'refunded'), 0)::int as refunded_cents
        from orders where status in ('paid', 'refunded')
        group by currency order by currency
      `;
      const [counts] = await tx<Omit<LearnerStats, "months" | "revenue" | "products" | "courses">[]>`
        select
          (select count(*) from orders where status = 'paid')::int as bookings,
          (select count(distinct user_id) from orders where status = 'paid')::int as buyers,
          (select count(*) from (select user_id from orders where status = 'paid' and user_id is not null group by user_id having count(*) > 1) r)::int as returning_buyers,
          (select count(*) from orders where status = 'refunded')::int as refunds,
          (select count(*) from orders where status in ('expired', 'failed') and created_at > now() - interval '30 days')::int as abandoned30d,
          (select count(*) from orders where status = 'paid' and voucher_id is not null)::int as voucher_redemptions,
          (select count(distinct p.user_id) from lo_progress p join users u on u.id = p.user_id
           where p.updated_at > now() - interval '30 days' and not (roles_can(u.roles, 'teach') or roles_can(u.roles, 'manageOrg')))::int as active_learners30d
      `;
      const products = await tx<
        (Omit<LearnerStats["products"][number], "revenue"> & { revenue: CurrencyAmount[] | null })[]
      >`
        select kind, title, count(*)::int as bookings,
          (select json_agg(json_build_object('currency', y.currency, 'cents', y.cents) order by y.currency) from (
             select o2.currency, sum(o2.amount_cents)::int as cents from orders o2
             where o2.status = 'paid' and coalesce(o2.course_id, o2.live_session_id, o2.mentoring_package_id) = g.item
             group by o2.currency) y) as revenue
        from (
          select coalesce(o.course_id, o.live_session_id, o.mentoring_package_id) as item,
            case when o.course_id is not null or o.course_title is not null then 'course' when o.live_session_id is not null then 'live' else 'mentoring' end as kind,
            coalesce(c.title, o.course_title, s.title, mp.title, '') as title
          from orders o
            left join courses c on c.id = o.course_id
            left join live_sessions s on s.id = o.live_session_id
            left join mentoring_packages mp on mp.id = o.mentoring_package_id
          where o.status = 'paid'
        ) g
        group by item, kind, title
        order by bookings desc, title
        limit 10
      `;
      // Finishing a course earns its certificate (badge): the share of enrolled learners who have it.
      const courses = await tx<LearnerStats["courses"]>`
        select c.id, c.title,
          (select count(*) from course_enrollments e where e.course_id = c.id and e.status = 'active')::int as enrolled,
          (select count(*) from badges b where b.course_id = c.id and b.revoked_at is null)::int as completed
        from courses c
        where exists (select 1 from course_enrollments e where e.course_id = c.id and e.status = 'active')
        order by enrolled desc, c.title
        limit 20
      `;
      return {
        months: months.map((m) => ({ ...m, revenue: amounts(m.revenue) })),
        revenue: [...revenue],
        ...counts!,
        products: products.map((x) => ({ ...x, revenue: amounts(x.revenue) })),
        courses: [...courses],
      };
    }),
  );
}

/** One learner with their orders, courses, live sessions and certificates. */
function registerLearnerDetail(app: FastifyInstance, sql: Sql, admins: RouteShorthandOptions) {
  app.get("/v1/admin/learners/:id", admins, async (req): Promise<LearnerDetail> => {
    const { id } = IdParams.parse(req.params);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [row] = await summaries(tx, tx`u.id = ${id}`);
      if (!row) throw notFound("learner");
      const orders = await tx<
        (Omit<LearnerOrder, "createdAt" | "paidAt" | "refundedAt"> & {
          createdAt: Date;
          paidAt: Date | null;
          refundedAt: Date | null;
          kind: LearnerOrder["item"]["kind"];
          title: string;
        })[]
      >`
        select o.id,
          case when o.course_id is not null or o.course_title is not null then 'course' when o.live_session_id is not null then 'live' else 'mentoring' end as kind,
          coalesce(c.title, o.course_title, s.title, mp.title, '') as title,
          o.amount_cents, o.currency, o.subtotal_cents, o.discount_cents, o.tax_cents, o.status, o.created_at, o.paid_at, o.refunded_at, o.invoice_number,
          case when o.status = 'pending' then o.due_at end as due_at
        from orders o
          left join courses c on c.id = o.course_id
          left join live_sessions s on s.id = o.live_session_id
          left join mentoring_packages mp on mp.id = o.mentoring_package_id
        where o.user_id = ${id}
        order by o.created_at desc
      `;
      // Courses they are enrolled in or worked in, with the progress they see themselves.
      const enrolled = new Set(
        (await tx<{ courseId: string }[]>`select course_id from course_enrollments where user_id = ${id}`).map(
          (e) => e.courseId,
        ),
      );
      const courses = (await myCourses(tx, id)).filter((c) => enrolled.has(c.course.id) || c.percent > 0);
      const live = await tx<(Omit<LearnerDetail["live"][number], "scheduledStart"> & { scheduledStart: Date })[]>`
        select s.id, s.title, s.scheduled_start, s.status,
          exists (select 1 from live_participants p where p.session_id = s.id and p.user_id = ${id}) as attended
        from live_registrations r join live_sessions s on s.id = r.session_id
        where r.user_id = ${id} and r.status = 'active'
        order by s.scheduled_start desc
      `;
      const certificates = await tx<{ courseId: string; courseTitle: string; issuedAt: Date }[]>`
        select b.course_id, coalesce(c.title, b.course_title, '') as course_title, b.issued_at from badges b left join courses c on c.id = b.course_id
        where b.user_id = ${id} and b.revoked_at is null
        order by b.issued_at desc
      `;
      return {
        learner: toSummary(row),
        orders: orders.map(({ kind, title, ...o }) => ({
          ...o,
          item: { kind, title },
          createdAt: o.createdAt.toISOString(),
          paidAt: o.paidAt?.toISOString() ?? null,
          refundedAt: o.refundedAt?.toISOString() ?? null,
        })),
        courses: courses.map((c) => ({
          id: c.course.id,
          title: c.course.title,
          percent: c.percent,
          state: c.state,
          lastActivityAt: c.lastActivityAt,
        })),
        live: live.map((s) => ({ ...s, scheduledStart: s.scheduledStart.toISOString() })),
        certificates: certificates.map((b) => ({ ...b, issuedAt: b.issuedAt.toISOString() })),
      };
    });
  });
}
