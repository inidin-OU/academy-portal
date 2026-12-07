/** The course audio routes: listening, the episode files, progress, downloads and organisations' versions. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { can, type CourseAudioView, type CourseAudioStyle } from "@academy/contracts";
import { accountIdOf } from "../auth/accounts.js";
import type { Claims } from "../auth/plugin.js";
import { requirePermission } from "../auth/plugin.js";
import type { Sql } from "../db/client.js";
import { withTenant } from "../db/client.js";
import { HttpError, notFound, parseBody } from "../errors.js";
import { zip } from "../interop/zip.js";
import type { ObjectStore } from "../storage/store.js";
import { estimateMs, noticeTitle, type Script } from "./course-audio.js";

const Params = z.object({ id: z.uuid() });
const StyleParams = z.object({ id: z.uuid(), style: z.enum(["read", "narrated", "dialog"]) });
const FileParams = StyleParams.extend({ position: z.coerce.number().int().min(0).max(10_000) });
const Progress = z.object({
  lessonId: z.uuid(),
  positionMs: z.number().int().min(0).max(86_400_000),
  heard: z.boolean().default(false),
});
const Request = z.object({ style: z.enum(["read", "narrated", "dialog"]) });

const FEATURE_OF: Record<CourseAudioStyle, string> = {
  read: "read_aloud",
  narrated: "audio_narrated",
  dialog: "audio_dialog",
};

/** The styles this person may hear of the course, and whether its files may be kept. */
async function access(
  sql: Sql,
  req: FastifyRequest,
  courseId: string,
  who: Claims = req.mediaViewer ?? req.user,
): Promise<{ styles: CourseAudioStyle[]; downloadable: boolean; userId: string | null; tenantId: string }> {
  const [c] = await sql<{ tenantId: string; ownerAccountId: string | null; downloadable: boolean }[]>`
      select c.tenant_id, c.owner_account_id, c.owner_account_id is not null or coalesce(c.downloads, s.downloads, false) as downloadable
      from courses c left join org_course_settings s on s.tenant_id = c.tenant_id where c.id = ${courseId}`;
  if (!c) throw notFound("course");
  const accountId = await accountIdOf(sql, who);
  let styles: CourseAudioStyle[] = [];
  if (c.ownerAccountId) {
    if (accountId !== c.ownerAccountId) throw notFound("course");
    const rows = await sql<
      { feature: string }[]
    >`select feature from course_feature_grants where course_id = ${courseId} and account_id = ${accountId} and status = 'ready'`;
    styles = (Object.keys(FEATURE_OF) as CourseAudioStyle[]).filter((s) =>
      rows.some((r) => r.feature === FEATURE_OF[s]),
    );
  } else {
    if (who.tid !== c.tenantId) throw notFound("course");
    const staff = can(who, "teach");
    const [enrolled] = await withTenant(
      sql,
      { tenantId: c.tenantId },
      (tx) =>
        tx`select 1 from course_enrollments where course_id = ${courseId} and user_id = ${who.sub} and status = 'active'`,
    );
    if (!staff && !enrolled) throw notFound("course");
    const rows = await withTenant(
      sql,
      { tenantId: c.tenantId },
      (tx) =>
        tx<
          { style: CourseAudioStyle }[]
        >`select style from course_audio_requests where course_id = ${courseId} and status = 'ready'`,
    );
    styles = rows.map((r) => r.style);
  }
  const [member] = c.ownerAccountId
    ? await sql<
        { id: string }[]
      >`select id from users where account_id = ${accountId} and tenant_id = ${c.tenantId} limit 1`
    : [{ id: who.sub }];
  return { styles, downloadable: c.downloadable, userId: member?.id ?? null, tenantId: c.tenantId };
}

/** The episodes of a course's audio version in order, with their files and scripts. */
async function items(sql: Sql, courseId: string, style: CourseAudioStyle) {
  const rows = await sql<
    {
      position: number;
      lessonId: string | null;
      title: string;
      storeKey: string | null;
      contentType: string;
      bytes: number | null;
      durationMs: number | null;
      characters: number;
      script: Script;
      checked: string;
      kind: string;
      language: string;
    }[]
  >`
      select i.position, i.learning_object_id as lesson_id, i.title, e.store_key, e.content_type, e.bytes, e.duration_ms, e.characters, e.script, e.checked,
             e.style as kind, e.language
      from course_audio_items i join audio_episodes e on e.id = i.episode_id
      where i.course_id = ${courseId} and i.style = ${style} order by i.position`;
  // The notice is titled in its own language, also where it was kept with the English title before.
  return rows.map((r) => (r.kind === "notice" ? { ...r, title: noticeTitle(r.language) } : r));
}

/** What the course audio routes share, built once per registration. */
interface AudioRoutesContext {
  sql: Sql;
  store: ObjectStore;
  /** Signed in with an account: the session or the paired learning app's token. */
  account: { preHandler: FastifyInstance["authenticateAccount"][] };
}

/**
 * Listening to a course (ADR 0438): its audio versions with their episodes, transcripts and review
 * questions, each episode's file (with ranges, for streaming and resuming), how far the person heard,
 * the whole version as files to keep, and an organisation switching one on for its course. Only who
 * may listen reaches it: the owner of a person's course with the feature ready, or at an organisation
 * someone in the course (enrolled, or its trainers) once the organisation made the version. Signed in
 * always, with the session or the paired learning app's token.
 */
export async function courseAudioRoutes(app: FastifyInstance, deps: { sql: Sql; store: ObjectStore }) {
  const { sql, store } = deps;
  const account = { preHandler: [app.authenticateAccount] };
  const ctx: AudioRoutesContext = { sql, store, account };
  registerListening(app, ctx);
  registerDownload(app, ctx);
  registerOrganisationVersions(app, ctx);
}

/** A course's audio versions, each episode's file, and how far the person heard. */
function registerListening(app: FastifyInstance, { sql, store, account }: AudioRoutesContext) {
  app.get("/v1/me/courses/:id/audio", account, async (req): Promise<CourseAudioView> => {
    const { id } = parseBody(Params, req.params);
    const a = await access(sql, req, id);
    const progress = a.userId
      ? await withTenant(
          sql,
          { tenantId: a.tenantId },
          (tx) => tx<{ lessonId: string; positionMs: number; heardAt: Date | null }[]>`
          select learning_object_id as lesson_id, position_ms, heard_at from lo_progress where user_id = ${a.userId}`,
        )
      : [];
    const byLesson = new Map(progress.map((p) => [p.lessonId, p]));
    const versions = [];
    for (const style of a.styles) {
      const list = await items(sql, id, style);
      versions.push({
        style,
        episodes: list.map((e) => ({
          position: e.position,
          lessonId: e.lessonId,
          title: e.title,
          durationMs: e.durationMs ?? estimateMs(e.characters),
          bytes: e.bytes ?? 0,
          transcript: e.script.lines
            ? e.script.lines.map((l) => ({ speaker: l.speaker, text: l.text }))
            : [{ speaker: "a" as const, text: e.script.text ?? "" }],
          questions: e.script.questions ?? [],
          readInstead: e.checked === "read_instead",
          positionMs: e.lessonId ? (byLesson.get(e.lessonId)?.positionMs ?? 0) : 0,
          heard: e.lessonId ? !!byLesson.get(e.lessonId)?.heardAt : false,
        })),
      });
    }
    return { courseId: id, downloadable: a.downloadable, aiVoices: true, versions };
  });

  /**
   * One episode's file, with ranges: a player streams it and picks up where it stopped. The learning
   * app sends its token to /v1/me/courses/…; the web app's native player can't send one and loads
   * /v1/course-audio/…, the one path of the two the media cookie goes to (ADR 0337).
   */
  const episodeFile = async (req: FastifyRequest, reply: FastifyReply) => {
    const { id, style, position } = parseBody(FileParams, req.params);
    const a = await access(sql, req, id);
    if (!a.styles.includes(style)) throw notFound("audio");
    const e = (await items(sql, id, style)).find((x) => x.position === position);
    if (!e?.storeKey) throw notFound("audio");
    // Through the store, which opens a sealed file (ADR 0448) and reads only the range asked for.
    const size = await store.size(e.storeKey);
    if (!size) throw notFound("audio");
    reply
      .header("content-type", e.contentType)
      .header("accept-ranges", "bytes")
      .header("cache-control", "private, max-age=86400");
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ""));
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start >= size || start > end) return reply.status(416).header("content-range", `bytes */${size}`).send();
      reply
        .status(206)
        .header("content-range", `bytes ${start}-${end}/${size}`)
        .header("content-length", end - start + 1);
      return reply.send(await store.get(e.storeKey, { start, end }));
    }
    reply.header("content-length", size);
    return reply.send(await store.get(e.storeKey));
  };
  app.get("/v1/me/courses/:id/audio/:style/:position", { preHandler: [app.signedInMedia] }, episodeFile);
  app.get("/v1/course-audio/:id/:style/:position", { preHandler: [app.signedInMedia] }, episodeFile);

  /**
   * How far the person heard a lesson's episode (ADR 0438): the position to resume from, and, at its
   * end, the lesson heard. A reading lesson heard counts as done, like one read.
   */
  app.put("/v1/me/courses/:id/audio/progress", account, async (req) => {
    const { id } = parseBody(Params, req.params);
    const body = parseBody(Progress, req.body);
    const a = await access(sql, req, id);
    if (!a.styles.length || !a.userId) throw notFound("audio");
    const [lesson] = await sql` -- every lesson: any reading lesson of the course may be heard (ADR 0559)
      select 1 from learning_objects lo join course_modules m on m.id = lo.module_id where lo.id = ${body.lessonId} and m.course_id = ${id} and lo.type = 'reading'`;
    if (!lesson) throw notFound("lesson");
    await withTenant(
      sql,
      { tenantId: a.tenantId },
      (tx) => tx`
      insert into lo_progress (tenant_id, user_id, learning_object_id, status, position_ms, completed_at, heard_at, updated_at)
      values (${a.tenantId}, ${a.userId}, ${body.lessonId}, ${body.heard ? "completed" : "in_progress"}, ${body.positionMs},
              ${body.heard ? new Date() : null}, ${body.heard ? new Date() : null}, now())
      on conflict (user_id, learning_object_id) do update set
        position_ms = excluded.position_ms,
        heard_at = coalesce(lo_progress.heard_at, excluded.heard_at),
        status = case when excluded.status = 'completed' then 'completed' else lo_progress.status end,
        completed_at = coalesce(lo_progress.completed_at, excluded.completed_at),
        updated_at = now()`,
    );
    return { saved: true };
  });
}

/** The whole version as files to keep. */
function registerDownload(app: FastifyInstance, { sql, store, account }: AudioRoutesContext) {
  /** The whole version as files to keep (numbered MP3s and the transcript), where the course may be downloaded. */
  app.get("/v1/me/courses/:id/audio/:style/download", account, async (req, reply) => {
    const { id, style } = parseBody(StyleParams, req.params);
    const a = await access(sql, req, id);
    if (!a.styles.includes(style)) throw notFound("audio");
    if (!a.downloadable) throw new HttpError(403, "downloads_off", "this course can't be downloaded");
    const list = await items(sql, id, style);
    const files: { name: string; data: Buffer }[] = [];
    const transcript: string[] = [];
    for (const e of list) {
      if (!e.storeKey) continue;
      const stream = await store.get(e.storeKey);
      if (!stream) continue;
      const chunks: Buffer[] = [];
      for await (const c of stream) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      const n = String(e.position).padStart(3, "0");
      const name = `${n} ${e.title
        .replace(/[\\/:*?"<>|]+/g, " ")
        .slice(0, 80)
        .trim()}.mp3`;
      files.push({ name, data: Buffer.concat(chunks) });
      const spoken = e.script.lines
        ? e.script.lines.map((l) => `${l.speaker.toUpperCase()}: ${l.text}`).join("\n")
        : (e.script.text ?? "");
      transcript.push(`${n} ${e.title}\n\n${spoken}`);
    }
    files.push({
      name: "transcript.txt",
      data: Buffer.from(
        `${noticeTitle(list[0]?.language)}. ${"=".repeat(20)}\n\n${transcript.join("\n\n\n")}\n`,
        "utf8",
      ),
    });
    reply
      .header("content-type", "application/zip")
      .header("content-disposition", `attachment; filename="course-audio-${style}.zip"`);
    return reply.send(zip(files));
  });
}

/** An organisation switching on, and looking at, the audio versions of its courses. */
function registerOrganisationVersions(app: FastifyInstance, { sql }: AudioRoutesContext) {
  /**
   * An organisation's audio version of its course, made with its own AI (ADR 0438): no points, no
   * price. Its trainers and administrators switch it on; it is made in the background.
   */
  app.post(
    "/v1/admin/courses/:id/audio",
    { preHandler: [app.authenticate, requirePermission("teach")] },
    async (req, reply) => {
      const { id } = parseBody(Params, req.params);
      const { style } = parseBody(Request, req.body);
      const user = req.user;
      const made = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
        const [c] = await tx<
          { ownerAccountId: string | null }[]
        >`select owner_account_id from courses where id = ${id}`;
        if (!c || c.ownerAccountId) throw notFound("course");
        const [r] = await tx<{ status: string }[]>`
        insert into course_audio_requests (course_id, style, tenant_id, requested_by) values (${id}, ${style}, ${user.tid}, ${user.sub})
        on conflict (course_id, style) do update set status = case when course_audio_requests.status = 'failed' then 'ordered' else course_audio_requests.status end,
          error = null, requested_by = excluded.requested_by
        returning status`;
        return r!.status;
      });
      return reply.status(202).send({ style, status: made });
    },
  );

  app.get(
    "/v1/admin/courses/:id/audio",
    { preHandler: [app.authenticate, requirePermission("teach")] },
    async (req) => {
      const { id } = parseBody(Params, req.params);
      const rows = await withTenant(
        sql,
        { tenantId: req.user.tid },
        (tx) => tx<{ style: CourseAudioStyle; status: string; error: string | null }[]>`
      select style, status, error from course_audio_requests where course_id = ${id} order by style`,
      );
      return { requests: rows };
    },
  );
}
