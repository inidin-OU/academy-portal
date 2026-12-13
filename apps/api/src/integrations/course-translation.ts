/** Translations with DeepL: a video's subtitles, and whole courses copied into another language as new drafts. */
import type postgres from "postgres";
import type { CaptionTrack, Formality, LearningObjectType, TranscriptSegment } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import type { Config } from "../config.js";
import type { Keyring } from "../crypto/keyring.js";
import type { ObjectStore } from "../storage/store.js";
import { appendEvent } from "../events/outbox.js";
import { ensureSkills } from "../adaptive/mastery.js";
import { copyLessonPictures, copyVideoAsset } from "../media/copy.js";
import * as catalog from "../modules/catalog/repo.js";
import { validateContent } from "../modules/catalog/content.js";
import { translateCached, type DeepL } from "./deepl.js";
import { ProviderError } from "./http.js";
import { credentials, deeplClient } from "./settings.js";
import { translatableTypes, translateLesson } from "./translate-content.js";

interface Logger {
  info(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

type Options = { target: string; source: string | null; formality: Formality };

/** Which video's transcript to translate, how, with whose DeepL, and who asked (null: the platform). */
export interface CaptionTranslation {
  tenantId: string;
  deepl: DeepL;
  videoAssetId: string;
  opts: Options;
  userId: string | null;
}

/**
 * A video's transcript as subtitles in another language, kept with the video. Translating again
 * replaces the track (the cache makes unchanged lines free).
 */
export async function translateCaptions(tx: Tx, job: CaptionTranslation): Promise<CaptionTrack> {
  const { tenantId, deepl, videoAssetId, opts, userId } = job;
  const segments = await tx<TranscriptSegment[]>`
    select start_ms, end_ms, text from transcript_segments where video_asset_id = ${videoAssetId} order by seq
  `;
  if (!segments.length) throw new HttpError(409, "no_transcript", "this video has no transcript to translate yet");
  const texts = await translateCached(
    tx,
    tenantId,
    deepl,
    segments.map((s) => s.text),
    opts,
  );
  const track: CaptionTrack = {
    language: opts.target.toUpperCase(),
    segments: segments.map((s, i) => ({ startMs: s.startMs, endMs: s.endMs, text: texts[i]! })),
  };
  await tx`
    insert into video_caption_tracks (video_asset_id, tenant_id, language, segments, created_by)
    values (${videoAssetId}, ${tenantId}, ${track.language}, ${tx.json(track.segments as unknown as postgres.JSONValue)}, ${userId})
    on conflict (video_asset_id, language) do update set segments = excluded.segments, created_by = excluded.created_by, created_at = now()
  `;
  return track;
}

interface JobRow {
  id: string;
  tenantId: string;
  sourceCourseId: string;
  target: string;
  source: string | null;
  formality: Formality;
  attempts: number;
  createdBy: string | null;
}

interface LessonRow {
  id: string;
  moduleId: string;
  type: LearningObjectType;
  title: string;
  durationSeconds: number;
  skillTags: string[];
  content: Record<string, unknown>;
}

/**
 * Deep dives and choices (ADR 0559) come along with a translated copy: their titles and the ways' invitations
 * translated, anchored at the copies of their module and lesson.
 */
async function copyBranches(
  tx: Tx,
  to: { tenantId: string; deepl: DeepL; opts: Options },
  course: { from: string; to: string },
  modules: {
    id: string;
    branchPointId: string | null;
    teaser: string;
    recommended: boolean;
    linkedCourseId: string | null;
    linkedVersionId: string | null;
  }[],
  copies: { newModule: ReadonlyMap<string, string>; newLesson: ReadonlyMap<string, string> },
): Promise<void> {
  const points = await tx<catalog.BranchPointInput[]>`
    select id, kind, title, min_count, anchor_module_id, anchor_learning_object_id, proposed
    from course_branch_points where course_id = ${course.from} order by position
  `;
  const ways = modules.filter((m) => m.branchPointId);
  if (!points.length) return;
  const texts = await translateCached(
    tx,
    to.tenantId,
    to.deepl,
    [...ways.map((w) => w.teaser), ...points.map((p) => p.title)],
    to.opts,
  );
  await catalog.copyBranchPoints(tx, to.tenantId, course.to, {
    points: points.map((p, i) => ({ ...p, title: (texts[ways.length + i] ?? p.title).slice(0, 200) })),
    ways: ways.map((w, i) => ({ ...w, teaser: (texts[i] ?? w.teaser).slice(0, 500) })),
    ...copies,
  });
}

/** A course's modules in order, with what makes a module a way of a deep dive or choice, or a link (ADR 0559). */
const modulesOf = (tx: Tx, courseId: string) =>
  tx<
    {
      id: string;
      title: string;
      branchPointId: string | null;
      teaser: string;
      recommended: boolean;
      linkedCourseId: string | null;
      linkedVersionId: string | null;
    }[]
  >`
    select id, title, branch_point_id, teaser, recommended, linked_course_id, linked_version_id
    from course_modules where course_id = ${courseId} order by position
  `;

const MAX_ATTEMPTS = 5;

/**
 * Copies whole courses into another language as new drafts: titles, summary, sections and every
 * lesson's text (see translateLesson); videos are copied with their subtitles translated, and
 * presentations and packages are reused as they are. One transaction per course, so a course
 * appears complete or not at all. Jobs are claimed with SKIP LOCKED under a lease.
 */
export class CourseTranslationRunner {
  private running = false;
  private loops: Promise<void>[] = [];

  constructor(
    private readonly deps: {
      sql: Sql;
      store: ObjectStore;
      keyring: Keyring;
      config: Config;
      log: Logger;
      pollMs?: number;
    },
  ) {}

  async processNext(): Promise<boolean> {
    const [job] = await this.deps.sql<JobRow[]>`
      update course_translations set status = 'running', locked_until = now() + interval '30 minutes', updated_at = now()
      where id = (
        select id from course_translations
        where status in ('queued', 'running') and run_after <= now() and (locked_until is null or locked_until < now())
        order by run_after limit 1 for update skip locked
      )
      returning id, tenant_id, source_course_id, target, source, formality, attempts, created_by
    `;
    if (!job) return false;
    try {
      const targetCourseId = await withTenant(this.deps.sql, { tenantId: job.tenantId }, (tx) => this.copy(tx, job));
      await withTenant(
        this.deps.sql,
        { tenantId: job.tenantId },
        (tx) => tx`
        update course_translations set status = 'done', target_course_id = ${targetCourseId}, error = null, locked_until = null, updated_at = now()
        where id = ${job.id}
      `,
      );
      this.deps.log.info({ job: job.id, course: targetCourseId }, "course translated");
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      const retry =
        (!(err instanceof ProviderError) || err.transient) &&
        !(err instanceof HttpError) &&
        job.attempts + 1 < MAX_ATTEMPTS;
      this.deps.log.error({ job: job.id, err: message, retry }, "course translation failed");
      await withTenant(
        this.deps.sql,
        { tenantId: job.tenantId },
        (tx) => tx`
        update course_translations set status = ${retry ? "queued" : "failed"}, error = ${message}, attempts = attempts + 1,
          run_after = now() + ${`${Math.min(1800, 60 * 2 ** job.attempts)} seconds`}::interval, locked_until = null, updated_at = now()
        where id = ${job.id}
      `,
      );
    }
    return true;
  }

  start(concurrency: number): void {
    this.running = true;
    for (let i = 0; i < concurrency; i++) {
      this.loops.push(
        (async () => {
          while (this.running) {
            let worked = false;
            try {
              worked = await this.processNext();
            } catch (err) {
              this.deps.log.error({ err }, "course translation worker error");
            }
            if (!worked && this.running) await new Promise((r) => setTimeout(r, this.deps.pollMs ?? 3000));
          }
        })(),
      );
    }
  }

  async stop(): Promise<void> {
    this.running = false;
    await Promise.all(this.loops);
    this.loops = [];
  }

  private async copy(tx: Tx, job: JobRow): Promise<string> {
    const creds = await credentials(tx, job.tenantId, this.deps.keyring, "deepl");
    if (!creds) throw new HttpError(409, "not_connected", "DeepL is no longer connected");
    if (!job.createdBy)
      throw new HttpError(409, "no_author", "the person who asked for this translation no longer exists");
    const deepl = deeplClient(this.deps.config, creds.apiKey);
    const opts: Options = { target: job.target, source: job.source, formality: job.formality };

    const [course] = await tx<
      { title: string; summary: string }[]
    >`select title, summary from courses where id = ${job.sourceCourseId}`;
    if (!course) throw new HttpError(404, "not_found", "the course no longer exists");
    const modules = await modulesOf(tx, job.sourceCourseId);
    const lessons = modules.length
      ? await tx<LessonRow[]>`
          select id, module_id, type, title, duration_seconds, skill_tags, content from learning_objects
          where module_id in ${tx(modules.map((m) => m.id))} order by position
        `
      : [];

    const heads = await translateCached(
      tx,
      job.tenantId,
      deepl,
      [course.title, course.summary, ...modules.map((m) => m.title)],
      opts,
    );
    const newModule = new Map<string, string>();
    const newLesson = new Map<string, string>();
    const created = await catalog.createCourse(tx, {
      tenantId: job.tenantId,
      title: heads[0]!.slice(0, 200),
      summary: heads[1]!.slice(0, 2000),
      createdBy: job.createdBy,
    });
    // The translation looks like its source: the same design (ADR 0590).
    await tx`
      update courses c set design_id = s.design_id, design = s.design
      from courses s where c.id = ${created.id} and s.id = ${job.sourceCourseId}`;
    await appendEvent(
      tx,
      job.tenantId,
      "course.created",
      { courseId: created.id, title: created.title, createdBy: job.createdBy },
      `courses/${created.id}`,
    );

    const pictures = new Map<string, string>();
    for (const [mi, m] of modules.entries()) {
      const module = await catalog.addModule(tx, {
        tenantId: job.tenantId,
        courseId: created.id,
        title: heads[2 + mi]!.slice(0, 200),
      });
      newModule.set(m.id, module.id);
      for (const lo of lessons.filter((l) => l.moduleId === m.id)) {
        const translated = translatableTypes.includes(lo.type)
          ? await translateLesson(tx, job.tenantId, deepl, lo, opts)
          : {
              title: (await translateCached(tx, job.tenantId, deepl, [lo.title], opts))[0]!.slice(0, 200),
              content: lo.content,
            };
        // A video belongs to one lesson: the copy gets its own (processed again), with subtitles in the new language.
        const videoAssetId =
          lo.type === "video" && typeof lo.content.videoAssetId === "string" ? lo.content.videoAssetId : null;
        // The pictures its text shows get copies of their own in the new course (ADR 0562).
        const content = await copyLessonPictures(tx, this.deps.store, {
          tenantId: job.tenantId,
          courseId: created.id,
          content: validateContent(
            lo.type,
            lo.type === "video" ? { ...translated.content, videoAssetId: undefined } : translated.content,
          ),
          copied: pictures,
        });
        const added = await catalog.addLearningObject(tx, {
          tenantId: job.tenantId,
          moduleId: module.id,
          type: lo.type,
          title: translated.title,
          durationSeconds: lo.durationSeconds,
          skillTags: lo.skillTags,
          content,
        });
        newLesson.set(lo.id, added.id);
        if (videoAssetId) {
          const copyId = await this.copyVideo(tx, job, videoAssetId, added.id, { deepl, opts });
          if (copyId)
            await catalog.updateLearningObject(tx, added.id, { content: { ...content, videoAssetId: copyId } });
        }
        await ensureSkills(tx, job.tenantId, lo.skillTags);
      }
    }
    await copyBranches(
      tx,
      { tenantId: job.tenantId, deepl, opts },
      { from: job.sourceCourseId, to: created.id },
      modules,
      {
        newModule,
        newLesson,
      },
    );
    await appendEvent(tx, job.tenantId, "course.updated", { courseId: created.id }, `courses/${created.id}`);
    return created.id;
  }

  /** A copy of a lesson's video for the new course, with its subtitles in the target language. */
  private async copyVideo(
    tx: Tx,
    job: JobRow,
    assetId: string,
    learningObjectId: string,
    { deepl, opts }: { deepl: DeepL; opts: Options },
  ): Promise<string | null> {
    const copyId = await copyVideoAsset(tx, this.deps.store, {
      tenantId: job.tenantId,
      assetId,
      learningObjectId,
      createdBy: job.createdBy!,
    });
    if (!copyId) return null;
    const copy = { id: copyId };

    // Subtitles in the course's new language, timed like the original's transcript.
    const [hasTranscript] = await tx`select 1 from transcript_segments where video_asset_id = ${assetId} limit 1`;
    if (hasTranscript) {
      const track = await translateCaptions(tx, {
        tenantId: job.tenantId,
        deepl,
        videoAssetId: assetId,
        opts,
        userId: job.createdBy,
      });
      await tx`
        insert into video_caption_tracks (video_asset_id, tenant_id, language, segments, created_by)
        values (${copy!.id}, ${job.tenantId}, ${track.language}, ${tx.json(track.segments as unknown as postgres.JSONValue)}, ${job.createdBy})
      `;
    }
    return copy!.id;
  }
}
