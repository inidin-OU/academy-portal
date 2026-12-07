/** Hands an AI video job to Synthesia: one builder per kind of job, each returning the ids Synthesia gives back. */
import { synthesiaClient, type Credentials } from "../settings.js";
import { JobFailed, type JobContext, type JobRequest, type JobRow } from "./common.js";
import { libraryVideo, slideImage } from "./sources.js";

type Synthesia = ReturnType<typeof synthesiaClient>;

/** One Synthesia submission: the runner's context, the job and the client. */
interface Step {
  ctx: JobContext;
  job: JobRow;
  synthesia: Synthesia;
}

/** Hands the job to Synthesia and returns the ids of what it makes. */
export async function synthesiaJobIds(ctx: JobContext, job: JobRow, creds: Credentials): Promise<string[]> {
  const req = job.request;
  const synthesia = synthesiaClient(ctx.config, creds.apiKey);
  const step: Step = { ctx, job, synthesia };
  if (req.kind === "video") return videoIds(step, req);
  if (req.kind === "slides") return slidesIds(step, req);
  if (req.kind === "template")
    return [
      (
        await synthesia.createFromTemplate(
          {
            templateId: req.templateId,
            templateData: req.variables,
            test: req.test,
            title: req.title,
            visibility: "private",
          },
          job.id,
        )
      ).id,
    ];
  if (req.kind === "dubbing") return dubbingIds(step, req);
  throw new JobFailed(`Synthesia can't do ${req.kind}`);
}

async function videoIds({ job, synthesia }: Step, req: JobRequest<"video">): Promise<string[]> {
  const created = await synthesia.createVideo(
    {
      title: req.title,
      test: req.test,
      visibility: "private",
      aspectRatio: req.aspectRatio,
      input: req.scenes.map((s) => ({
        avatar: s.avatarId,
        scriptText: s.script,
        background: s.background ?? "off_white",
        ...(s.voiceId ? { avatarSettings: { voice: s.voiceId } } : {}),
      })),
    },
    job.id,
  );
  return [created.id];
}

async function slidesIds({ ctx, job, synthesia }: Step, req: JobRequest<"slides">): Promise<string[]> {
  // Each slide is a scene: its picture as the background, the avatar small in front of it, saying the slide's text.
  const input = [];
  for (const slide of req.slides) {
    const picture = await slideImage(ctx, job, req.presentationId, slide.image);
    input.push({
      avatar: req.avatarId,
      scriptText: slide.script,
      background: await synthesia.uploadAsset(picture.bytes, picture.contentType),
      avatarSettings: {
        style: req.placement.style,
        horizontalAlign: req.placement.align,
        scale: req.placement.scale,
        ...(req.voiceId ? { voice: req.voiceId } : {}),
      },
    });
  }
  return [
    (
      await synthesia.createVideo(
        { title: req.title, test: req.test, visibility: "private", aspectRatio: "16:9", input },
        job.id,
      )
    ).id,
  ];
}

async function dubbingIds({ ctx, job, synthesia }: Step, req: JobRequest<"dubbing">): Promise<string[]> {
  const video = await libraryVideo(ctx, job, req.videoAssetId);
  const assetId = await synthesia.uploadVideo(
    video.bytes,
    video.contentType.startsWith("video/") ? video.contentType : "video/mp4",
  );
  const created = await synthesia.createDubbing({
    sourceAssetId: assetId,
    title: req.title,
    ...(req.sourceLanguage ? { sourceLanguage: req.sourceLanguage } : {}),
    targetLanguages: req.languages,
    lipsyncEnabled: req.lipsync,
    burnedInCaptionsEnabled: false,
    ...(video.durationMs ? { videoDuration: Math.ceil(video.durationMs / 1000) } : {}),
  });
  return [created.id];
}
