import {
  legalLinkOf,
  webhookEventTypes,
  type PrivacyOrganisationRef,
  type SharedLearningData,
} from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import { withTenant } from "../../db/client.js";
import { isListed, legalOf, onWebsite } from "../organisation/repo.js";

/** The organisation with its privacy notice as stored under Legal texts (ADR 0250), or null for none. */
export async function organisationRef(sql: Sql, tenantId: string): Promise<PrivacyOrganisationRef | null> {
  return (await organisationWithNotice(sql, tenantId))?.ref ?? null;
}

/** organisationRef, with the notice's own text when the organisation wrote it in the portal (ADR 0350). */
export async function organisationWithNotice(
  sql: Sql,
  tenantId: string,
): Promise<{ ref: PrivacyOrganisationRef; html: string | null } | null> {
  const [row] = await withTenant(
    sql,
    { tenantId },
    (tx) => tx<
      {
        name: string;
        slug: string;
        audience: PrivacyOrganisationRef["audience"];
        legal: Record<string, unknown> | null;
      }[]
    >`
    select t.name, t.slug, t.audience, p.legal from tenants t left join organisation_profiles p on p.tenant_id = t.id where t.id = ${tenantId}`,
  );
  if (!row) return null;
  const privacy = legalOf(row.legal).privacy;
  return {
    ref: {
      name: row.name,
      slug: row.slug,
      privacy: privacy ? legalLinkOf(privacy) : null,
      listed: await onWebsite(sql, await isListed(sql, tenantId)),
      audience: row.audience,
    },
    html: privacy && "text" in privacy ? privacy.text.html : null,
  };
}

/**
 * Webhook events that carry a person's learning or membership to the organisation's own systems
 * (ADR 0033): free learners are not left out of them.
 */
const PERSON_EVENTS = webhookEventTypes.filter(
  (e) =>
    /^(person|enrollment|certificate)\./.test(e) ||
    e === "course.completed" ||
    e === "course.completion_revoked" ||
    e.startsWith("class.member"),
);
/** Scopes of the integration API that read learning records and certificates, free learners' included. */
const RECORD_SCOPES = ["training:read", "certificates:read"];

/** Whether the organisation passes people's learning on to its own systems: a webhook or a machine client that reads it. */
async function forwards(tx: Tx): Promise<boolean> {
  const [r] = await tx<{ on: boolean }[]>`
    select exists (select 1 from webhook_subscriptions where active and events && ${PERSON_EVENTS}::text[])
      or exists (select 1 from machine_clients where revoked_at is null and scopes && ${RECORD_SCOPES}::text[]) as on`;
  return r?.on ?? false;
}

/**
 * Whether the organisation offers mentoring (ADR 0313): an active mentor there. Mentoring it runs is
 * its own: the tasks, milestones, the workspace's title and the topics of booked appointments reach
 * it; the messages, files, goal and notes stay the two people's (ADR 0276).
 */
async function mentors(tx: Tx): Promise<boolean> {
  const [r] = await tx<{ on: boolean }[]>`
    select exists (select 1 from mentor_profiles p join users u on u.id = p.user_id
      where p.active and roles_can(u.roles, 'mentor') and u.erased_at is null and u.suspended_at is null) as on`;
  return r?.on ?? false;
}

const ordered = (found: Set<SharedLearningData>, order: readonly SharedLearningData[]) =>
  order.filter((k) => found.has(k));
const ORDER: readonly SharedLearningData[] = [
  "identity",
  "bookings",
  "progress",
  "quizzes",
  "submissions",
  "labs",
  "modules",
  "policies",
  "live",
  "class",
  "mentoring",
  "certificate",
  "rating",
  "forwarding",
];

/**
 * What the organisation receives about a learner for this course (ADR 0312), from what the course
 * holds: always name and email with when they joined and last signed in there, progress, the
 * certificate and a rating they give; the rest only where the course has it, mentoring where the
 * organisation offers it. What the platform keeps for the person's account (the AI companion, their
 * learner profile, the AI use on the platform's models, the sign-in) and what they keep to
 * themselves (notes, messages) are never part of it (ADR 0313).
 * The course must be one the caller may see (a listed course of the organisation).
 */
export async function sharedForCourse(tx: Tx, courseId: string): Promise<SharedLearningData[]> {
  const [c] = await tx<{ paid: boolean; types: string[] | null; live: boolean; inClass: boolean }[]>`
    select coalesce(c.price_cents, 0) > 0 as paid,
      (select array_agg(distinct lo.type) from learning_objects lo join course_modules m on m.id = lo.module_id where m.course_id = c.id) as types,
      exists (select 1 from live_sessions s where s.course_id = c.id) as live,
      exists (select 1 from classes k where k.course_id = c.id and k.archived_at is null) as in_class
    from courses c where c.id = ${courseId}`;
  if (!c) return [];
  const types = new Set(c.types ?? []);
  const found = new Set<SharedLearningData>(["identity", "progress", "certificate", "rating"]);
  if (c.paid) found.add("bookings");
  if (types.has("quiz")) found.add("quizzes");
  if (types.has("assignment")) found.add("submissions");
  if (types.has("lab")) found.add("labs");
  if (types.has("scorm") || types.has("external")) found.add("modules");
  if (types.has("policy")) found.add("policies");
  if (types.has("session") || c.live) found.add("live");
  if (c.inClass) found.add("class");
  if (await mentors(tx)) found.add("mentoring");
  if (await forwards(tx)) found.add("forwarding");
  return ordered(found, ORDER);
}

/** For a live session: the registration, attendance, chat and spoken captions; a paid one its booking. */
export async function sharedForEvent(tx: Tx, paid: boolean): Promise<SharedLearningData[]> {
  const found = new Set<SharedLearningData>(["identity", "live"]);
  if (paid) found.add("bookings");
  if (await mentors(tx)) found.add("mentoring");
  if (await forwards(tx)) found.add("forwarding");
  return ordered(found, ORDER);
}

/** For a class: its members see one another, its trainers what is handed in there; with its courses, progress and certificates. */
export async function sharedForClass(tx: Tx, classId: string): Promise<SharedLearningData[]> {
  const [k] = await tx<{ courses: boolean }[]>`
    select exists (select 1 from course_class_assignments a where a.class_id = k.id) or k.course_id is not null as courses
    from classes k where k.id = ${classId}`;
  if (!k) return [];
  const found = new Set<SharedLearningData>(["identity", "class"]);
  if (k.courses) for (const x of ["progress", "certificate"] as const) found.add(x);
  if (await mentors(tx)) found.add("mentoring");
  if (await forwards(tx)) found.add("forwarding");
  return ordered(found, ORDER);
}
