/**
 * The translation routes: DeepL status, languages and usage, free text, lessons, video subtitles and whole courses,
 * each with the organisation's DeepL key.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  TranslateCaptionsRequest,
  TranslateCourseRequest,
  TranslateLessonRequest,
  TranslateTextRequest,
  type CourseTranslationView,
  type TranslateTextResult,
  type TranslationLanguage,
  type TranslationLanguages,
  type TranslationUsage,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { requirePermission } from "../../auth/plugin.js";
import type { Config } from "../../config.js";
import type { Keyring } from "../../crypto/keyring.js";
import { ProviderError } from "../../integrations/http.js";
import { translateMarkdown, type DeepL, type DeepLLanguage } from "../../integrations/deepl.js";
import { credentials, deeplClient } from "../../integrations/settings.js";
import { translatableTypes, translateLesson } from "../../integrations/translate-content.js";
import { translateCaptions } from "../../integrations/course-translation.js";
import * as repo from "../catalog/repo.js";
import { validateContent } from "../catalog/content.js";

/** What the translation routes and their DeepL client are given. */
export interface TranslationDeps {
  sql: Sql;
  keyring: Keyring;
  config: Config;
}

/** The organisation's DeepL client; 409 when it has none. */
export async function deeplFor(tx: Tx, tenantId: string, deps: TranslationDeps): Promise<DeepL> {
  const creds = await credentials(tx, tenantId, deps.keyring, "deepl");
  if (!creds) throw new HttpError(409, "not_connected", "connect DeepL under Admin → Integrations first");
  return deeplClient(deps.config, creds.apiKey);
}

/** Provider errors as clear answers: a rejected key, a used-up quota, or DeepL failing. */
export function deeplFailure(err: unknown): never {
  if (err instanceof ProviderError && err.unauthorized)
    throw new HttpError(409, "integration_key_invalid", "DeepL no longer accepts the saved key");
  if (err instanceof ProviderError && err.status === 456)
    throw new HttpError(429, "translation_quota", "the DeepL character quota is used up");
  if (err instanceof ProviderError && (err.status === 400 || err.status === 413))
    throw new HttpError(400, "translation_rejected", `DeepL: ${err.message}`);
  if (err instanceof ProviderError) throw new HttpError(502, "integration_provider", `DeepL: ${err.message}`);
  throw err;
}

const toLanguage = (l: DeepLLanguage): TranslationLanguage => ({
  code: l.language.toUpperCase(),
  name: l.name,
  formality: Boolean(l.supports_formality),
});

/** Languages change rarely: kept for an hour per organisation. */
const languageCache = new Map<string, { at: number; value: TranslationLanguages }>();

/**
 * Translation for trainers and admins with the organisation's DeepL key: free text on demand
 * (Studio → Translate) and the building blocks the course editor uses.
 */
export async function translationRoutes(app: FastifyInstance, deps: TranslationDeps) {
  const ctx = translationContext(app, deps);
  registerTranslateBasics(app, ctx);
  registerLessonTranslation(app, ctx);
  registerCaptionTranslation(app, ctx);
  registerCourseTranslation(app, ctx);
}

/**
 * What the parts of the translation routes share: the guard and `run`, which opens the organisation's
 * transaction with its DeepL client. Built once per registration.
 */
function translationContext(app: FastifyInstance, deps: TranslationDeps) {
  const { sql } = deps;
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  const run = <T>(req: FastifyRequest, fn: (tx: Tx, deepl: DeepL) => Promise<T>) =>
    withTenant(sql, { tenantId: req.user.tid }, async (tx) => fn(tx, await deeplFor(tx, req.user.tid, deps))).catch(
      deeplFailure,
    );
  return { sql, deps, authoring, run };
}

/** The context every part of the translation routes is given. */
type TranslationContext = ReturnType<typeof translationContext>;

/** Whether DeepL is connected, its languages and usage, and free text on demand. */
function registerTranslateBasics(app: FastifyInstance, ctx: TranslationContext) {
  const { sql, deps, authoring, run } = ctx;
  app.get("/v1/translate/status", authoring, async (req) => {
    const creds = await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
      credentials(tx, req.user.tid, deps.keyring, "deepl"),
    );
    return { connected: Boolean(creds) };
  });

  app.get("/v1/translate/languages", authoring, async (req): Promise<TranslationLanguages> => {
    const cached = languageCache.get(req.user.tid);
    if (cached && Date.now() - cached.at < 3600_000) return cached.value;
    const value = await run(req, async (_tx, deepl) => {
      const [source, target] = await Promise.all([deepl.languages("source"), deepl.languages("target")]);
      return { source: source.map(toLanguage), target: target.map(toLanguage) };
    });
    languageCache.set(req.user.tid, { at: Date.now(), value });
    return value;
  });

  app.get("/v1/translate/usage", authoring, async (req): Promise<TranslationUsage> =>
    run(req, async (_tx, deepl) => {
      const u = await deepl.usage();
      return { characters: u.character_count ?? null, limit: u.character_limit ?? null };
    }),
  );

  /** On demand: a text (or Markdown) into another language. */
  app.post("/v1/translate/text", authoring, async (req): Promise<TranslateTextResult> => {
    const body = parseBody(TranslateTextRequest, req.body);
    const opts = {
      target: body.target,
      source: body.source,
      formality: body.formality,
      context: body.context || undefined,
    };
    return run(req, async (tx, deepl) => {
      if (body.markdown)
        return { text: await translateMarkdown(tx, req.user.tid, deepl, body.text, opts), detectedSource: null };
      // Not cached: the detected language is only known from DeepL's answer.
      const [r] = await deepl.translate([body.text], opts);
      return { text: r!.text, detectedSource: r!.detected };
    });
  });
}

/** A lesson in another language. */
function registerLessonTranslation(app: FastifyInstance, ctx: TranslationContext) {
  const { authoring, run } = ctx;
  /** A lesson in another language: its text replaced, or a translated copy at the end of its section. */
  app.post("/v1/learning-objects/:id/translate", authoring, async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const body = parseBody(TranslateLessonRequest, req.body);
    const tenantId = req.user.tid;
    const learningObject = await run(req, async (tx, deepl) => {
      const lo = await repo.getLearningObject(tx, id);
      if (!lo) throw notFound("learning object");
      if (!translatableTypes.includes(lo.type))
        throw new HttpError(400, "not_translatable", "this kind of lesson has no text to translate");
      // A video belongs to one lesson: its questions can be translated in place, not copied.
      if (lo.type === "video" && body.mode === "copy")
        throw new HttpError(400, "not_translatable", "translate a video lesson's questions in place");
      const translated = await translateLesson(tx, tenantId, deepl, lo, {
        target: body.target,
        source: body.source,
        formality: body.formality,
      });
      const content = validateContent(lo.type, translated.content);
      const result =
        body.mode === "replace"
          ? await repo.updateLearningObject(tx, id, { title: translated.title, content })
          : await repo.addLearningObject(tx, {
              tenantId,
              moduleId: lo.moduleId,
              type: lo.type,
              title: translated.title,
              durationSeconds: lo.durationSeconds,
              skillTags: lo.skillTags,
              content,
            });
      const courseId = (await repo.courseIdForModule(tx, lo.moduleId))!;
      await appendEvent(tx, tenantId, "course.updated", { courseId }, `courses/${courseId}`);
      return result;
    });
    return reply.status(body.mode === "copy" ? 201 : 200).send({ learningObject });
  });
}

// ── Video subtitles ─────────────────────────────────────────────────────

/** A video's subtitles translated into another language, and a language's subtitles deleted. */
function registerCaptionTranslation(app: FastifyInstance, ctx: TranslationContext) {
  const { sql, authoring, run } = ctx;
  app.post("/v1/videos/:id/captions/translate", authoring, async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const body = parseBody(TranslateCaptionsRequest, req.body);
    const track = await run(req, async (tx, deepl) => {
      const [asset] = await tx`select 1 from video_assets where id = ${id}`;
      if (!asset) throw notFound("video");
      return translateCaptions(tx, {
        tenantId: req.user.tid,
        deepl,
        videoAssetId: id,
        opts: body,
        userId: req.user.sub,
      });
    });
    return { track };
  });

  app.delete("/v1/videos/:id/captions/:language", authoring, async (req, reply) => {
    const { id, language } = z.object({ id: z.uuid(), language: z.string().min(2).max(10) }).parse(req.params);
    await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx`
      delete from video_caption_tracks where video_asset_id = ${id} and language = ${language.toUpperCase()}
    `,
    );
    return reply.status(204).send();
  });
}

// ── Whole courses ───────────────────────────────────────────────────────

/** Copies of whole courses in another language: started here, made by a worker, listed per course. */
function registerCourseTranslation(app: FastifyInstance, ctx: TranslationContext) {
  const { sql, authoring, run } = ctx;
  const JOB_SELECT = (tx: Tx) => tx`
    select j.id, j.source_course_id, j.target_course_id, c.title as target_title, j.target, j.status, j.error, j.created_at, j.updated_at
    from course_translations j left join courses c on c.id = j.target_course_id
  `;
  const toJob = (
    r: Omit<CourseTranslationView, "createdAt" | "updatedAt"> & { createdAt: Date; updatedAt: Date },
  ): CourseTranslationView => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  });

  /** Starts a copy of the course in another language; a worker makes it (see CourseTranslationRunner). */
  app.post("/v1/courses/:id/translate", authoring, async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const body = parseBody(TranslateCourseRequest, req.body);
    const job = await run(req, async (tx) => {
      const [course] = await tx`select 1 from courses where id = ${id}`;
      if (!course) throw notFound("course");
      const [row] = await tx<{ id: string }[]>`
        insert into course_translations (tenant_id, source_course_id, target, source, formality, created_by)
        values (${req.user.tid}, ${id}, ${body.target}, ${body.source}, ${body.formality}, ${req.user.sub})
        returning id
      `;
      const [view] = await tx<Parameters<typeof toJob>[0][]>`${JOB_SELECT(tx)} where j.id = ${row!.id}`;
      return toJob(view!);
    });
    return reply.status(201).send({ translation: job });
  });

  app.get("/v1/courses/:id/translations", authoring, async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) =>
        tx<
          Parameters<typeof toJob>[0][]
        >`${JOB_SELECT(tx)} where j.source_course_id = ${id} order by j.created_at desc limit 20`,
    );
    return { translations: rows.map(toJob) };
  });
}
