/** Asks HeyGen or Synthesia how far a job is: the finished videos when all are done, else null. */
import { languageCode } from "@academy/contracts";
import type { Config } from "../../config.js";
import { dubbingResults } from "../synthesia.js";
import { heygenClient, synthesiaClient, type Credentials } from "../settings.js";
import { JobFailed, type JobRequest, type JobRow, type JobState, type Result } from "./common.js";

/** One look at the provider: the job, its key and the state it may add to (the Video Agent's video id). */
export interface PollInput {
  config: Config;
  job: JobRow;
  creds: Credentials;
  /** The job's state, changed in place when the provider tells something to keep. */
  state: JobState;
  /** The language of a single video, for jobs that make one. */
  lang: string;
}

/** HeyGen: the finished videos, or null while it is still working. A failure there fails the job. */
export async function heygenResults({ config, job, creds, state, lang }: PollInput): Promise<Result[] | null> {
  const req = job.request;
  let results: Result[] | null = null;
  const heygen = heygenClient(config, creds.apiKey);
  const finished = async (videoId: string, title: string, language: string): Promise<Result | null> => {
    const v = await heygen.video(videoId);
    if (v.status === "failed") throw new JobFailed(v.failure_message || "HeyGen could not make the video");
    if (v.status !== "completed" || !v.video_url) return null;
    return { url: v.video_url, captionsUrl: v.subtitle_url ?? null, language, title };
  };
  if (req.kind === "translation") {
    results = await translations(heygen, job, req);
  } else if (req.kind === "agent") {
    if (!state.agentVideoId) {
      const a = await heygen.agent(job.externalIds[0]!);
      if (a.status === "failed")
        throw new JobFailed(a.failure_message || "HeyGen's Video Agent could not make the video");
      if (a.video_id) state.agentVideoId = a.video_id;
    }
    const r = state.agentVideoId ? await finished(state.agentVideoId, job.title, lang) : null;
    if (r) results = [r];
  } else {
    const r = await finished(job.externalIds[0]!, job.title, lang);
    if (r) results = [r];
  }
  return results;
}

/** HeyGen translations: one video per language, all finished or none. */
async function translations(
  heygen: ReturnType<typeof heygenClient>,
  job: JobRow,
  req: JobRequest<"translation">,
): Promise<Result[] | null> {
  const answers = await Promise.all(job.externalIds.map((id) => heygen.translation(id)));
  const failed = answers.find((a) => a.status === "failed");
  if (failed) throw new JobFailed(failed.failure_message || "HeyGen could not translate the video");
  if (answers.every((a) => a.status === "completed" && a.video_url)) {
    return answers.map((a, i) => {
      const name = a.output_language ?? req.languages[i] ?? "";
      return {
        url: a.video_url!,
        captionsUrl: a.vtt_caption_url ?? a.srt_caption_url ?? null,
        language: languageCode(name),
        title: `${job.title} (${name})`,
      };
    });
  }
  return null;
}

/** Synthesia: the finished videos, or null while it is still working. A failure there fails the job. */
export async function synthesiaResults({ config, job, creds, lang }: PollInput): Promise<Result[] | null> {
  const req = job.request;
  let results: Result[] | null = null;
  const synthesia = synthesiaClient(config, creds.apiKey);
  if (req.kind === "dubbing") {
    const answer = dubbingResults(await synthesia.dubbing(job.externalIds[0]!));
    if (/fail|error/i.test(answer.status)) throw new JobFailed("Synthesia could not dub the video");
    if (/complete|done|ready/i.test(answer.status) && answer.results.length) {
      results = answer.results.map((r) => ({
        url: r.url,
        captionsUrl: r.captions,
        language: languageCode(r.language),
        title: `${job.title} (${r.language})`,
      }));
    }
  } else {
    const v = await synthesia.video(job.externalIds[0]!);
    if (v.status === "error" || v.status === "rejected")
      throw new JobFailed(
        `Synthesia: the video was ${v.status === "rejected" ? "rejected by moderation" : "not made"}`,
      );
    if (v.status === "complete" && v.download)
      results = [
        {
          url: v.download,
          captionsUrl: v.captions?.vtt ?? v.captions?.srt ?? null,
          language: lang,
          title: job.title,
        },
      ];
  }
  return results;
}
