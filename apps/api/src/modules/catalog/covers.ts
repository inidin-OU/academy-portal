/** Course covers: uploaded, a preview video's frame, a photo from a library, or a picture made with AI. */
import { checkUpload, declaredAi } from "../../media/uploads.js";
import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Readable } from "node:stream";
import { z } from "zod";
import {
  GenerateCoverRequest,
  imageGenerators,
  pageOf,
  pictureOrderOf,
  PreviewVideoRequest,
  StockCoverRequest,
  StockSearchQuery,
  stockProviders,
  type CoverCredit,
  type ImageGenerator,
  type ImageSources,
  type StockProvider,
  type StockSearchResult,
} from "@academy/contracts";
import type postgres from "postgres";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { appendEvent } from "../../events/outbox.js";
import { TooLargeError, type ObjectStore } from "../../storage/store.js";
import { IMAGE_TYPES, imageTypeOf, readAll } from "../../storage/images.js";
import type { Config } from "../../config.js";
import { markAiMedia } from "../../media/provenance.js";
import type { Keyring } from "../../crypto/keyring.js";
import { DECLINED_CODES, ProviderError } from "../../integrations/http.js";
import { coverPrompt } from "../../integrations/images.js";
import {
  generatePicture,
  generatorLabel,
  moderatePicture,
  ownPictureOrder,
  platformPictureOrder,
} from "../../integrations/picture-generator.js";
import { courseDesignOf } from "../presentations/course-designs.js";
import type { AiGateway } from "../../ai/gateway.js";
import { assertMediaText, providerFlagged } from "../../policy/media-safety.js";
import { credentials, pexelsClient, pixabayClient } from "../../integrations/settings.js";
import { assetPrefix } from "../../media/pipeline.js";
import type { MediaProxy } from "../../media/proxy.js";
import { lessonPictureRoutes } from "./lesson-pictures.js";
import * as repo from "./repo.js";
import { warnIgnored } from "../../logging/ignored.js";

const IdParams = z.object({ id: z.uuid() });
const MAX_COVER_BYTES = 5 * 1024 * 1024;

/** `covers/<tenant>/<course>/<random>.<ext>`: the random part makes a cover's address unguessable. */
const COVER_PATH = /^([0-9a-f-]{36})\/([0-9a-f-]{36})\/([A-Za-z0-9_-]{16,})\.(jpg|png|webp)$/;

/** Replaces the course's cover (and where it came from) and removes the old file. */
async function setCover(
  tx: Tx,
  tenantId: string,
  courseId: string,
  key: string | null,
  credit: CoverCredit | null = null,
) {
  const [old] = await tx<
    { coverKey: string | null }[]
  >`select cover_key from courses where id = ${courseId} for update`;
  if (!old) throw notFound("course");
  await tx`
    update courses set cover_key = ${key}, cover_credit = ${credit ? tx.json(credit as unknown as postgres.JSONValue) : null}, updated_at = now()
    where id = ${courseId}
  `;
  await appendEvent(tx, tenantId, "course.updated", { courseId }, `courses/${courseId}`);
  return old.coverKey;
}
const newKey = (tenantId: string, courseId: string, ext: string) =>
  `covers/${tenantId}/${courseId}/${randomBytes(12).toString("base64url")}.${ext}`;

// ── Pictures from photo libraries and AI ────────────────────────────────

/** Provider errors as clear answers: a rejected key, no credits left, a declined description. */
const providerFailure = (err: unknown): never => {
  if (err instanceof ProviderError && err.unauthorized)
    throw new HttpError(409, "integration_key_invalid", `${err.provider} no longer accepts the saved key`);
  if (err instanceof ProviderError && (err.status === 402 || err.status === 429))
    throw new HttpError(429, "image_quota", `${err.provider}: no credits or too many requests right now`);
  if (
    err instanceof ProviderError &&
    (err.status === 400 || err.status === 422) &&
    (DECLINED_CODES.has(err.code ?? "") || /safety|moderat|content|declin|polic/i.test(err.message))
  ) {
    throw new HttpError(422, "image_declined", `${err.provider} declined this description`);
  }
  if (err instanceof ProviderError && err.status === 413)
    throw new HttpError(413, "too_large", "the picture is larger than 5 MB");
  if (err instanceof ProviderError) throw new HttpError(502, "integration_provider", `${err.provider}: ${err.message}`);
  throw err;
};

/** What the cover routes share: the services, the route options and the picture-library helpers, built once. */
type CoverContext = {
  sql: Sql;
  store: ObjectStore;
  keyring: Keyring;
  config: Config;
  gateway: AiGateway;
  proxy: MediaProxy;
  authoring: { preHandler: [FastifyInstance["authenticate"], ReturnType<typeof requirePermission>] };
} & ReturnType<typeof pictureHelpers>;

/** A provider's saved key, a photo library's client and the course check, bound to one installation. */
function pictureHelpers(sql: Sql, keyring: Keyring, config: Config) {
  const credsOf = async (tenantId: string, provider: ImageGenerator | StockProvider) => {
    const creds = await withTenant(sql, { tenantId }, (tx) => credentials(tx, tenantId, keyring, provider));
    if (!creds) throw new HttpError(409, "not_connected", `connect ${provider} under Admin → Integrations first`);
    return creds;
  };
  const keyOf = async (tenantId: string, provider: ImageGenerator | StockProvider) =>
    (await credsOf(tenantId, provider)).apiKey;
  const stockClient = async (tenantId: string, provider: StockProvider) =>
    (provider === "pexels" ? pexelsClient : pixabayClient)(config, await keyOf(tenantId, provider));
  const courseExists = async (tenantId: string, id: string) => {
    const exists = await withTenant(sql, { tenantId }, (tx) => repo.getCourse(tx, id));
    if (!exists) throw notFound("course");
  };
  return { keyOf, credsOf, stockClient, courseExists };
}

/**
 * Course covers: an uploaded image, or a frame of the course's preview video. Covers are public
 * like a catalog's pictures; their addresses can't be guessed, so drafts don't leak through them.
 */
export async function coverRoutes(
  app: FastifyInstance,
  {
    sql,
    store,
    keyring,
    config,
    gateway,
    proxy,
  }: { sql: Sql; store: ObjectStore; keyring: Keyring; config: Config; gateway: AiGateway; proxy: MediaProxy },
) {
  const authoring: CoverContext["authoring"] = { preHandler: [app.authenticate, requirePermission("teach")] };
  await app.register(lessonPictureRoutes, { sql, store, config });
  for (const type of ["image/jpeg", "image/png", "image/webp"]) {
    app.addContentTypeParser(
      type,
      (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
    );
  }
  const ctx: CoverContext = {
    sql,
    store,
    keyring,
    config,
    gateway,
    proxy,
    authoring,
    ...pictureHelpers(sql, keyring, config),
  };
  registerCoverFiles(app, ctx);
  registerStockPictures(app, ctx);
  registerAiPictures(app, ctx);
}

/** The cover as a file: uploading and removing it, a preview video's frame as the cover, and serving covers. */
function registerCoverFiles(app: FastifyInstance, { sql, store, config, authoring }: CoverContext) {
  app.put("/v1/courses/:id/cover", { ...authoring, bodyLimit: MAX_COVER_BYTES + 1024 }, async (req) => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    let bytes: Buffer;
    try {
      bytes = await readAll(req.body as Readable, MAX_COVER_BYTES);
    } catch (err) {
      if (err instanceof TooLargeError) throw new HttpError(413, "too_large", "the image is larger than 5 MB");
      throw err;
    }
    const kind = IMAGE_TYPES.find((t) => t.test(bytes));
    if (!kind) throw new HttpError(415, "unsupported_image", "use a JPEG, PNG or WebP image");
    const exists = await withTenant(sql, { tenantId }, (tx) => repo.getCourse(tx, id));
    if (!exists) throw notFound("course");
    const key = newKey(tenantId, id, kind.ext);
    // Made by a model? What the uploader says, and what the file itself carries (ADR 0317): then the cover's credit says so.
    const checked = await checkUpload(config, bytes, declaredAi(req.headers));
    await store.put(key, checked.data);
    const old = await withTenant(sql, { tenantId }, (tx) =>
      setCover(tx, tenantId, id, key, checked.ai ? { source: "ai" } : null),
    );
    if (old) await store.deletePrefix(old);
    return { course: (await withTenant(sql, { tenantId }, (tx) => repo.getCourse(tx, id)))! };
  });

  app.delete("/v1/courses/:id/cover", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    const old = await withTenant(sql, { tenantId }, (tx) => setCover(tx, tenantId, id, null));
    if (old) await store.deletePrefix(old);
    return { course: (await withTenant(sql, { tenantId }, (tx) => repo.getCourse(tx, id)))! };
  });

  /**
   * Picks one of the course's ready videos as its preview (null removes it). Without a cover image,
   * the video's frame becomes the cover.
   */
  app.put("/v1/courses/:id/preview-video", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { videoAssetId } = parseBody(PreviewVideoRequest, req.body);
    const tenantId = req.user.tid;
    const { thumbnailKey, aiFrame, hasCover } = await withTenant(sql, { tenantId }, async (tx) => {
      const [c] = await tx<{ coverKey: string | null }[]>`select cover_key from courses where id = ${id} for update`;
      if (!c) throw notFound("course");
      let thumbnailKey: string | null = null;
      let aiFrame = false;
      if (videoAssetId) {
        const [v] = await tx<{ thumbnailKey: string | null; aiProvider: string | null }[]>`
          select v.thumbnail_key, v.ai_provider from video_assets v
          join learning_objects lo on lo.id = v.learning_object_id join course_modules m on m.id = lo.module_id
          where v.id = ${videoAssetId} and m.course_id = ${id} and v.status = 'ready'
        `;
        if (!v) throw new HttpError(400, "not_a_course_video", "choose a processed video from this course");
        thumbnailKey = v.thumbnailKey;
        aiFrame = v.aiProvider !== null;
      }
      await tx`update courses set preview_video_id = ${videoAssetId}, updated_at = now() where id = ${id}`;
      await appendEvent(tx, tenantId, "course.updated", { courseId: id }, `courses/${id}`);
      return { thumbnailKey, aiFrame, hasCover: c.coverKey !== null };
    });
    if (videoAssetId && thumbnailKey && !hasCover) {
      const frame = await store.get(`${assetPrefix(tenantId, videoAssetId)}/thumb.jpg`);
      if (frame) {
        const key = newKey(tenantId, id, "jpg");
        await store.put(key, frame, { maxBytes: MAX_COVER_BYTES });
        // The frame of an AI-made film is an AI-made cover (it carries the film's mark, ADR 0317).
        await withTenant(sql, { tenantId }, (tx) => setCover(tx, tenantId, id, key, aiFrame ? { source: "ai" } : null));
      }
    }
    return { course: (await withTenant(sql, { tenantId }, (tx) => repo.getCourse(tx, id)))! };
  });

  /** Serves cover images, signed in only (ADR 0337), kept by the browser: the address changes whenever the cover does. */
  app.get("/v1/covers/*", { preHandler: [app.signedInMedia] }, async (req, reply) => {
    const path = (req.params as { "*": string })["*"];
    const m = COVER_PATH.exec(path);
    if (!m) return reply.status(404).send({ error: "not_found", message: "not found" });
    const stream = await store.get(`covers/${path}`);
    if (!stream) return reply.status(404).send({ error: "not_found", message: "not found" });
    const type = IMAGE_TYPES.find((t) => t.ext === m[4])!.type;
    return reply
      .header("content-type", type)
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, max-age=31536000, immutable")
      .send(stream);
  });
}

/** Pictures from photo libraries: which sources are connected, searching one, and taking a photo as the cover. */
function registerStockPictures(
  app: FastifyInstance,
  { sql, proxy, store, authoring, stockClient, courseExists }: CoverContext,
) {
  app.get("/v1/images/sources", authoring, async (req): Promise<ImageSources> => {
    const tenantId = req.user.tid;
    const platform = await platformPictureOrder(sql).catch(
      warnIgnored(
        "integrations.picture-order",
        "the platform's picture order couldn't be read: the default order holds",
        null,
      ),
    );
    const { connected, own } = await withTenant(sql, { tenantId }, async (tx) => ({
      connected: await tx<{ provider: string }[]>`select provider from integration_settings`,
      own: await ownPictureOrder(tx, tenantId),
    }));
    const has = new Set(connected.map((c) => c.provider));
    // Covers are photographs: the generators in the organisation's order for photographs first (ADR 0661).
    const first = pictureOrderOf(own, platform).photo;
    const generators = [...first, ...imageGenerators.filter((p) => !first.includes(p))].filter((p) => has.has(p));
    return { generators, stock: stockProviders.filter((p) => has.has(p)) };
  });

  /**
   * Searches a photo library. The thumbnails reach the browser through our API, never from the
   * library's host (ADR 0336); one that can't (another host) is left out.
   */
  app.get("/v1/images/search", authoring, async (req): Promise<StockSearchResult> => {
    const q = StockSearchQuery.parse(req.query);
    const client = await stockClient(req.user.tid, q.provider);
    const found = await client.search(q.q, q.page, q.locale).catch(providerFailure);
    const thumbs = await proxy.addresses(
      found.items.map((i) => i.thumbUrl),
      "image",
      { tenantId: req.user.tid },
    );
    return { ...found, items: found.items.flatMap((i, n) => (thumbs[n] ? [{ ...i, thumbUrl: thumbs[n] }] : [])) };
  });

  /** Downloads the chosen photo and makes it the cover, with a credit for the photographer. */
  app.post("/v1/courses/:id/cover/stock", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(StockCoverRequest, req.body);
    const tenantId = req.user.tid;
    await courseExists(tenantId, id);
    const client = await stockClient(tenantId, body.provider);
    const { bytes, image } = await client.picture(body.id).catch(providerFailure);
    const kind = imageTypeOf(bytes);
    if (!kind) throw new HttpError(502, "integration_provider", "the library sent no usable picture");
    const key = newKey(tenantId, id, kind.ext);
    await store.put(key, bytes);
    const credit: CoverCredit = {
      source: body.provider,
      author: image.author,
      authorUrl: image.authorUrl,
      pageUrl: image.pageUrl,
    };
    const old = await withTenant(sql, { tenantId }, (tx) => setCover(tx, tenantId, id, key, credit));
    if (old) await store.deletePrefix(old);
    return { course: (await withTenant(sql, { tenantId }, (tx) => repo.getCourse(tx, id)))! };
  });
}

/** Pictures made with AI: a draft first, then taken as the cover. */
function registerAiPictures(
  app: FastifyInstance,
  { sql, store, config, gateway, authoring, credsOf, courseExists }: CoverContext,
) {
  /**
   * Makes a picture with AI and keeps it as a draft: the trainer sees it first and takes it as
   * the cover, or describes it again (which replaces the draft).
   */
  app.post("/v1/courses/:id/cover/generate", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(GenerateCoverRequest, req.body);
    const tenantId = req.user.tid;
    await courseExists(tenantId, id);
    const creds = await credsOf(tenantId, body.provider);
    const g = { provider: body.provider, apiKey: creds.apiKey, model: creds.model, pictureEur: creds.pictureEur };
    // The Academy's own filter first, then the provider's (ADR 0288).
    await assertMediaText(gateway, { tenantId, userId: req.user.sub }, [body.prompt]);
    // The picture suits the course's look: its design's main and accent colour (ADR 0599).
    const page = await withTenant(sql, { tenantId }, (tx) => courseDesignOf(tx, id)).then((v) => v && pageOf(v.design));
    const colours = page ? [page.primary, page.accent] : [];
    const prompt = coverPrompt(body.prompt, colours);
    const bytes = await generatePicture(config, g, { prompt, kind: "photo", quality: 1 }).catch(providerFailure);
    // A picture OpenAI's moderation flags is neither stored nor shown, whichever generator made it (ADR 0661).
    const openai = await credsOf(tenantId, "openai").catch(
      warnIgnored(
        "catalog.openai-key",
        "the OpenAI key for the moderation can't be opened: the picture is checked without it",
        null,
      ),
    );
    if ((await moderatePicture(config, openai?.apiKey ?? null, bytes, body.prompt)) === true)
      throw providerFlagged("OpenAI");
    const kind = imageTypeOf(bytes);
    if (!kind) throw new HttpError(502, "integration_provider", "the provider sent no usable picture");
    const key = newKey(tenantId, id, kind.ext);
    // Made by the AI: the IPTC label and Content Credentials go into the file (Art. 50 (2) AI Act, ADR 0290).
    const marked = await markAiMedia(config, bytes, { generator: generatorLabel(g), kind: "cover" });
    await store.put(key, marked.data);
    const previous = await withTenant(sql, { tenantId }, async (tx) => {
      const [c] = await tx<
        { coverDraftKey: string | null }[]
      >`select cover_draft_key from courses where id = ${id} for update`;
      await tx`update courses set cover_draft_key = ${key} where id = ${id}`;
      return c?.coverDraftKey ?? null;
    });
    if (previous) await store.deletePrefix(previous);
    return { draftUrl: `/v1/${key}`, generator: generatorLabel(g) };
  });

  /** Takes the generated draft as the cover, marked as AI-generated. */
  app.post("/v1/courses/:id/cover/draft", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { generator } = z.object({ generator: z.string().max(40).default("AI") }).parse(req.body ?? {});
    const tenantId = req.user.tid;
    const old = await withTenant(sql, { tenantId }, async (tx) => {
      const [c] = await tx<
        { coverDraftKey: string | null }[]
      >`select cover_draft_key from courses where id = ${id} for update`;
      if (!c) throw notFound("course");
      if (!c.coverDraftKey) throw new HttpError(409, "no_draft", "make a picture first");
      const previous = await setCover(tx, tenantId, id, c.coverDraftKey, { source: "ai", generator });
      await tx`update courses set cover_draft_key = null where id = ${id}`;
      return previous;
    });
    if (old) await store.deletePrefix(old);
    return { course: (await withTenant(sql, { tenantId }, (tx) => repo.getCourse(tx, id)))! };
  });
}
