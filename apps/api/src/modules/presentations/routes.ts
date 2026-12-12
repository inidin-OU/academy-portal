/**
 * The presentation routes: the Studio's library of presentations, editing, uploads of their files and the serving
 * of those files under signed tokens. The parts are registered in this order on one app and share one context.
 */
import { mayViewMedia } from "../../media/viewer.js";
import { checkUpload, declaredAi } from "../../media/uploads.js";
import { randomBytes } from "node:crypto";
import { Transform } from "node:stream";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type postgres from "postgres";
import type { Readable } from "node:stream";
import { z } from "zod";
import {
  CreatePresentationRequest,
  UpdatePresentationRequest,
  type CanvasDeck,
  type PresentationUse,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { can, requirePermission } from "../../auth/plugin.js";
import type { Config } from "../../config.js";
import { TooLargeError, type ObjectStore } from "../../storage/store.js";
import { contentTypeOf, imageTypeOf, readAll, type ImageExt } from "../../storage/images.js";
import { verifyMediaToken } from "../../media/tokens.js";
import { trashInOrganisation } from "../../trash/trash.js";
import { inCourseVersion } from "../catalog/repo.js";
import { keepAiMarks } from "./designs.js";
import {
  deckVideos,
  learnerMaySee,
  loadPresentation,
  presentationView,
  SELECT,
  toSummary,
  type PresentationRow as Row,
} from "./load.js";
import type { MediaProxy } from "../../media/proxy.js";
import { pipeOn } from "../../storage/streams.js";

const IdParams = z.object({ id: z.uuid() });
const MAX_PDF_BYTES = 100 * 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/** Sounds and films on slides: as large as the API's front (nginx) lets an upload through. */
const MAX_MEDIA_BYTES = 50 * 1024 * 1024;
/** A deck is JSON: a large imported presentation runs to several megabytes (the default limit is 1 MB). */
const MAX_DECK_BYTES = 25 * 1024 * 1024;

/** Files a presentation token may read, relative to the presentation's folder (media sit beside the pictures). */
const FILE_PATH = /^(deck\.pdf|img\/[A-Za-z0-9_-]{16,}\.(jpg|png|webp|mp3|m4a|ogg|wav|mp4|webm))$/;

type MediaExt = "mp3" | "m4a" | "ogg" | "wav" | "mp4" | "webm";
const MEDIA_TYPES: Record<MediaExt, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  wav: "audio/wav",
  mp4: "video/mp4",
  webm: "video/webm",
};

/**
 * What a sound or film is, by its first bytes; the browser's type only tells sound from film where the container
 * holds both.
 */
function mediaTypeOf(head: Buffer, declared: string): { ext: MediaExt; kind: "audio" | "video" } | null {
  const ascii = (from: number, to: number) => head.toString("latin1", from, to);
  if (ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    return brand.startsWith("M4A") || declared.startsWith("audio/")
      ? { ext: "m4a", kind: "audio" }
      : { ext: "mp4", kind: "video" };
  }
  if (head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])))
    return declared.startsWith("audio/") ? null : { ext: "webm", kind: "video" };
  if (ascii(0, 4) === "OggS") return { ext: "ogg", kind: "audio" };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return { ext: "wav", kind: "audio" };
  if (ascii(0, 3) === "ID3" || (head[0] === 0xff && (head[1]! & 0xe0) === 0xe0)) return { ext: "mp3", kind: "audio" };
  return null;
}

/** The bytes `start`..`end` (inclusive) of a stream, for a range request. */
function slice(start: number, end: number) {
  let at = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, done) {
      const from = Math.max(0, start - at),
        to = Math.min(chunk.length, end + 1 - at);
      at += chunk.length;
      done(null, from < to ? chunk.subarray(from, to) : undefined);
    },
  });
}

const folder = (tenantId: string, id: string) => `presentations/${tenantId}/${id}`;

/** Course items that show a presentation. */
async function usesOf(tx: Tx, ids: string[]): Promise<Map<string, PresentationUse[]>> {
  const out = new Map<string, PresentationUse[]>();
  if (!ids.length) return out;
  const rows = await tx<(PresentationUse & { presentationId: string })[]>`
    select lo.content ->> 'presentationId' as presentation_id, lo.id as learning_object_id, lo.title, c.id as course_id, c.title as course_title
    from learning_objects lo join course_modules m on m.id = lo.module_id join courses c on c.id = m.course_id
    where lo.type = 'presentation' and lo.content ->> 'presentationId' in ${tx(ids)}
    order by c.title, lo.title
  `;
  for (const { presentationId, ...use } of rows) out.set(presentationId, [...(out.get(presentationId) ?? []), use]);
  return out;
}

/** Finished avatar videos made from presentations (slides or the Video Agent with their pictures), by presentation. */
async function videosMadeOf(tx: Tx, ids: string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const rows = await tx<{ presentationId: string; n: number }[]>`
    select coalesce(request ->> 'presentationId', request -> 'slideImages' ->> 'presentationId') as presentation_id, count(*)::int as n
    from avatar_jobs
    where status = 'done' and coalesce(request ->> 'presentationId', request -> 'slideImages' ->> 'presentationId') in ${tx(ids)}
    group by 1
  `;
  return new Map(rows.map((r) => [r.presentationId, r.n]));
}

/** What the presentation routes are given. */
type PresentationDeps = { sql: Sql; store: ObjectStore; config: Config; proxy: MediaProxy };

/**
 * What the parts of the presentation routes share: the preview address helpers, the guards, the view builder and
 * the course touch. Built once per registration, before any route.
 */
function presentationContext(app: FastifyInstance, { sql, store, config, proxy }: PresentationDeps) {
  /**
   * The presenter's preview picture (the editor's only) goes out as our address, never LiveAvatar's
   * (ADR 0336), for the reader's organisation; another organisation's address goes.
   */
  const withOurPreview = async <P extends { deck?: CanvasDeck | null }>(
    presentation: P,
    tenantId: string,
  ): Promise<P> => {
    const preview = presentation.deck?.presenter?.previewUrl;
    if (!preview || !presentation.deck?.presenter) return presentation;
    const [ours] = await proxy.addresses([preview], "image", { tenantId });
    return {
      ...presentation,
      deck: { ...presentation.deck, presenter: { ...presentation.deck.presenter, previewUrl: ours ?? undefined } },
    };
  };
  /** What a deck keeps of the preview picture: the provider's address, which outlives our keys. */
  const keptPreview = async <D extends CanvasDeck | null | undefined>(deck: D, tenantId: string): Promise<D> => {
    const preview = deck?.presenter?.previewUrl;
    if (!deck?.presenter || !preview) return deck;
    const source = await proxy.sourceOf(preview, "image", { tenantId });
    return { ...deck, presenter: { ...deck.presenter, previewUrl: source ?? undefined } };
  };
  const authed = { preHandler: [app.authenticate] };
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };

  /** `learner`: speaker notes are taken out, they are for trainers only. */
  const toView = async (tx: Tx, r: Row, usedIn: PresentationUse[], learner = false) =>
    presentationView(config, r, usedIn, {
      learner,
      videos: await deckVideos(tx, config, r.deck),
      videosMade: learner ? 0 : ((await videosMadeOf(tx, [r.id])).get(r.id) ?? 0),
    });
  const load = loadPresentation;

  /** Courses that show the presentation get their search index rebuilt. */
  const touchCourses = async (tx: Tx, tenantId: string, id: string) => {
    const courses = new Set((await usesOf(tx, [id])).get(id)?.map((u) => u.courseId) ?? []);
    for (const courseId of courses)
      await appendEvent(tx, tenantId, "course.updated", { courseId }, `courses/${courseId}`);
  };
  return { sql, store, config, withOurPreview, keptPreview, authed, authoring, toView, load, touchCourses };
}

/** The context every part of the presentation routes is given. */
type PresentationsContext = ReturnType<typeof presentationContext>;

/**
 * Presentations for the Studio and for course items. Trainers manage them; learners can open one
 * when an item of a course they may take shows it. Files (the PDF, a deck's pictures) are served
 * under short-lived signed addresses, like video.
 */
export async function presentationRoutes(
  app: FastifyInstance,
  { sql, store, config, proxy }: { sql: Sql; store: ObjectStore; config: Config; proxy: MediaProxy },
) {
  const ctx = presentationContext(app, { sql, store, config, proxy });
  for (const type of ["application/pdf", "image/jpeg", "image/png", "image/webp", /^(audio|video)\//]) {
    app.addContentTypeParser(
      type,
      (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
    );
  }
  registerLibrary(app, ctx);
  registerEditing(app, ctx);
  registerUploads(app, ctx);
  registerFiles(app, ctx);
}

/** The library: the list of presentations, a new one, and one presentation for trainers or for its learners. */
function registerLibrary(app: FastifyInstance, ctx: PresentationsContext) {
  const { sql, authed, authoring, keptPreview, withOurPreview, toView, load } = ctx;
  app.get("/v1/presentations", authoring, async (req) => {
    const presentations = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const rows = await tx<Row[]>`${SELECT(tx)} order by p.updated_at desc limit 500`;
      const uses = await usesOf(
        tx,
        rows.map((r) => r.id),
      );
      const made = await videosMadeOf(
        tx,
        rows.map((r) => r.id),
      );
      return rows.map((r) => toSummary(r, uses.get(r.id) ?? [], made.get(r.id) ?? 0));
    });
    return { presentations };
  });

  app.post("/v1/presentations", { ...authoring, bodyLimit: MAX_DECK_BYTES }, async (req, reply) => {
    const body = parseBody(CreatePresentationRequest, req.body);
    if (body.kind === "pdf" && body.deck) throw new HttpError(400, "invalid", "a PDF presentation has no canvas deck");
    const { tid: tenantId, sub: userId } = req.user;
    const given = await keptPreview(body.deck, tenantId);
    const presentation = await withTenant(sql, { tenantId }, async (tx) => {
      const deck =
        body.kind === "canvas" ? (given ?? { version: 1, background: "#ffffff", items: [], path: [] }) : null;
      const [{ id }] = (await tx`
        insert into presentations (tenant_id, kind, title, deck, created_by)
        values (${tenantId}, ${body.kind}, ${body.title}, ${deck ? tx.json(deck as unknown as postgres.JSONValue) : null}, ${userId})
        returning id
      `) as unknown as [{ id: string }];
      return toView(tx, (await load(tx, id))!, []);
    });
    return reply.status(201).send({ presentation: await withOurPreview(presentation, tenantId) });
  });

  app.get("/v1/presentations/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const presentation = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const r = await load(tx, id);
      if (!r) return null;
      if (!can(user, "teach")) {
        if (!(await learnerMaySee(tx, user.sub, id))) return null;
        return toView(tx, r, [], true);
      }
      return toView(tx, r, (await usesOf(tx, [id])).get(id) ?? []);
    });
    if (!presentation) throw notFound("presentation");
    return { presentation: await withOurPreview(presentation, user.tid) };
  });
}

/** Changing a presentation (title, deck, pages) and moving it to the trash. */
function registerEditing(app: FastifyInstance, ctx: PresentationsContext) {
  const { sql, authoring, keptPreview, withOurPreview, toView, load, touchCourses } = ctx;
  app.patch("/v1/presentations/:id", { ...authoring, bodyLimit: MAX_DECK_BYTES }, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdatePresentationRequest, req.body);
    const tenantId = req.user.tid;
    if (body.deck) body.deck = await keptPreview(body.deck, tenantId);
    const presentation = await withTenant(sql, { tenantId }, async (tx) => {
      const r = await load(tx, id);
      if (!r) throw notFound("presentation");
      if (body.deck && r.kind !== "canvas")
        throw new HttpError(400, "invalid", "only canvas presentations have a deck");
      if (body.pages && r.kind !== "pdf") throw new HttpError(400, "invalid", "only PDF presentations have pages");
      await tx`
        update presentations set
          title = coalesce(${body.title ?? null}, title),
          deck = coalesce(${body.deck ? tx.json(keepAiMarks(r.deck, body.deck) as unknown as postgres.JSONValue) : null}::jsonb, deck),
          pages = coalesce(${body.pages ? tx.json(body.pages) : null}::jsonb, pages),
          updated_at = now()
        where id = ${id}
      `;
      if (body.deck || body.pages) await touchCourses(tx, tenantId, id);
      return toView(tx, (await load(tx, id))!, (await usesOf(tx, [id])).get(id) ?? []);
    });
    return { presentation: await withOurPreview(presentation, tenantId) };
  });

  app.delete("/v1/presentations/:id", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    await withTenant(sql, { tenantId }, async (tx) => {
      const r = await load(tx, id);
      if (!r) throw notFound("presentation");
      if ((await usesOf(tx, [id])).get(id)?.length)
        throw new HttpError(409, "in_use", "this presentation is used in a course; remove it there first");
      if (await inCourseVersion(tx, id))
        throw new HttpError(
          409,
          "in_course_version",
          "a recorded course version holds this; it is kept as evidence of what was learned",
        );
      // To the trash (ADR 0325): its files and the presenter's context at LiveAvatar go when it is deleted for good.
      await trashInOrganisation(tx, {
        tenantId,
        kind: "presentation",
        itemId: id,
        title: r.title,
        ownerUserId: r.createdBy,
        deletedBy: req.user.sub,
        scope: "organisation",
      });
    });
    return reply.status(204).send();
  });
}

/** Uploads: a PDF presentation's file, and the pictures, sounds and films of a canvas deck. */
function registerUploads(app: FastifyInstance, ctx: PresentationsContext) {
  const { sql, store, config, authoring, toView, load } = ctx;
  /** The PDF of a PDF presentation (replaces an earlier one). Pages and their text follow with PATCH. */
  app.put("/v1/presentations/:id/file", { ...authoring, bodyLimit: MAX_PDF_BYTES + 1024 }, async (req) => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    const r = await withTenant(sql, { tenantId }, (tx) => load(tx, id));
    if (!r) throw notFound("presentation");
    if (r.kind !== "pdf") throw new HttpError(400, "invalid", "only PDF presentations have a file");
    let bytes: Buffer;
    try {
      bytes = await readAll(req.body as Readable, MAX_PDF_BYTES);
    } catch (err) {
      if (err instanceof TooLargeError) throw new HttpError(413, "too_large", "PDFs may be at most 100 MB");
      throw err;
    }
    if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-")
      throw new HttpError(415, "unsupported_media_type", "upload a PDF file");
    const key = `${folder(tenantId, id)}/deck.pdf`;
    // Made by a model? What the uploader says, and what the PDF itself carries (ADR 0362): signed where it is said,
    // marked either way.
    const checked = await checkUpload(config, bytes, declaredAi(req.headers));
    await store.put(key, checked.data);
    const presentation = await withTenant(sql, { tenantId }, async (tx) => {
      await tx`update presentations set file_key = ${key}, ai_generated = ${checked.ai}, updated_at = now() where id = ${id}`;
      return toView(tx, (await load(tx, id))!, (await usesOf(tx, [id])).get(id) ?? []);
    });
    return { presentation };
  });

  /** A picture for a canvas deck; returns the name to put in an image item. */
  app.post("/v1/presentations/:id/images", { ...authoring, bodyLimit: MAX_IMAGE_BYTES + 1024 }, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    const r = await withTenant(sql, { tenantId }, (tx) => load(tx, id));
    if (!r) throw notFound("presentation");
    let bytes: Buffer;
    try {
      bytes = await readAll(req.body as Readable, MAX_IMAGE_BYTES);
    } catch (err) {
      if (err instanceof TooLargeError) throw new HttpError(413, "too_large", "pictures may be at most 10 MB");
      throw err;
    }
    const kind = imageTypeOf(bytes);
    if (!kind) throw new HttpError(415, "unsupported_image", "use a JPEG, PNG or WebP image");
    const image = `${randomBytes(12).toString("base64url")}.${kind.ext}`;
    // Made by a model? What the uploader says, and what the file itself carries (ADR 0317). The deck keeps the answer
    // on the picture.
    const checked = await checkUpload(config, bytes, declaredAi(req.headers));
    await store.put(`${folder(tenantId, id)}/img/${image}`, checked.data);
    return reply.status(201).send({ image, ...(checked.ai ? { ai: true } : {}) });
  });

  /** A sound or film for a canvas deck; returns the file name and whether it is a sound or a film. */
  app.post("/v1/presentations/:id/media", { ...authoring, bodyLimit: MAX_MEDIA_BYTES + 1024 }, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    const r = await withTenant(sql, { tenantId }, (tx) => load(tx, id));
    if (!r) throw notFound("presentation");
    if (r.kind !== "canvas") throw new HttpError(400, "invalid", "only canvas presentations have media");
    let bytes: Buffer;
    try {
      bytes = await readAll(req.body as Readable, MAX_MEDIA_BYTES);
    } catch (err) {
      if (err instanceof TooLargeError) throw new HttpError(413, "too_large", "sounds and films may be at most 50 MB");
      throw err;
    }
    const media = mediaTypeOf(bytes.subarray(0, 16), String(req.headers["content-type"] ?? ""));
    if (!media)
      throw new HttpError(415, "unsupported_media_type", "use MP3, M4A, OGG or WAV sound, or MP4 or WebM film");
    const file = `${randomBytes(12).toString("base64url")}.${media.ext}`;
    const checked = await checkUpload(config, bytes, declaredAi(req.headers));
    await store.put(`${folder(tenantId, id)}/img/${file}`, checked.data);
    return reply.status(201).send({ file, kind: media.kind, ...(checked.ai ? { ai: true } : {}) });
  });
}

/** The files of presentations, opened by signed presentation tokens. */
function registerFiles(app: FastifyInstance, { sql, store, config }: PresentationsContext) {
  /**
   * Serves a presentation's PDF, pictures and media to signed-in holders of a valid presentation token (ADR 0337);
   * media also in ranges, so films can be wound.
   */
  app.get("/v1/presentation-files/:token/*", { preHandler: [app.signedInMedia] }, async (req, reply) => {
    const { token, "*": path } = req.params as { token: string; "*": string };
    const claims = verifyMediaToken(config.keys.media, token, "presentation");
    if (!claims) return reply.status(403).send({ error: "forbidden", message: "invalid or expired token" });
    if (!(await mayViewMedia(sql, req.mediaViewer, claims, "presentation")))
      return reply.code(403).send({ error: "forbidden", message: "this link is for people of its organisation" });
    const m = FILE_PATH.exec(path);
    if (!m) return reply.status(404).send({ error: "not_found", message: "not found" });
    // A presentation in the trash (ADR 0325) shows nothing more, also from a link handed out before.
    const [trashed] = z.uuid().safeParse(claims.a).success
      ? await sql`select 1 from presentations where id = ${claims.a} and trashed_at is not null`
      : [];
    if (trashed) return reply.status(404).send({ error: "not_found", message: "not found" });
    const key = `${folder(claims.t, claims.a)}/${path}`;
    const ext = m[2];
    const media = ext && ext in MEDIA_TYPES ? MEDIA_TYPES[ext as MediaExt] : null;
    reply.header("cache-control", "private, max-age=86400, immutable");
    if (media) return sendMedia(store, req, reply, key, media);
    const stream = await store.get(key);
    if (!stream) return reply.status(404).send({ error: "not_found", message: "not found" });
    return reply.header("content-type", ext ? contentTypeOf(ext as ImageExt) : "application/pdf").send(stream);
  });
}

/** A sound or film: whole, or the asked range of it (206) so films can be wound; 416 for a range past its end. */
async function sendMedia(store: ObjectStore, req: FastifyRequest, reply: FastifyReply, key: string, media: string) {
  const total = await store.size(key);
  if (total === null) return reply.status(404).send({ error: "not_found", message: "not found" });
  reply.header("content-type", media).header("accept-ranges", "bytes").header("x-content-type-options", "nosniff");
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ""));
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(total - 1, Number(range[2])) : total - 1;
    if (start > end || start >= total) return reply.status(416).header("content-range", `bytes */${total}`).send();
    const stream = await store.get(key);
    if (!stream) return reply.status(404).send({ error: "not_found", message: "not found" });
    return reply
      .status(206)
      .header("content-range", `bytes ${start}-${end}/${total}`)
      .header("content-length", end - start + 1)
      .send(pipeOn(stream, slice(start, end)));
  }
  const stream = await store.get(key);
  if (!stream) return reply.status(404).send({ error: "not_found", message: "not found" });
  return reply.header("content-length", total).send(stream);
}
