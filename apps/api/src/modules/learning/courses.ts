import type { FastifyInstance } from "fastify";
import {
  ContactConsentRequest,
  type CourseNextStep,
  type MyCourse,
  type MyLearningOrganisation,
  type MyLiveRegistration,
  type MyMentoringSummary,
} from "@academy/contracts";
import { accountIdOf, enterable, loadAccount, memberships } from "../../auth/accounts.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { notFound, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import * as catalog from "../catalog/repo.js";
import { progressFor } from "../classes/routes.js";
import { nextStepIn } from "./progress.js";
import { requireOwnSession, setConsent } from "../../compliance/consents.js";
import type { ObjectStore } from "../../storage/store.js";

/** My courses in the organisation the transaction is in (see `/v1/me/courses`). */
export async function myCourses(tx: Tx, userId: string): Promise<MyCourse[]> {
  const open = await catalog.listCourses(tx, { includeDrafts: false, userId });
  const openIds = open.map((c) => c.id);
  const past = await tx<catalog.CourseRow[]>`
    select c.*, null as due_at from courses c
    where c.id not in ${tx(openIds.length ? openIds : ["00000000-0000-0000-0000-000000000000"])}
      and c.status <> 'draft'
      and (
        -- Learned in the course itself, not only through a course that links it (ADR 0559 addendum).
        exists (select 1 from lo_progress p join learning_objects lo on lo.id = p.learning_object_id join course_modules m on m.id = lo.module_id
                where m.course_id = c.id and p.user_id = ${userId}
                  and not exists (select 1 from linked_lesson_progress l where l.user_id = ${userId} and l.learning_object_id = lo.id)
                  and not exists (select 1 from linked_lesson_courses(lo.id, ${userId})))
        or exists (select 1 from learner_notes n where n.course_id = c.id and n.user_id = ${userId})
      )
    order by c.title
  `;
  const all = [...open, ...past.map(catalog.toSummary)];
  const ids = all.map((c) => c.id);
  const progress = await progressFor(tx, ids, [userId]);
  const next = new Map(
    (
      await tx<{ courseId: string; id: string }[]>`
        select distinct on (m.course_id) m.course_id, lo.id
        from learning_objects lo join course_modules m on m.id = lo.module_id
        left join lo_progress p on p.learning_object_id = lo.id and p.user_id = ${userId}
        where m.course_id in ${tx(openIds.length ? openIds : ["00000000-0000-0000-0000-000000000000"])} and p.status is distinct from 'completed'
          -- The main path only, as before ADR 0559: an app that knows no ways still finds the lesson.
          and m.branch_point_id is null
        order by m.course_id, m.position, lo.position
      `
    ).map((r) => [r.courseId, r.id]),
  );
  const steps = await nextSteps(tx, openIds, userId);
  const notes = new Map(
    (
      await tx<{ courseId: string; n: number }[]>`
        select course_id, count(*)::int as n from learner_notes
        where user_id = ${userId} and course_id in ${tx(ids.length ? ids : ["00000000-0000-0000-0000-000000000000"])}
        group by course_id
      `
    ).map((r) => [r.courseId, r.n]),
  );
  const openSet = new Set(openIds);
  return all.map((course): MyCourse => {
    const p = progress.get(`${course.id}:${userId}`);
    const percent = p?.percent ?? 0;
    return {
      course,
      state: !openSet.has(course.id) ? "archived" : percent >= 100 ? "done" : "active",
      percent,
      completedAt: p?.completedAt ?? null,
      lastActivityAt: p?.lastAt?.toISOString() ?? null,
      nextLearningObjectId: openSet.has(course.id) ? (next.get(course.id) ?? null) : null,
      notes: notes.get(course.id) ?? 0,
      ...(steps.has(course.id) ? { nextStep: openSet.has(course.id) ? steps.get(course.id)! : null } : {}),
    };
  });
}

/**
 * "My courses" in one call: the courses I may learn in, split into active and done, and an archive
 * of courses I worked in (progress or notes) that are no longer open to me: archived, or my access
 * ended. Archived ones can't be opened, but their notes stay mine.
 */
export async function myCourseRoutes(app: FastifyInstance, { sql, store }: { sql: Sql; store: ObjectStore }) {
  app.get("/v1/me/courses", { preHandler: [app.authenticate] }, async (req): Promise<{ courses: MyCourse[] }> => {
    const user = req.user;
    return { courses: await withTenant(sql, { tenantId: user.tid }, (tx) => myCourses(tx, user.sub)) };
  });

  /**
   * My courses in every organisation I can enter, for the account's own start page (also without
   * an organisation). Each organisation is read with its own rights, as the person who is a member.
   */
  app.get(
    "/v1/me/learning",
    { preHandler: [app.authenticateAccount] },
    async (req): Promise<{ organisations: MyLearningOrganisation[] }> => {
      const accountId = await accountIdOf(sql, req.user);
      const account = accountId ? await loadAccount(sql, accountId) : null;
      const all = account ? await enterable(sql, account) : [];
      const organisations: MyLearningOrganisation[] = [];
      for (const m of all) {
        const entry = await withTenant(sql, { tenantId: m.tenantId, userId: m.id }, async (tx) => {
          const live = await tx<MyLiveRegistration[]>`
          select s.id, s.title, s.scheduled_start, s.status from live_registrations r join live_sessions s on s.id = r.session_id
          where r.user_id = ${m.id} and r.status = 'active' and s.status in ('scheduled', 'live')
          order by s.scheduled_start
        `;
          const mentoring = await tx<MyMentoringSummary[]>`
          select w.id, w.title, u.name as mentor,
            (select sum(p.sessions_total - p.sessions_used)::int from mentoring_purchases p
             where p.workspace_id = w.id and p.status = 'active' and (p.valid_until is null or p.valid_until > now())) as sessions_left
          from mentoring_workspaces w join users u on u.id = w.mentor_id
          where w.mentee_id = ${m.id} and w.status = 'active'
          order by w.updated_at desc
        `;
          const [badges] = await tx<
            { n: number }[]
          >`select count(*)::int as n from badges where user_id = ${m.id} and revoked_at is null`;
          const [me] = await tx<
            { consent: boolean }[]
          >`select contact_consent_at is not null as consent from users where id = ${m.id}`;
          return {
            courses: await myCourses(tx, m.id),
            live: live.map((s) => ({ ...s, scheduledStart: new Date(s.scheduledStart).toISOString() })),
            mentoring: [...mentoring],
            certificates: badges?.n ?? 0,
            contactConsent: me?.consent ?? false,
          };
        });
        organisations.push({ slug: m.tenantSlug, name: m.tenantName, current: m.tenantId === req.user.tid, ...entry });
      }
      return { organisations };
    },
  );

  /** A learner agrees to (or withdraws) emails about an organisation's offers (ADR 0023). */
  app.put("/v1/me/contact-consent", { preHandler: [app.authenticateAccount] }, async (req) => {
    const body = parseBody(ContactConsentRequest, req.body);
    const accountId = await accountIdOf(sql, req.user);
    const all = accountId ? await memberships(sql, accountId) : [];
    const m = body.organisation
      ? all.find((x) => x.tenantSlug === body.organisation)
      : all.find((x) => x.tenantId === req.user.tid);
    if (!m) throw notFound("organisation");
    // A consent with its record (ADR 0293): given only by the person, to the text they were shown.
    if (body.consent) requireOwnSession(req.user);
    await setConsent(
      { sql, store },
      { tenantId: m.tenantId, userId: m.id, roles: m.roles },
      "organisation_offers",
      body.consent,
      { version: body.version, locale: body.locale, via: "learning" },
    );
    await withTenant(sql, { tenantId: m.tenantId }, (tx) =>
      audit(tx, {
        tenantId: m.tenantId,
        actorId: m.id,
        action: body.consent ? "learner.contact_consent_given" : "learner.contact_consent_withdrawn",
        target: `user:${m.id}`,
      }),
    );
    return { consent: body.consent };
  });
}

/** Where to continue in the open courses that have deep dives or choices (ADR 0559); others aren't in the map. */
async function nextSteps(tx: Tx, courseIds: string[], userId: string): Promise<Map<string, CourseNextStep | null>> {
  if (!courseIds.length) return new Map();
  const branched = await tx<{ courseId: string }[]>`
    select distinct course_id from course_branch_points where course_id in ${tx(courseIds)}`;
  const out = new Map<string, CourseNextStep | null>();
  for (const { courseId } of branched) out.set(courseId, await nextStepIn(tx, courseId, userId));
  return out;
}
