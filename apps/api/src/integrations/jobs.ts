/**
 * The AI video job runner: claims jobs, checks consent, and walks each through submit, poll and import.
 * The provider-specific submit and poll steps live in ./jobs/.
 */
import type postgres from "postgres";
import { withTenant, type Sql } from "../db/client.js";
import type { Keyring } from "../crypto/keyring.js";
import type { Config } from "../config.js";
import type { ObjectStore } from "../storage/store.js";
import { ingestVideo } from "../media/ingest.js";
import { markAiStream } from "../media/provenance.js";
import { download, downloadText, ProviderError } from "./http.js";
import { credentials, type Credentials } from "./settings.js";
import { jobLikenessRefs, revokedLikeness, sourceVoiceRefs } from "../policy/likeness.js";
import { JobFailed, type JobContext, type JobRow, type JobState } from "./jobs/common.js";
import { heygenJobIds } from "./jobs/heygen-submit.js";
import { synthesiaJobIds } from "./jobs/synthesia-submit.js";
import { heygenResults, synthesiaResults } from "./jobs/poll.js";

interface Logger {
  info(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

const LEASE = "15 minutes";
const MAX_ATTEMPTS = 8;
/** Generation takes minutes per minute of video; jobs still unfinished after this are given up. */
const GIVE_UP_HOURS = 12;

/** Seconds until the next look at the provider: 15 s, growing to 2 min. */
export const pollDelay = (polls: number) => Math.round(Math.min(120, 15 * 1.4 ** polls));

const sec = (n: number) => `${n} seconds`;

/**
 * Runs AI video jobs: hands each to its provider, waits for it (a webhook wakes the job early;
 * otherwise it asks every little while), then downloads every finished video with its subtitles
 * into the media library, marked as AI-generated. Provider links expire, so results are imported
 * at once. Jobs are claimed with SKIP LOCKED under a lease, like the media pipeline.
 */
export class AvatarJobRunner {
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
              this.deps.log.error({ err }, "AI video worker error");
            }
            if (!worked && this.running) await new Promise((r) => setTimeout(r, this.deps.pollMs ?? 2000));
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
    // Runs as the table owner: the worker serves every tenant.
    const [job] = await this.deps.sql<JobRow[]>`
      update avatar_jobs set locked_until = now() + ${LEASE}::interval, updated_at = now()
      where id = (
        select id from avatar_jobs
        where status in ('queued', 'running', 'importing') and run_after <= now() and (locked_until is null or locked_until < now())
        order by run_after
        limit 1
        for update skip locked
      )
      returning *
    `;
    return job ?? null;
  }

  private tx<T>(job: JobRow, fn: Parameters<typeof withTenant<T>>[2]) {
    return withTenant<T>(this.deps.sql, { tenantId: job.tenantId }, fn);
  }

  /** What the provider parts use: settings, the object store and the tenant transaction. */
  private ctx(): JobContext {
    return { config: this.deps.config, store: this.deps.store, tx: (job, fn) => this.tx(job, fn) };
  }

  private async run(job: JobRow): Promise<void> {
    try {
      const creds = await this.tx(job, (tx) => credentials(tx, job.tenantId, this.deps.keyring, job.provider));
      if (!creds) throw new JobFailed(`${job.provider} is no longer connected (Admin → Integrations)`);
      // A consent revoked after the job was queued stops it: not handed to the provider, nothing imported (ADR 0288).
      // A translation or dubbing re-voices the person in the source video: their revocation stops it too (ADR 0315).
      const revoked = await this.tx(job, async (tx) => {
        const refs = jobLikenessRefs(job.request);
        if (job.request.kind === "translation" || job.request.kind === "dubbing")
          refs.push(...(await sourceVoiceRefs(tx, job.request.videoAssetId)).refs);
        return revokedLikeness(tx, refs);
      });
      if (revoked.length)
        throw new JobFailed(
          `the person shown revoked their consent: the ${revoked[0]!.kind} ${revoked[0]!.externalId} can't be used any more`,
        );
      if (job.status === "queued") await this.submit(job, creds);
      else if (job.status === "running") await this.poll(job, creds);
      else await this.importResults(job);
    } catch (err) {
      await this.fail(job, err);
    }
  }

  /** Hands the job to the provider. */
  private async submit(job: JobRow, creds: Credentials): Promise<void> {
    const uploaded: string[] = [];
    const ids =
      job.provider === "heygen"
        ? await heygenJobIds(this.ctx(), job, creds, uploaded)
        : await synthesiaJobIds(this.ctx(), job, creds);
    const submitted: JobState = uploaded.length ? { ...job.state, uploadedAssets: uploaded } : job.state;
    await this.tx(
      job,
      (tx) => tx`
      update avatar_jobs set status = 'running', external_ids = ${tx.array(ids)}, polls = 0, attempts = 0, state = ${tx.json(submitted as unknown as postgres.JSONValue)},
        run_after = now() + ${sec(20)}::interval, locked_until = null, updated_at = now()
      where id = ${job.id}
    `,
    );
  }

  /** Asks the provider how far it is; once everything is done, imports the results. */
  private async poll(job: JobRow, creds: Credentials): Promise<void> {
    const req = job.request;
    const lang = "language" in req ? req.language : "en";
    const state: JobState = { ...job.state };
    const input = { config: this.deps.config, job, creds, state, lang };
    const results = job.provider === "heygen" ? await heygenResults(input) : await synthesiaResults(input);

    if (results) {
      const next = { ...state, results, imported: 0 };
      await this.tx(
        job,
        (tx) => tx`
        update avatar_jobs set status = 'importing', state = ${tx.json(next as unknown as postgres.JSONValue)}, updated_at = now() where id = ${job.id}
      `,
      );
      await this.importResults({ ...job, status: "importing", state: next });
      return;
    }
    if (Date.now() - job.createdAt.getTime() > GIVE_UP_HOURS * 3600_000)
      throw new JobFailed("the provider did not finish in time");
    await this.tx(
      job,
      (tx) => tx`
      update avatar_jobs set polls = polls + 1, state = ${tx.json(state as unknown as postgres.JSONValue)}, attempts = 0,
        run_after = now() + ${sec(pollDelay(job.polls))}::interval, locked_until = null, updated_at = now()
      where id = ${job.id}
    `,
    );
  }

  /** Downloads the finished videos (and subtitles) into the library, one at a time, resuming where it stopped. */
  private async importResults(job: JobRow): Promise<void> {
    if (!job.createdBy) throw new JobFailed("the person who asked for this video no longer exists");
    const results = job.state.results ?? [];
    const provider = job.provider === "heygen" ? "HeyGen" : "Synthesia";
    for (let i = job.state.imported ?? 0; i < results.length; i++) {
      const r = results[i]!;
      const captions = r.captionsUrl ? await downloadText(provider, r.captionsUrl) : null;
      const file = await download(provider, r.url);
      const { videoAssetId } = await ingestVideo(this.deps.sql, this.deps.store, {
        tenantId: job.tenantId,
        userId: job.createdBy,
        learningObjectId: null,
        filename: `${r.title}.mp4`.slice(0, 255),
        contentType: file.contentType.startsWith("video/") ? file.contentType.split(";")[0]! : "video/mp4",
        language: r.language,
        // Made by the AI: Content Credentials go into the file where they are set up (Art. 50 (2) AI Act, ADR 0290).
        body: await markAiStream(this.deps.config, file.body, { generator: provider, kind: "avatarVideo" }),
        maxBytes: this.deps.config.maxUploadBytes,
        title: r.title.slice(0, 200),
        aiProvider: job.provider,
        captions,
      });
      await this.tx(
        job,
        (tx) => tx`
        update avatar_jobs set video_asset_ids = array_append(video_asset_ids, ${videoAssetId}::uuid),
          state = jsonb_set(state, '{imported}', to_jsonb(${i + 1}::int)), updated_at = now()
        where id = ${job.id}
      `,
      );
    }
    await this.tx(
      job,
      (tx) => tx`
      update avatar_jobs set status = 'done', locked_until = null, error = null, updated_at = now() where id = ${job.id}
    `,
    );
    this.deps.log.info({ job: job.id, videos: results.length }, "AI video imported");
  }

  private async fail(job: JobRow, err: unknown): Promise<void> {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    const transient = !(err instanceof JobFailed) && (!(err instanceof ProviderError) || err.transient);
    if (transient && job.attempts + 1 < MAX_ATTEMPTS) {
      const delay = Math.min(1800, 30 * 2 ** job.attempts);
      this.deps.log.error({ job: job.id, attempt: job.attempts + 1, err: message }, "AI video job will retry");
      await this.tx(
        job,
        (tx) => tx`
        update avatar_jobs set attempts = attempts + 1, error = ${message}, run_after = now() + ${sec(delay)}::interval,
          locked_until = null, updated_at = now()
        where id = ${job.id}
      `,
      );
      return;
    }
    this.deps.log.error({ job: job.id, err: message }, "AI video job failed");
    await this.tx(
      job,
      (tx) => tx`
      update avatar_jobs set status = 'failed', error = ${message}, locked_until = null, updated_at = now() where id = ${job.id}
    `,
    );
  }
}
