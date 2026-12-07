/** The media pipeline: queued jobs that probe, transcode, picture, transcribe and index uploaded films. */
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EditSegment, TranscriptSegment } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { appendEvent } from "../events/outbox.js";
import type { ObjectStore } from "../storage/store.js";
import { markDerivedFile, markDerivedMedia, type ContentCredentialsConfig } from "./provenance.js";
import { parseCaptions } from "./captions.js";
import { generateChapters } from "./chapters.js";
import { extractAudio, probe, renderParts, thumbnail, transcodeHls, waveform, type ProbeResult } from "./ffmpeg.js";
import { textSearchConfig } from "./language.js";
import type { TranscriptionProvider } from "./transcription.js";

/** `render` only runs for edited versions (jobs queued from it); uploads start at `probe`. */
export const STEPS = ["render", "probe", "transcode", "thumbnail", "waveform", "transcript", "finalize"] as const;
/** One step of a media job. */
export type Step = (typeof STEPS)[number];

interface Logger {
  info(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

interface JobRow {
  id: string;
  tenantId: string;
  videoAssetId: string;
  fromStep: Step;
  completedSteps: Step[];
  attempts: number;
  maxAttempts: number;
}

interface AssetRow {
  id: string;
  tenantId: string;
  learningObjectId: string | null;
  status: string;
  language: string;
  sourceKey: string | null;
  captionsKey: string | null;
  durationMs: number | null;
  edits: EditSegment[] | null;
  /** Off: no speech recognition (a clip only to be shown); uploaded captions still count. */
  transcribe: boolean;
  /** Made by a model: an AI avatar's provider, or "other". */
  aiProvider: string | null;
}

/** What a job's steps share: the asset, where its files go, the work folder and the source and probe of the film. */
interface StepContext {
  asset: AssetRow;
  prefix: string;
  work: string;
  ctx: { tenantId: string };
  source: () => string;
  getProbe: () => Promise<ProbeResult>;
}

/** Where an asset's files lie in the store. */
export const assetPrefix = (tenantId: string, assetId: string) => `videos/${tenantId}/${assetId}`;

const LEASE = "30 minutes";

/** Queues a pipeline run for an asset, optionally resuming from a later step. */
export async function enqueueMediaJob(
  tx: Tx,
  tenantId: string,
  videoAssetId: string,
  fromStep: Step = "probe",
): Promise<void> {
  await tx`insert into media_jobs (tenant_id, video_asset_id, from_step) values (${tenantId}, ${videoAssetId}, ${fromStep})`;
}

/**
 * Streams made by a newer ffmpeg before the HLS commands ran in the rendition's folder lack their
 * init.mp4 and stop after the first seconds. Runs once at start-up (as the table owner, across
 * organisations) and processes those videos again from their source.
 */
export async function repairStreamsWithoutInit(
  sql: Sql,
  store: ObjectStore,
  log: { info(obj: unknown, msg?: string): void },
): Promise<number> {
  const assets = await sql<{ id: string; tenantId: string; hlsKey: string }[]>`
    select v.id, v.tenant_id, v.hls_key from video_assets v
    where v.status = 'ready' and v.hls_key is not null and v.source_key is not null
      and not exists (select 1 from media_jobs j where j.video_asset_id = v.id and j.status in ('queued', 'running'))
  `;
  let repaired = 0;
  for (const a of assets) {
    const master = await store.get(a.hlsKey);
    if (!master) continue;
    let text = "";
    for await (const chunk of master) text += chunk.toString();
    const dir = a.hlsKey.slice(0, a.hlsKey.lastIndexOf("/"));
    const renditions = text
      .split("\n")
      .filter((l) => l.trim() && !l.startsWith("#"))
      .map((l) => l.trim().replace(/\/index\.m3u8$/, ""));
    const missing = await Promise.all(renditions.map(async (r) => (await store.size(`${dir}/${r}/init.mp4`)) === null));
    if (missing.some(Boolean)) {
      await sql`insert into media_jobs (tenant_id, video_asset_id, from_step) values (${a.tenantId}, ${a.id}, 'probe')`;
      repaired++;
    }
  }
  if (repaired) log.info({ videos: repaired }, "processing videos again whose streams lacked init.mp4");
  return repaired;
}

/**
 * Video processing pipeline (HLD §8.3): (render an edited version →) probe → HLS
 * transcode → thumbnail → waveform → transcript + chapters + search index → finalize. Each completed step is
 * checkpointed, so a retry resumes where the last attempt failed. Jobs are
 * claimed with SKIP LOCKED under a lease, so any number of workers can run and
 * a crashed worker's job is picked up again when its lease expires.
 */
export class MediaPipeline {
  private running = false;
  private loops: Promise<void>[] = [];

  constructor(
    private readonly deps: {
      sql: Sql;
      store: ObjectStore;
      transcriber: TranscriptionProvider;
      /** The organisation's own speech recognition, when it has one (else `transcriber`). */
      speech?: { forTenant(tenantId: string): Promise<TranscriptionProvider | null> };
      log: Logger;
      /** For the Content Credentials of what is made from an AI-made recording (ADR 0317). */
      config?: ContentCredentialsConfig;
      pollMs?: number;
      retryBaseMs?: number;
    },
  ) {}

  /** Claims and runs one job. Resolves to false when nothing was due. */
  async processNext(): Promise<boolean> {
    const job = await this.claim();
    if (!job) return false;
    await this.run(job);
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
              this.deps.log.error({ err }, "media worker error");
            }
            if (!worked && this.running) await new Promise((r) => setTimeout(r, this.deps.pollMs ?? 1000));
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

  private async claim(): Promise<JobRow | null> {
    // Runs as the table owner: the worker serves every tenant. Only one job per asset runs at a time.
    const [job] = await this.deps.sql<JobRow[]>`
      update media_jobs set status = 'running', attempts = attempts + 1,
        locked_until = now() + ${LEASE}::interval, updated_at = now()
      where id = (
        select j.id from media_jobs j
        where ((j.status = 'queued' and j.run_after <= now()) or (j.status = 'running' and j.locked_until < now()))
          and not exists (
            select 1 from media_jobs o
            where o.video_asset_id = j.video_asset_id and o.id <> j.id
              and o.status = 'running' and o.locked_until >= now()
          )
        order by j.run_after, j.created_at
        limit 1
        for update skip locked
      )
      returning id, tenant_id, video_asset_id, from_step, completed_steps, attempts, max_attempts
    `;
    return job ?? null;
  }

  private async run(job: JobRow): Promise<void> {
    const { sql, log } = this.deps;
    const ctx = { tenantId: job.tenantId };
    const work = await mkdtemp(join(tmpdir(), "academy-media-"));
    let probeInfo: ProbeResult | undefined;
    try {
      const asset = await this.asset(job);
      const prefix = assetPrefix(job.tenantId, job.videoAssetId);
      // A sealed source is opened into the work folder (ADR 0448), which goes when the job ends.
      let src = asset.sourceKey ? await this.deps.store.localCopy(asset.sourceKey, work) : null;
      const source = () => {
        if (!src) throw new Error("source file missing");
        return src;
      };
      const getProbe = async () => (probeInfo ??= await probe(source()));
      const stepContext: StepContext = { asset, prefix, work, ctx, source, getProbe };

      if (job.fromStep === "probe" || job.fromStep === "render") {
        await withTenant(
          sql,
          ctx,
          (tx) =>
            tx`update video_assets set status = 'processing', error = null, updated_at = now() where id = ${asset.id}`,
        );
      }

      for (const step of STEPS.slice(STEPS.indexOf(job.fromStep))) {
        if (job.completedSteps.includes(step)) continue;
        log.info({ job: job.id, asset: asset.id, step }, "media step");
        switch (step) {
          case "render":
            src = await this.render(asset, work);
            break;
          case "probe": {
            const info = await getProbe();
            await withTenant(
              sql,
              ctx,
              (tx) => tx`
              update video_assets set duration_ms = ${info.durationMs}, width = ${info.hasVideo ? info.width : null},
                height = ${info.hasVideo ? info.height : null}, kind = ${info.hasVideo ? "video" : "audio"}, updated_at = now()
              where id = ${asset.id}
            `,
            );
            break;
          }
          case "transcode": {
            const out = join(work, "hls");
            const master = await transcodeHls(source(), out, await getProbe());
            await this.deps.store.deletePrefix(`${prefix}/hls`);
            await this.deps.store.putDirectory(`${prefix}/hls`, out);
            await withTenant(
              sql,
              ctx,
              (tx) => tx`update video_assets set hls_key = ${`${prefix}/hls/${master}`} where id = ${asset.id}`,
            );
            break;
          }
          case "thumbnail":
            await this.thumbnailStep(stepContext);
            break;
          case "waveform":
            await this.waveformStep(stepContext);
            break;
          case "transcript": {
            const durationMs = asset.durationMs ?? (await getProbe()).durationMs;
            const segments = await this.transcript(asset, source(), work);
            await this.index(asset, segments, durationMs);
            break;
          }
          case "finalize":
            await this.finalize(job);
            break;
        }
        await sql`update media_jobs set completed_steps = array_append(completed_steps, ${step}), updated_at = now() where id = ${job.id}`;
        job.completedSteps.push(step);
      }
      await sql`update media_jobs set status = 'done', locked_until = null, updated_at = now() where id = ${job.id}`;
    } catch (err) {
      await this.fail(job, err);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  }

  /** A frame of the film as its thumbnail; none for a sound. */
  private async thumbnailStep({ asset, prefix, work, ctx, source, getProbe }: StepContext): Promise<void> {
    if (!(await getProbe()).hasVideo) return;
    const out = join(work, "thumb.jpg");
    await thumbnail(source(), out, await getProbe());
    // A frame of an AI-made film is AI-made, and says so itself (ADR 0317).
    const frame = await readFile(out);
    await this.deps.store.put(
      `${prefix}/thumb.jpg`,
      asset.aiProvider && this.deps.config
        ? (
            await markDerivedMedia(this.deps.config, frame, {
              original: { path: source() },
              action: "c2pa.transcoded",
              ai: true,
            })
          ).data
        : frame,
    );
    await withTenant(
      this.deps.sql,
      ctx,
      (tx) => tx`update video_assets set thumbnail_key = ${`${prefix}/thumb.jpg`} where id = ${asset.id}`,
    );
  }

  /** A picture of the sound's waveform; none without sound. */
  private async waveformStep({ asset, prefix, work, ctx, source, getProbe }: StepContext): Promise<void> {
    if (!(await getProbe()).hasAudio) return;
    const out = join(work, "waves.png");
    await waveform(source(), out);
    await this.deps.store.put(`${prefix}/waves.png`, await readFile(out));
    await withTenant(
      this.deps.sql,
      ctx,
      (tx) => tx`update video_assets set waveform_key = ${`${prefix}/waves.png`} where id = ${asset.id}`,
    );
  }

  private async asset(job: JobRow): Promise<AssetRow> {
    const [asset] = await withTenant(
      this.deps.sql,
      { tenantId: job.tenantId },
      (tx) =>
        tx<AssetRow[]>`
        select id, tenant_id, learning_object_id, status, language, source_key, captions_key, duration_ms, edits, transcribe, ai_provider
        from video_assets where id = ${job.videoAssetId}
      `,
    );
    if (!asset) throw new Error("video asset no longer exists");
    return asset;
  }

  /**
   * Renders an edited version from its parts and stores it as the asset's source, so the rest of
   * the pipeline treats it like an upload. Returns the local path of the new source.
   */
  private async render(asset: AssetRow, work: string): Promise<string> {
    if (!asset.edits?.length) throw new Error("nothing to render");
    const ids = [...new Set(asset.edits.map((e) => e.assetId))];
    const sources = await withTenant(
      this.deps.sql,
      { tenantId: asset.tenantId },
      (tx) =>
        tx<{ id: string; sourceKey: string | null }[]>`select id, source_key from video_assets where id in ${tx(ids)}`,
    );
    const infos = new Map<string, { path: string; info: ProbeResult }>();
    for (const id of ids) {
      const key = sources.find((x) => x.id === id)?.sourceKey;
      if (!key) throw new Error("a recording this version is cut from no longer exists");
      const path = await this.deps.store.localCopy(key, work);
      infos.set(id, { path, info: await probe(path) });
    }
    const parts = asset.edits.map((e) => ({ ...infos.get(e.assetId)!, startMs: e.startMs, endMs: e.endMs }));
    const out = join(work, parts[0]!.info.hasVideo ? "render.mp4" : "render.mp3");
    await renderParts(parts, out);
    const key = `${assetPrefix(asset.tenantId, asset.id)}/source`;
    // Cut from an AI-made recording: the new file says so itself (ADR 0317), signed where it lies,
    // whatever its size (ADR 0320).
    // The recordings it is cut from are its ingredients, the first one its parent (ADR 0385).
    const signed =
      asset.aiProvider && this.deps.config
        ? (
            await markDerivedFile(
              this.deps.config,
              out,
              `${out}.signed`,
              ids.map((id) => infos.get(id)!.path),
            )
          ).signed
        : null;
    const { bytes: size } = await this.deps.store.put(key, createReadStream(signed ?? out));
    // Sound-only cuts are MP3: a format the platform signs (ADR 0426).
    const contentType = parts[0]!.info.hasVideo ? "video/mp4" : "audio/mpeg";
    await withTenant(
      this.deps.sql,
      { tenantId: asset.tenantId },
      (tx) => tx`
      update video_assets set source_key = ${key}, size_bytes = ${size}, content_type = ${contentType}, updated_at = now()
      where id = ${asset.id}
    `,
    );
    return this.deps.store.localCopy(key, work);
  }

  /** Uploaded captions win over speech recognition: they are usually human-checked. */
  private async transcript(asset: AssetRow, src: string, work: string): Promise<TranscriptSegment[]> {
    if (asset.captionsKey) {
      const stream = await this.deps.store.get(asset.captionsKey);
      if (stream) {
        const chunks: Buffer[] = [];
        for await (const c of stream) chunks.push(c as Buffer);
        return parseCaptions(Buffer.concat(chunks).toString("utf8"));
      }
    }
    if (!asset.transcribe) return [];
    const transcriber = this.deps.speech ? await this.deps.speech.forTenant(asset.tenantId) : this.deps.transcriber;
    if (!transcriber || transcriber.name === "none") return [];
    const audio = join(work, "audio.mp3");
    await extractAudio(src, audio);
    return transcriber.transcribe(audio, asset.language);
  }

  private async index(asset: AssetRow, segments: TranscriptSegment[], durationMs: number): Promise<void> {
    const chapters = generateChapters(segments, durationMs);
    const lang = textSearchConfig(asset.language);
    await withTenant(this.deps.sql, { tenantId: asset.tenantId }, async (tx) => {
      await tx`delete from transcript_segments where video_asset_id = ${asset.id}`;
      await tx`delete from chapters where video_asset_id = ${asset.id}`;
      // Batched inserts keep long transcripts to a handful of round trips.
      for (let i = 0; i < segments.length; i += 500) {
        const rows = segments.slice(i, i + 500).map((s, j) => ({
          tenant_id: asset.tenantId,
          video_asset_id: asset.id,
          seq: i + j,
          start_ms: s.startMs,
          end_ms: s.endMs,
          text: s.text,
          lang,
        }));
        await tx`insert into transcript_segments ${tx(rows)}`;
      }
      if (chapters.length) {
        const rows = chapters.map((c) => ({
          tenant_id: asset.tenantId,
          video_asset_id: asset.id,
          position: c.position,
          start_ms: c.startMs,
          end_ms: c.endMs,
          title: c.title,
        }));
        await tx`insert into chapters ${tx(rows)}`;
      }
    });
  }

  private async finalize(job: JobRow): Promise<void> {
    await withTenant(this.deps.sql, { tenantId: job.tenantId }, async (tx) => {
      const [asset] = await tx<{ learningObjectId: string | null; durationMs: number }[]>`
        update video_assets set status = 'ready', ready_at = coalesce(ready_at, now()), error = null, updated_at = now()
        where id = ${job.videoAssetId}
        returning learning_object_id, duration_ms
      `;
      const [{ segments, chapters }] = (await tx`
        select (select count(*)::int from transcript_segments where video_asset_id = ${job.videoAssetId}) as segments,
               (select count(*)::int from chapters where video_asset_id = ${job.videoAssetId}) as chapters
      `) as unknown as [{ segments: number; chapters: number }];
      let courseId: string | null = null;
      if (asset?.learningObjectId) {
        const [lo] = await tx<{ courseId: string }[]>`
          update learning_objects lo set duration_seconds = ${Math.round(asset.durationMs / 1000)}
          from course_modules m
          where lo.id = ${asset.learningObjectId} and m.id = lo.module_id
          returning m.course_id
        `;
        courseId = lo?.courseId ?? null;
      }
      await appendEvent(
        tx,
        job.tenantId,
        "video.ready",
        {
          videoAssetId: job.videoAssetId,
          learningObjectId: asset?.learningObjectId ?? null,
          courseId,
          durationMs: asset?.durationMs ?? 0,
          chapterCount: chapters,
          transcriptSegments: segments,
        },
        `videos/${job.videoAssetId}`,
      );
    });
  }

  private async fail(job: JobRow, err: unknown): Promise<void> {
    const message = err instanceof Error ? err.message : String(err);
    const { sql, log } = this.deps;
    log.error({ job: job.id, asset: job.videoAssetId, attempt: job.attempts, err: message }, "media job failed");
    if (job.attempts < job.maxAttempts) {
      const delayMs = (this.deps.retryBaseMs ?? 30_000) * 2 ** (job.attempts - 1);
      await sql`
        update media_jobs set status = 'queued', locked_until = null, last_error = ${message},
          run_after = now() + ${`${delayMs} milliseconds`}::interval, updated_at = now()
        where id = ${job.id}
      `;
      return;
    }
    await sql`update media_jobs set status = 'failed', locked_until = null, last_error = ${message}, updated_at = now() where id = ${job.id}`;
    await withTenant(sql, { tenantId: job.tenantId }, async (tx) => {
      await tx`update video_assets set status = 'failed', error = ${message.slice(0, 500)}, updated_at = now() where id = ${job.videoAssetId}`;
      const [row] = await tx<{ courseId: string | null }[]>`
        select m.course_id from video_assets v
        left join learning_objects lo on lo.id = v.learning_object_id
        left join course_modules m on m.id = lo.module_id
        where v.id = ${job.videoAssetId}
      `;
      await appendEvent(
        tx,
        job.tenantId,
        "video.failed",
        { videoAssetId: job.videoAssetId, courseId: row?.courseId ?? null, error: message.slice(0, 500) },
        `videos/${job.videoAssetId}`,
      );
    });
  }
}
