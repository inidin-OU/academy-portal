/**
 * A course's way out (ADR 0566): deactivated (a pause), archived, deleted. The states live on the course row
 * (migration 0559): `deactivated_at`, `status = 'archived'` with `archive_reason`, `trashed_at` (the trash hides it
 * from the application role). These helpers run in the caller's `withTenant` transaction, so row security keeps every
 * statement inside the caller's organisation: another organisation's course is simply not found.
 */
import type { FastifyRequest } from "fastify";
import { can } from "../../auth/plugin.js";
import type { CourseRemoval, CourseRemovalBlocker } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { toSummary, type CourseRow } from "./repo.js";

const deactivated = () =>
  new HttpError(409, "course_deactivated", "this course is deactivated: reactivate it before you let new people in");

/**
 * The course's status before letting someone new in (assigning it to a class or people, a required training, an
 * enrolment through the integration API): 409 when it is paused. A missing or archived course stays the caller's
 * own answer (its 404), as before.
 */
export async function statusForNew(tx: Tx, courseId: string): Promise<{ status: string } | undefined> {
  const [c] = await tx<{ status: string; deactivated: boolean }[]>`
    select status, deactivated_at is not null as deactivated from courses where id = ${courseId}`;
  if (c?.deactivated && c.status !== "archived") throw deactivated();
  return c;
}

/** As statusForNew, for callers without a status check of their own: 404 when missing or archived. */
export async function requireOpenCourse(tx: Tx, courseId: string): Promise<void> {
  const c = await statusForNew(tx, courseId);
  if (!c || c.status === "archived") throw notFound("course");
}

/** Whether this person may come into the course now: it isn't paused, or they are in it already (enrolled, started). */
export async function openForPerson(tx: Tx, courseId: string, userId: string): Promise<boolean> {
  const [r] = await tx<{ open: boolean }[]>`
    select c.deactivated_at is null
      or exists (select 1 from course_enrollments e where e.course_id = c.id and e.user_id = ${userId} and e.status = 'active')
      or course_started(c.id, ${userId}) as open
    from courses c where c.id = ${courseId}`;
  return !!r?.open;
}

/** Who changes a course's state: the person, and whether they run the organisation (owner's decision, 04.12.). */
export interface Remover {
  userId: string;
  /** Runs the organisation (`manageOrg`, not paused for a missing second step): every course of it. */
  admin: boolean;
}

/** The caller as a remover: an administrator only while their duties aren't paused for a missing second step. */
export const removerOf = (req: FastifyRequest): Remover => ({
  userId: req.user.sub,
  admin: can({ roles: req.pausedRoles ?? req.user.roles }, "manageOrg"),
});

/**
 * The course, locked for a change of its state, if this person may deactivate, archive or delete it (the owner's
 * decision of 04.12.2026): the organisation's administrators every course of the organisation, a trainer only their
 * own (made by them, or made on request for them, ADR 0161). Another trainer's course: 403. A person's own course is
 * not found for other trainers; a course an account ordered for itself (`owner_account_id`, ADR 0251) is that
 * account's and never found here. Another organisation's course is not found (row security).
 */
export async function editableCourse(tx: Tx, courseId: string, who: Remover): Promise<CourseRow & LifecycleCols> {
  const [c] = await tx<(CourseRow & LifecycleCols)[]>`select * from courses where id = ${courseId} for update`;
  if (!c || c.ownerAccountId) throw notFound("course");
  if (who.admin || c.ownerUserId === who.userId || (!c.ownerUserId && c.createdBy === who.userId)) return c;
  if (c.ownerUserId) throw notFound("course");
  throw new HttpError(403, "not_your_course", "only its author or an administrator of the organisation may do this");
}

/** The courses this person may deactivate, archive or delete (see editableCourse), as a condition on `courses`. */
export const removableBy = (tx: Tx, who: Remover) =>
  who.admin
    ? tx`owner_account_id is null`
    : tx`owner_account_id is null and (owner_user_id = ${who.userId} or (owner_user_id is null and created_by = ${who.userId}))`;

/** The course row's owner and way-out columns that the lifecycle checks read beside `CourseRow`. */
export interface LifecycleCols {
  ownerUserId: string | null;
  ownerAccountId: string | null;
  createdBy: string;
  deactivatedAt: Date | null;
  archiveReason: "author" | "moderation" | null;
}

/** What keeps the course from being archived or deleted now, with names to show (ADR 0566). */
export async function blockersOf(tx: Tx, courseId: string): Promise<CourseRemovalBlocker[]> {
  const names = async (q: Promise<{ name: string }[]>) => [...new Set((await q).map((r) => r.name))].slice(0, 20);
  const out: CourseRemovalBlocker[] = [];
  const add = (kind: CourseRemovalBlocker["kind"], list: string[], deleteOnly = false) => {
    if (list.length) out.push({ kind, names: list, deleteOnly });
  };
  // A team must still take it: the required training ends first (its records stay either way).
  add(
    "training",
    await names(tx<{ name: string }[]>`
      select t.name from training_requirements r join teams t on t.id = r.team_id
      where r.course_id = ${courseId} and r.archived_at is null order by t.name`),
  );
  // A programme that isn't archived holds it in a block (ADR 0042).
  add(
    "program",
    await names(tx<{ name: string }[]>`
      select p.title as name from program_courses pc join program_blocks b on b.id = pc.block_id join courses p on p.id = b.program_id
      where pc.course_id = ${courseId} and p.id <> ${courseId} and p.status <> 'archived' order by p.title`),
  );
  // Another course shows it as a way (ADR 0559): its learners would lose that way.
  add(
    "linked",
    await names(tx<{ name: string }[]>`
      select c.title as name from course_modules m join courses c on c.id = m.course_id
      where m.linked_course_id = ${courseId} and m.course_id <> ${courseId} and c.status <> 'archived' order by c.title`),
  );
  // An offer of the marketplace that isn't archived sells it.
  add(
    "offer",
    await names(tx<{ name: string }[]>`
      select coalesce(o.snapshot ->> 'title', '') as name from course_offer_courses oc join course_offers o on o.id = oc.offer_id
      where oc.course_id = ${courseId} and o.status <> 'archived' order by 1`),
  );
  // Its live sessions: without the course they would be open to every member (deleting only).
  add(
    "live",
    await names(
      tx<{ name: string }[]>`select title as name from live_sessions where course_id = ${courseId} order by title`,
    ),
    true,
  );
  // A purchase not paid yet would find no course when the payment comes.
  const [pending] = await tx<{ n: number }[]>`
    select count(*)::int as n from orders where course_id = ${courseId} and status = 'pending'`;
  if (pending?.n) out.push({ kind: "pending_order", names: [], deleteOnly: true });
  return out;
}

/** 409 with the blockers when any of them stops this action. */
export function refuseBlocked(blockers: CourseRemovalBlocker[], action: "archive" | "delete"): void {
  const stopping = blockers.filter((b) => action === "delete" || !b.deleteOnly);
  if (stopping.length)
    throw new HttpError(
      409,
      "course_in_use",
      action === "archive"
        ? "this course is still in use: end what holds it first"
        : "this course is still in use: end what holds it before deleting it",
      { blockers: stopping },
    );
}

/** What deleting the course takes along and what stays, for the confirmation (ADR 0566). */
export async function removalOf(tx: Tx, c: CourseRow & LifecycleCols): Promise<CourseRemoval> {
  const [n] = await tx<
    {
      lessons: number;
      files: number;
      pictures: number;
      learners: number;
      classes: number;
      versions: number;
      trainingRecords: number;
      badges: number;
      orders: number;
    }[]
  >`
    select
      (select count(*)::int from learning_objects lo join course_modules m on m.id = lo.module_id where m.course_id = ${c.id}) as lessons,
      (select count(*)::int from course_files where course_id = ${c.id}) as files,
      (select count(*)::int from lesson_pictures where course_id = ${c.id}) as pictures,
      (select count(*)::int from (
        select user_id from course_enrollments where course_id = ${c.id}
        union select p.user_id from lo_progress p join learning_objects lo on lo.id = p.learning_object_id
          join course_modules m on m.id = lo.module_id where m.course_id = ${c.id}) x) as learners,
      (select count(distinct class_id)::int from course_class_assignments where course_id = ${c.id}) as classes,
      (select count(*)::int from course_versions where course_id = ${c.id}) as versions,
      (select count(*)::int from training_records r join training_requirements q on q.id = r.requirement_id where q.course_id = ${c.id}) as training_records,
      (select count(*)::int from badges where course_id = ${c.id}) as badges,
      (select count(*)::int from orders where course_id = ${c.id}) as orders`;
  return {
    course: toSummary(c),
    restorable: c.status === "archived" && c.archiveReason === "author",
    goes: {
      lessons: n!.lessons,
      files: n!.files,
      pictures: n!.pictures,
      learners: n!.learners,
      classes: n!.classes,
      versions: n!.versions,
    },
    stays: { trainingRecords: n!.trainingRecords, badges: n!.badges, orders: n!.orders },
    blockers: await blockersOf(tx, c.id),
  };
}
