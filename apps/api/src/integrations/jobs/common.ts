/** Shapes, the no-retry error and helpers shared by the AI video job runner and its provider parts. */
import type { Readable } from "node:stream";
import type { AvatarJobRequest, VideoProvider } from "@academy/contracts";
import type { withTenant } from "../../db/client.js";
import type { Config } from "../../config.js";
import type { ObjectStore } from "../../storage/store.js";

/** A finished video at the provider, waiting to be imported. */
export interface Result {
  url: string;
  captionsUrl: string | null;
  language: string;
  title: string;
}

/** What a job keeps between its steps (the `state` column of avatar_jobs). */
export interface JobState {
  /** Video Agent: the video it made, once known. */
  agentVideoId?: string;
  /**
   * HeyGen: the files uploaded for the job (slide pictures, PDFs, the video to translate), deleted with its videos
   * (ADR 0315).
   */
  uploadedAssets?: string[];
  results?: Result[];
  imported?: number;
}

/** One row of avatar_jobs, as the runner claims it. */
export interface JobRow {
  id: string;
  tenantId: string;
  provider: VideoProvider;
  kind: AvatarJobRequest["kind"];
  title: string;
  request: AvatarJobRequest;
  status: "queued" | "running" | "importing" | "done" | "failed";
  externalIds: string[];
  state: JobState;
  attempts: number;
  polls: number;
  createdBy: string | null;
  createdAt: Date;
}

/** The request of one kind of job, narrowed from the union. */
export type JobRequest<K extends AvatarJobRequest["kind"]> = Extract<AvatarJobRequest, { kind: K }>;

/** A job that can't succeed: no retries. */
export class JobFailed extends Error {}

/** What the provider parts need from the runner: settings, the object store and a transaction in the job's tenant. */
export interface JobContext {
  config: Config;
  store: ObjectStore;
  tx<T>(job: JobRow, fn: Parameters<typeof withTenant<T>>[2]): Promise<T>;
}

/** Reads a whole stream into memory (the providers take files as one upload). */
export async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}
