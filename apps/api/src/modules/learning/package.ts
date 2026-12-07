/**
 * The offline course package (ADR 0345): one call, page by page, gives the learning app what a
 * course needs on the device, built from the learner's own routes as the caller, so every access
 * rule of those routes applies unchanged: the course with its lessons (quiz answers removed), the
 * linked presentations, diagrams, whiteboards and videos (transcript, captions), the person's
 * progress, and signed, short-lived links for the files to download (course files, video streams).
 * Content that only plays on the portal (SCORM, cmi5, LTI, labs, live sessions) is named, not packed.
 */
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { CoursePackagePage, CoursePackageDownload, CoursePackageLesson } from "@academy/contracts";
import type { Config } from "../../config.js";
import { HttpError, notFound } from "../../errors.js";

/** A page stays under this many characters of JSON, so it fits an MCP tool result (200,000). */
export const PAGE_CHARS = 150_000;
/** A lesson whose linked content alone is larger than this is packed without it, with the route to read it. */
const LESSON_CHARS = 120_000;
const MAX_LESSONS = 1000;

/** Lesson types the app can show without the portal. */
const OFFLINE_TYPES = new Set([
  "reading",
  "quiz",
  "video",
  "presentation",
  "whiteboard",
  "diagram",
  "assignment",
  "policy",
  "live_recording",
]);
const ONLINE_ONLY: Record<string, string> = {
  scorm: "SCORM content plays in the portal",
  external: "external content (cmi5, LTI, packages) plays in the portal",
  lab: "the lab runs on our servers",
  session: "a live session takes place online",
};

const Query = z.object({
  cursor: z.coerce.number().int().min(0).max(MAX_LESSONS).default(0),
  since: z.string().max(64).optional(),
  /** "1": the lessons of deep dives and ways too, after the main path (ADR 0559); older apps don't ask for them. */
  branches: z
    .enum(["0", "1"])
    .default("0")
    .transform((v) => v === "1"),
});

interface OutlineLesson {
  id: string;
  title: string;
  type: string;
  content: Record<string, unknown>;
  [key: string]: unknown;
}

interface CourseOutline {
  id: string;
  title: string;
  modules: { id: string; title: string; learningObjects: OutlineLesson[] }[];
  branchPoints?: { id: string; ways: { id: string; learningObjects: OutlineLesson[] }[] }[];
  [key: string]: unknown;
}

/** The outline of lessons: without their content (it comes page by page), with whether the app can show them. */
const outlineOf = (los: OutlineLesson[]) =>
  los.map(({ content: _content, ...lo }) => ({ ...lo, offline: OFFLINE_TYPES.has(lo.type) }));

/** The course on the first page: modules and the ways of its deep dives and choices without lesson content. */
const outlineCourse = (course: CourseOutline) => ({
  ...course,
  modules: course.modules.map((m) => ({ ...m, learningObjects: outlineOf(m.learningObjects) })),
  ...(course.branchPoints
    ? {
        branchPoints: course.branchPoints.map((p) => ({
          ...p,
          ways: p.ways.map((w) => ({ ...w, learningObjects: outlineOf(w.learningObjects) })),
        })),
      }
    : {}),
});

/** The lessons to pack in order: the main path, then – when asked for – the lessons of deep dives and ways. */
const lessonsToPack = (course: CourseOutline, branches: boolean) => [
  ...course.modules.flatMap((m) => m.learningObjects.map((lo) => ({ moduleId: m.id, lo }) as PackItem)),
  ...(branches
    ? (course.branchPoints ?? []).flatMap((p) =>
        p.ways.flatMap((w) =>
          w.learningObjects.map((lo) => ({ moduleId: w.id, lo, wayId: w.id, branchPointId: p.id }) as PackItem),
        ),
      )
    : []),
];

/** The version of what the course says; with the lessons of deep dives and ways another package (ADR 0559). */
const etagOf = (course: CourseOutline, branches: boolean) =>
  createHash("sha256")
    .update(JSON.stringify(course) + (branches ? "|branches" : ""))
    .digest("hex")
    .slice(0, 32);

const lessonOf = ({ moduleId, lo, wayId, branchPointId }: PackItem): CoursePackageLesson => ({
  moduleId,
  learningObject: lo,
  ...(wayId ? { wayId, branchPointId } : {}),
});

interface PackItem {
  moduleId: string;
  lo: OutlineLesson;
  wayId?: string;
  branchPointId?: string;
}

const linkOf: Record<
  string,
  { field: string; path: (id: string) => string; key: "video" | "presentation" | "diagram" | "whiteboard" }
> = {
  video: { field: "videoAssetId", path: (id) => `/v1/videos/${id}`, key: "video" },
  live_recording: { field: "videoAssetId", path: (id) => `/v1/videos/${id}`, key: "video" },
  presentation: { field: "presentationId", path: (id) => `/v1/presentations/${id}`, key: "presentation" },
  diagram: { field: "diagramId", path: (id) => `/v1/diagrams/${id}`, key: "diagram" },
  whiteboard: { field: "whiteboardId", path: (id) => `/v1/whiteboards/${id}`, key: "whiteboard" },
};

const chars = (value: unknown) => JSON.stringify(value).length;

/** Reads one of the learner's routes as the caller; null where it is not found or not theirs. */
type Read = <T>(url: string) => Promise<T | null>;

/** A page while it is being packed: its lessons so far, and the course, progress and path on the first one. */
type PageSoFar = Omit<CoursePackagePage, "lessons" | "downloads" | "nextCursor"> & { lessons: CoursePackageLesson[] };

/** What packing a page works with: the reader, the page's downloads so far, and making links absolute. */
type PackWork = { read: Read; downloads: CoursePackageDownload[]; absolute: (url: string) => string };

/** Fills the first page: the outline, the person's progress and path, and the course's files to download. */
async function firstPage(id: string, course: CourseOutline, page: PageSoFar, { read, downloads, absolute }: PackWork) {
  const [progress, path, files] = await Promise.all([
    read<unknown>(`/v1/courses/${id}/progress`),
    read<unknown>(`/v1/courses/${id}/path`),
    read<{ files: { id: string; name: string; sizeBytes: number; url: string }[] }>(`/v1/courses/${id}/files`),
  ]);
  page.course = outlineCourse(course);
  page.progress = progress;
  page.path = path;
  for (const f of files?.files ?? [])
    downloads.push({ kind: "course_file", id: f.id, name: f.name, bytes: f.sizeBytes, url: absolute(f.url) });
}

/**
 * Adds what a lesson shows (a video, presentation, diagram or whiteboard) to it, with a video's stream and
 * thumbnail to download; content too large for a page is named by its route instead.
 */
async function linkLesson(lesson: CoursePackageLesson, lo: OutlineLesson, { read, downloads, absolute }: PackWork) {
  const link = linkOf[lo.type];
  const linkedId = link ? lo.content[link.field] : undefined;
  if (link && typeof linkedId === "string") {
    const linked = await read<Record<string, unknown>>(link.path(linkedId));
    const item = linked?.[link.key] ?? linked;
    if (item && chars(item) <= LESSON_CHARS) {
      lesson.linked = { [link.key]: item };
      if (link.key === "video") {
        const v = item as { id: string; playbackUrl?: string | null; thumbnailUrl?: string | null };
        if (v.playbackUrl) downloads.push({ kind: "video_stream", id: v.id, url: absolute(v.playbackUrl) });
        if (v.thumbnailUrl) downloads.push({ kind: "thumbnail", id: v.id, url: absolute(v.thumbnailUrl) });
      }
    } else if (item) {
      lesson.linkedTooLarge = { [link.key]: absolute(link.path(linkedId)) };
    }
  }
}

/** The offline course package of a course, page by page, read through the learner's own routes. */
export async function coursePackageRoutes(app: FastifyInstance, { config }: { config: Config }) {
  const api = config.cell.apiUrl.replace(/\/+$/, "");
  const absolute = (url: string) => (url.startsWith("/") ? `${api}${url}` : url);

  /**
   * Reads a route as the caller. A session of an agent or the app (access token) is passed on as a
   * short session of the same person with the same limits, as the MCP server does; a browser
   * session as it is.
   */
  async function reader(req: FastifyRequest) {
    const u = req.user;
    // The web app's handle stands for a cookie this inner request doesn't carry (ADR 0371): the token itself goes on.
    const sent = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "")?.[1] ?? "";
    const session = u.via === "access_token" ? null : await app.sessionToken(req, sent);
    const authorization =
      u.via === "access_token"
        ? `Bearer ${app.jwt.sign({ sub: u.sub, tid: u.tid, roles: u.roles, name: u.name, email: u.email, cid: u.cid, via: "access_token", ...(u.kind ? { kind: u.kind } : {}), ...(u.acc ? { acc: u.acc } : {}), ...(u.ro ? { ro: true } : {}), ...(u.scp ? { scp: u.scp } : {}), ...(u.oc ? { oc: u.oc } : {}), ...(u.dev ? { dev: u.dev } : {}) }, { expiresIn: "5m" })}`
        : `Bearer ${session ?? ""}`;
    return async <T>(url: string): Promise<T | null> => {
      const res = await app.inject({ method: "GET", url, headers: { authorization } });
      if (res.statusCode === 404 || res.statusCode === 403) return null;
      if (res.statusCode >= 400)
        throw new HttpError(
          502,
          "package_part_failed",
          `a part of the package could not be read (${url}: ${res.statusCode})`,
        );
      return res.json() as T;
    };
  }

  app.get("/v1/courses/:id/package", { preHandler: [app.authenticate] }, async (req): Promise<CoursePackagePage> => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const { cursor, since, branches } = Query.parse(req.query);
    const read = await reader(req);

    const found = await read<{ course: CourseOutline }>(`/v1/courses/${id}`);
    if (!found) throw notFound("course");
    const course = found.course;
    // The version of what the course says; linked items carry their own dates.
    const etag = etagOf(course, branches);
    if (since && since === etag)
      return { courseId: id, etag, unchanged: true, lessons: [], downloads: [], nextCursor: null };

    const flat = lessonsToPack(course, branches);
    if (flat.length > MAX_LESSONS)
      throw new HttpError(422, "course_too_large", `courses with more than ${MAX_LESSONS} lessons are not packed`);
    if (cursor > flat.length) throw new HttpError(400, "invalid_cursor", "the cursor is past the course's last lesson");

    const downloads: CoursePackageDownload[] = [];
    const page: PageSoFar = {
      courseId: id,
      etag,
      lessons: [],
    };

    const work: PackWork = { read, downloads, absolute };

    if (cursor === 0) {
      // The first page: the outline (lessons without content), the person's progress and path, the course's files.
      await firstPage(id, course, page, work);
    }

    let used = chars(page) + chars(downloads);
    let next = cursor;
    while (next < flat.length) {
      const lesson = lessonOf(flat[next]!);
      const lo = lesson.learningObject as OutlineLesson;
      if (!OFFLINE_TYPES.has(lo.type)) {
        lesson.onlineOnly = ONLINE_ONLY[lo.type] ?? "this lesson plays in the portal";
      } else {
        await linkLesson(lesson, lo, work);
      }
      const size = chars(lesson);
      // Always at least one lesson per page, so the app moves on.
      if (next > cursor && used + size > PAGE_CHARS) break;
      page.lessons.push(lesson);
      used += size;
      next++;
    }
    return { ...page, downloads, nextCursor: next < flat.length ? next : null };
  });
}
