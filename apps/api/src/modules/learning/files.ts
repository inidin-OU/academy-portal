/** The course file routes: handouts of a course, their download links, and a learner's downloads. */
import { mayViewMedia } from "../../media/viewer.js";
import { checkStoredUpload, declaredAi } from "../../media/uploads.js";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { COURSE_FILE_MAX_BYTES, COURSE_FILE_TYPES, type CourseFile, type MyResource } from "@academy/contracts";
import { can, requirePermission, type Claims } from "../../auth/plugin.js";
import type { Config } from "../../config.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { signMediaToken, verifyMediaToken } from "../../media/tokens.js";
import { TooLargeError, type ObjectStore } from "../../storage/store.js";
import { assertMediaFits } from "../../billing/plans.js";
import { trashInOrganisation } from "../../trash/trash.js";

const IdParams = z.object({ id: z.uuid() });
const FileParams = z.object({ id: z.uuid(), fileId: z.uuid() });
/** Download links in lists work this long, like those of live-session files. */
const LINK_SECONDS = 12 * 3600;

const extOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";

/** The route options: signed-in people, and trainers. */
function fileOptions(app: FastifyInstance) {
  const authed = { preHandler: [app.authenticate] };
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  return { authed, authoring };
}

/** Handout links, a course's handouts, and who may open them; built once per registration. */
function fileHelpers(config: Config) {
  const link = (id: string, tenantId: string) =>
    `/v1/course-files/${signMediaToken(config.keys.media, id, tenantId, LINK_SECONDS, "course_file")}`;

  async function courseFiles(tx: Tx, courseId: string, tenantId: string): Promise<CourseFile[]> {
    const rows = await tx<{ id: string; name: string; sizeBytes: string; createdAt: Date; aiGenerated: boolean }[]>`
      select id, name, size_bytes, created_at, ai_generated from course_files where course_id = ${courseId} order by created_at
    `;
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      sizeBytes: Number(r.sizeBytes),
      createdAt: r.createdAt.toISOString(),
      url: link(r.id, tenantId),
      ...(r.aiGenerated ? { aiGenerated: true } : {}),
    }));
  }

  /** Trainers of the organisation, and everyone who may learn in the course. */
  async function canOpen(tx: Tx, courseId: string, user: Claims) {
    const [c] = await tx<
      { open: boolean }[]
    >`select course_access(id, ${user.sub}) as open from courses where id = ${courseId}`;
    if (!c || (!c.open && !can(user, "teach"))) throw notFound("course");
  }
  return { link, courseFiles, canOpen };
}

/** What the parts of the file routes share: the services, the route options and the helpers, built once. */
type FileContext = { sql: Sql; store: ObjectStore; config: Config } & ReturnType<typeof fileOptions> &
  ReturnType<typeof fileHelpers>;

/**
 * Course handouts (files trainers add for a course's learners), and "my downloads": every file a
 * learner has from their courses, the live sessions they took part in and their mentoring
 * workspaces, in one list. Each source keeps its own rules; this only gathers what they allow.
 */
export async function fileRoutes(
  app: FastifyInstance,
  { sql, store, config }: { sql: Sql; store: ObjectStore; config: Config },
) {
  app.addContentTypeParser(
    "application/octet-stream",
    (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
  );
  const ctx: FileContext = { sql, store, config, ...fileOptions(app), ...fileHelpers(config) };
  registerHandouts(app, ctx);
  registerHandoutLinks(app, ctx);
  registerMyResources(app, ctx);
}

/** A course's handouts: the list, and adding one. */
function registerHandouts(
  app: FastifyInstance,
  { sql, store, config, authed, authoring, courseFiles, canOpen }: FileContext,
) {
  app.get("/v1/courses/:id/files", authed, async (req): Promise<{ files: CourseFile[] }> => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await canOpen(tx, id, user);
      return { files: await courseFiles(tx, id, user.tid) };
    });
  });

  /** Adds a handout: the raw bytes, its name in the X-File-Name header. */
  app.post("/v1/courses/:id/files", { ...authoring, bodyLimit: COURSE_FILE_MAX_BYTES + 1024 }, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    let name: string;
    try {
      name = decodeURIComponent(String(req.headers["x-file-name"] ?? ""))
        .trim()
        .slice(0, 200);
    } catch {
      name = "";
    }
    if (!name || !COURSE_FILE_TYPES[extOf(name)])
      throw new HttpError(415, "unsupported_file", "this kind of file can't be added");
    if (!(req.body instanceof Readable))
      throw new HttpError(415, "unsupported_media_type", "send the file as application/octet-stream");
    const exists = await withTenant(sql, { tenantId: user.tid }, (tx) => tx`select 1 from courses where id = ${id}`);
    if (!exists.length) throw notFound("course");
    // The plan's media storage (ADR 0098): full before the upload, or full with it.
    await assertMediaFits(sql, user.tid, 0);
    const fileId = randomUUID();
    const key = `course-files/${user.tid}/${id}/${fileId}`;
    let bytes: number;
    try {
      ({ bytes } = await store.put(key, req.body, { maxBytes: COURSE_FILE_MAX_BYTES }));
    } catch (err) {
      if (err instanceof TooLargeError) throw new HttpError(413, "file_too_large", "files may be at most 100 MB");
      throw err;
    }
    try {
      await assertMediaFits(sql, user.tid, bytes);
    } catch (err) {
      await store.deletePrefix(key);
      throw err;
    }
    // Made by a model? What the uploader says, and what the file itself carries (ADR 0317).
    const checked = await checkStoredUpload({ config, store }, key, bytes, declaredAi(req.headers));
    bytes = checked.bytes;
    const file = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await tx`
        insert into course_files (id, tenant_id, course_id, name, size_bytes, storage_key, uploaded_by, ai_generated)
        values (${fileId}, ${user.tid}, ${id}, ${name}, ${bytes}, ${key}, ${user.sub}, ${checked.ai})
      `;
      return (await courseFiles(tx, id, user.tid)).find((f) => f.id === fileId)!;
    });
    return reply.status(201).send({ file });
  });
}

/** Removing a handout, and downloading one through its link. */
function registerHandoutLinks(app: FastifyInstance, { sql, store, config, authoring }: FileContext) {
  app.delete("/v1/courses/:id/files/:fileId", authoring, async (req, reply) => {
    const { id, fileId } = FileParams.parse(req.params);
    const user = req.user;
    // To the trash (ADR 0326): the file stays in the store until it is deleted for good.
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [f] = await tx<
        { name: string; uploadedBy: string | null }[]
      >`select name, uploaded_by from course_files where id = ${fileId} and course_id = ${id}`;
      if (!f) throw notFound("file");
      await trashInOrganisation(tx, {
        tenantId: user.tid,
        kind: "course_file",
        itemId: fileId,
        title: f.name,
        ownerUserId: f.uploadedBy,
        deletedBy: user.sub,
        scope: "organisation",
      });
    });
    return reply.status(204).send();
  });

  /** Downloads a handout through its link, signed in (ADR 0337: the link and the session; it expires). */
  app.get("/v1/course-files/:token", { preHandler: [app.signedInMedia] }, async (req, reply) => {
    const { token } = req.params as { token: string };
    const claims = verifyMediaToken(config.keys.media, token, "course_file");
    if (!claims) return reply.status(403).send({ error: "forbidden", message: "invalid or expired link" });
    if (!(await mayViewMedia(sql, req.mediaViewer, claims, "course_file")))
      return reply.code(403).send({ error: "forbidden", message: "this link is for people of its organisation" });
    const f = await withTenant(sql, { tenantId: claims.t, system: true }, async (tx) => {
      const [row] = await tx<
        { name: string; storageKey: string }[]
      >`select name, storage_key from course_files where id = ${claims.a}`;
      return row;
    });
    const stream = f && (await store.get(f.storageKey));
    if (!f || !stream) return reply.status(404).send({ error: "not_found", message: "not found" });
    return reply
      .header("content-type", COURSE_FILE_TYPES[extOf(f.name)] ?? "application/octet-stream")
      .header("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`)
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, max-age=3600")
      .send(stream);
  });
}

/** "My downloads": every file a learner has from their courses, live sessions and mentoring workspaces. */
function registerMyResources(app: FastifyInstance, { sql, config, authed, link }: FileContext) {
  /**
   * My downloads: handouts of the courses I may learn in, files of the live sessions I took part
   * in or registered for (unless I was removed), and files in my mentoring workspaces.
   */
  app.get("/v1/me/resources", authed, async (req): Promise<{ resources: MyResource[] }> => {
    const user = req.user;
    // The user id lets the restrictive policies of private rooms and workspaces through for members.
    const resources = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const course = await tx<
        {
          id: string;
          name: string;
          sizeBytes: string;
          createdAt: Date;
          sourceId: string;
          sourceTitle: string;
          by: string | null;
        }[]
      >`
        select f.id, f.name, f.size_bytes, f.created_at, c.id as source_id, c.title as source_title, u.name as by
        from course_files f join courses c on c.id = f.course_id left join users u on u.id = f.uploaded_by
        where c.status <> 'archived' and course_access(c.id, ${user.sub})
      `;
      const live = await tx<
        {
          id: string;
          name: string;
          sizeBytes: string;
          createdAt: Date;
          sourceId: string;
          sourceTitle: string;
          by: string | null;
        }[]
      >`
        select f.id, f.name, f.size_bytes, f.created_at, s.id as source_id, s.title as source_title, u.name as by
        from live_session_files f join live_sessions s on s.id = f.session_id left join users u on u.id = f.uploaded_by
        where (
          exists (select 1 from live_participants p where p.session_id = s.id and p.user_id = ${user.sub} and p.removed_at is null)
          or exists (select 1 from live_registrations r where r.session_id = s.id and r.user_id = ${user.sub} and r.status = 'active')
        )
      `;
      const mentoring = await tx<
        {
          id: string;
          name: string;
          sizeBytes: string;
          createdAt: Date;
          sourceId: string;
          sourceTitle: string;
          by: string | null;
        }[]
      >`
        select f.id, f.name, f.size_bytes, f.created_at, w.id as source_id, u.name as by,
               coalesce(nullif(w.title, ''), mentor.name || ' & ' || mentee.name) as source_title
        from mentoring_files f join mentoring_workspaces w on w.id = f.workspace_id
          join users mentor on mentor.id = w.mentor_id join users mentee on mentee.id = w.mentee_id
          left join users u on u.id = f.uploaded_by
        where ${user.sub} in (w.mentor_id, w.mentee_id)
      `;
      const liveLink = (id: string) =>
        `/v1/live-files/${signMediaToken(config.keys.media, id, user.tid, LINK_SECONDS, "live_file")}`;
      const row = (
        source: MyResource["source"],
        r: (typeof course)[number],
        url: string,
        signed: boolean,
      ): MyResource => ({
        id: r.id,
        name: r.name,
        sizeBytes: Number(r.sizeBytes),
        createdAt: r.createdAt.toISOString(),
        source,
        sourceId: r.sourceId,
        sourceTitle: r.sourceTitle,
        uploadedBy: r.by,
        url,
        signed,
      });
      return [
        ...course.map((r) => row("course", r, link(r.id, user.tid), true)),
        ...live.map((r) => row("live", r, liveLink(r.id), true)),
        // Workspace files open only with the member's own sign-in, never through a shareable link.
        ...mentoring.map((r) => row("mentoring", r, `/v1/mentoring/workspaces/${r.sourceId}/files/${r.id}`, false)),
      ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    });
    return { resources };
  });
}
