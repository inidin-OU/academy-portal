/** People an LMS made: what their session may reach, and the limits of what it may use. */
import type { FastifyRequest } from "fastify";
import type { LmsGuestFunctions } from "@academy/contracts";
import type { Redis } from "ioredis";
import type { Claims } from "./plugin.js";
import { withTenant, type Sql } from "../db/client.js";
import { HttpError } from "../errors.js";

/**
 * People an LMS made through a cmi5 or LTI launch: their session is for what they launched. Nothing that outlasts it is made for
 * them: no access token, no agent's consent, no paired device. They have no platform account; a
 * person who has one signs in with it.
 */
export async function isLmsGuest(sql: Sql, user: Claims): Promise<boolean> {
  if (user.lms) return true;
  if (!user.tid || user.acc) return false;
  const [row] = await withTenant(
    sql,
    { tenantId: user.tid },
    (tx) => tx<{ guest: boolean }[]>`
    select exists (select 1 from cmi5_actors where user_id = ${user.sub}) or exists (select 1 from lti_users where user_id = ${user.sub}) as guest
  `,
  );
  return row?.guest ?? false;
}

/** Refuses when the session belongs to a person an LMS made. */
export async function refuseLmsGuest(sql: Sql, user: Claims, what: string): Promise<void> {
  if (await isLmsGuest(sql, user)) {
    throw new HttpError(
      403,
      "lms_guest",
      `a sign-in from a learning platform can't ${what}; sign in with an Academy account for that`,
    );
  }
}

/**
 * What a session from a foreign LMS may reach: its own person, the
 * course it launched and that course's lessons, nothing else. `course`: the route's `:id` is the
 * course; `lesson`: a lesson of it; `content`: something a lesson of it shows (a presentation, a
 * diagram, a whiteboard, a video); `picker`: an LMS instructor choosing a course to link. Every route
 * not listed answers 403 lms_guest; test/lms-guest-routes.test.ts keeps the list to routes that exist.
 */
export const LMS_GUEST_ROUTES: Record<
  string,
  "self" | "course" | "lesson" | "content" | "picker" | "tutor" | "readAloud"
> = {
  "GET /v1/me": "self",
  "PATCH /v1/me": "self",
  "GET /v1/me/account": "self",
  "GET /v1/me/features": "self",
  "GET /v1/me/branding": "self",
  "GET /v1/me/privacy-choices": "self",
  "PUT /v1/me/privacy-choices/embeds/:provider": "self",
  "POST /v1/me/privacy-choices/notices/:notice": "self",
  "POST /v1/auth/cookie-session": "self",
  "DELETE /v1/auth/cookie-session/:slot": "self",
  "POST /v1/media-session": "self",
  "POST /v1/media-passes": "self",
  "GET /v1/xapi/statements": "self",
  "POST /v1/cmi5/sessions/:id/terminate": "self",
  "POST /v1/lms/link-code": "self",
  "GET /v1/courses/:id": "course",
  "GET /v1/courses/:id/progress": "course",
  "PUT /v1/learning-objects/:id/progress": "lesson",
  "PUT /v1/learning-objects/:id/watch": "lesson",
  "POST /v1/learning-objects/:id/attempts": "lesson",
  "POST /v1/learning-objects/:id/attempts/start": "lesson",
  "POST /v1/learning-objects/:id/checkpoints/:checkpointId/answer": "lesson",
  "POST /v1/learning-objects/:id/acknowledge": "lesson",
  "GET /v1/learning-objects/:id/acknowledgements": "lesson",
  "POST /v1/learning-objects/:id/scorm/launch": "lesson",
  "GET /v1/learning-objects/:id/scorm/attempts": "lesson",
  "POST /v1/learning-objects/:id/external/package/launch": "lesson",
  "GET /v1/presentations/:id": "content",
  "GET /v1/diagrams/:id": "content",
  "GET /v1/diagrams/:id/files/:fileId": "content",
  "GET /v1/whiteboards/:id": "content",
  "GET /v1/videos/:id": "content",
  "GET /v1/courses": "picker",
  "POST /v1/lti/deep-link/respond": "picker",
  // Opened per course (ADR 0429, point 6): the AI tutor of that course only, and reading aloud.
  "POST /v1/mentor/conversations": "tutor",
  "GET /v1/mentor/conversations": "tutor",
  "GET /v1/mentor/conversations/:id": "tutor",
  "POST /v1/mentor/conversations/:id/messages": "tutor",
  "POST /v1/mentor/conversations/:id/voice/stop": "tutor",
  "POST /v1/mentor/messages/:id/feedback": "tutor",
  "POST /v1/mentor/speech": "readAloud",
  "GET /v1/me/read-aloud": "readAloud",
  "POST /v1/me/read-aloud": "readAloud",
};

/** What the course opens for its guests (no row: nothing). */
export async function lmsGuestFunctions(sql: Sql, tenantId: string, courseId: string): Promise<LmsGuestFunctions> {
  const [row] = await withTenant(
    sql,
    { tenantId },
    (tx) => tx<LmsGuestFunctions[]>`
    select tutor, read_aloud from lms_guest_functions where course_id = ${courseId}`,
  );
  return row ?? { tutor: false, readAloud: false };
}

/** The limits per guest launch (ADR 0429, point 7); the console may change them (`platform_settings.lmsGuestLimits`). */
export const LMS_GUEST_LIMITS = { aiRequests: 50, voiceMinutes: 15 };
/** Characters read aloud per second of speech, for the voice limit. */
const SPOKEN_CHARS_PER_SECOND = 15;

async function guestLimits(sql: Sql): Promise<typeof LMS_GUEST_LIMITS> {
  const [row] = await sql<
    { value: Partial<typeof LMS_GUEST_LIMITS> | null }[]
  >`select value from platform_settings where key = 'lmsGuestLimits'`;
  const v = row?.value ?? {};
  const n = (x: unknown, d: number) => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 10_000 ? x : d);
  return {
    aiRequests: n(v.aiRequests, LMS_GUEST_LIMITS.aiRequests),
    voiceMinutes: n(v.voiceMinutes, LMS_GUEST_LIMITS.voiceMinutes),
  };
}

/**
 * Counts a guest's AI request or spoken text against the limit of their launch; refuses past it
 * (429 lms_guest_limit). A launch is one guest session: the person, the course and when it was
 * signed (ADR 0429, point 7; it used to count per person over every course).
 * The cookie keeps the token as it was signed, so a launch keeps its counter. A guest lives a day
 * at most, so the counters do too. Others pass.
 */
export async function admitLmsGuest(
  sql: Sql,
  redis: Redis,
  user: Claims,
  kind: "ai" | "voice",
  text = "",
): Promise<void> {
  if (!user.lms) return;
  const limits = await guestLimits(sql);
  const launch = `${user.lms.course ?? "picker"}:${(user as Claims & { iat?: number }).iat ?? 0}`;
  const key = `lms-guest:${kind}:${user.sub}:${launch}`;
  const amount = kind === "ai" ? 1 : Math.max(1, text.length);
  const used = await redis.incrby(key, amount);
  if (used === amount) await redis.expire(key, 86_400);
  const limit = kind === "ai" ? limits.aiRequests : limits.voiceMinutes * 60 * SPOKEN_CHARS_PER_SECOND;
  if (used > limit) {
    throw new HttpError(
      429,
      "lms_guest_limit",
      kind === "ai"
        ? "this course's AI questions from a learning platform are used up for now"
        : "this course's reading aloud from a learning platform is used up for now",
    );
  }
}

/** Whether the session's route is one its LMS scope opens (the check for auth/plugin.ts). */
export function lmsGuestAllows(sql: Sql): (req: FastifyRequest) => Promise<boolean> {
  return async (req) => {
    const scope = req.user.lms;
    if (!scope) return true;
    const kind = LMS_GUEST_ROUTES[`${req.method} ${req.routeOptions.url ?? ""}`];
    if (!kind) return false;
    if (kind === "self") return true;
    if (kind === "picker") return scope.picker === true;
    const course = scope.course;
    if (kind === "tutor" || kind === "readAloud") {
      if (!course) return false;
      const open = await lmsGuestFunctions(sql, req.user.tid, course);
      if (!(kind === "tutor" ? open.tutor : open.readAloud)) return false;
      // A new conversation is about the launched course, nothing else (no planning, no knowledge).
      if (req.method === "POST" && req.routeOptions.url === "/v1/mentor/conversations") {
        const body = (req.body ?? {}) as { courseId?: unknown; scope?: unknown };
        return body.courseId === course && (body.scope === undefined || body.scope === "courses");
      }
      return true;
    }
    return lmsCourseAllows(sql, req, kind, course);
  };
}

/** A route whose `:id` is the launched course, one of its lessons, or something a lesson of it shows. */
async function lmsCourseAllows(
  sql: Sql,
  req: FastifyRequest,
  kind: "course" | "lesson" | "content",
  course: string | undefined,
): Promise<boolean> {
  const id = (req.params as { id?: string } | undefined)?.id;
  if (!course || !id || !/^[0-9a-f-]{36}$/i.test(id)) return false;
  if (kind === "course") return id === course;
  const [row] = await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
    kind === "lesson"
      ? tx<{ ok: boolean }[]>`
            select ${id}::uuid in (select course_lesson_ids(${course})) as ok`
      : tx<{ ok: boolean }[]>`
            select exists (select 1 from learning_objects lo where lo.id in (select course_lesson_ids(${course}))
                           and position(${id.toLowerCase()} in lower(lo.content::text)) > 0) as ok`,
  );
  return row?.ok ?? false;
}
