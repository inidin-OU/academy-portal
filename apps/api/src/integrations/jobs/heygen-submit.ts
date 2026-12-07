/** Hands an AI video job to HeyGen: one builder per kind of job, each returning the ids HeyGen gives back. */
import { heygenClient, type Credentials } from "../settings.js";
import { JobFailed, readAll, type JobContext, type JobRequest, type JobRow } from "./common.js";
import { libraryVideo, slideImage } from "./sources.js";

type HeyGen = ReturnType<typeof heygenClient>;

/** One HeyGen submission: the runner's context, the job and the client that remembers uploads. */
interface Step {
  ctx: JobContext;
  job: JobRow;
  heygen: HeyGen;
}

/**
 * Hands the job to HeyGen and returns the ids of what it makes. Every file uploaded on the way is
 * added to `uploaded`, so the runner can store it with the job.
 */
export async function heygenJobIds(
  ctx: JobContext,
  job: JobRow,
  creds: Credentials,
  uploaded: string[],
): Promise<string[]> {
  const req = job.request;
  const client = heygenClient(ctx.config, creds.apiKey);
  // Every file handed to HeyGen is remembered, to delete it with the job's videos.
  const heygen = Object.assign(Object.create(client) as typeof client, {
    uploadAsset: async (bytes: Buffer, filename: string, contentType: string) => {
      const id = await client.uploadAsset(bytes, filename, contentType);
      if (id) uploaded.push(id);
      return id;
    },
  });
  const step: Step = { ctx, job, heygen };
  if (req.kind === "video") return videoIds(step, req);
  if (req.kind === "template")
    return [
      (await heygen.createFromTemplate(req.templateId, { title: req.title, variables: req.variables }, job.id))
        .video_id,
    ];
  if (req.kind === "agent") return agentIds(step, req);
  if (req.kind === "slides") return slidesIds(step, req);
  if (req.kind === "translation") return translationIds(step, req);
  throw new JobFailed(`HeyGen can't do ${req.kind}`);
}

async function videoIds({ job, heygen }: Step, req: JobRequest<"video">): Promise<string[]> {
  const avatar = (s: (typeof req.scenes)[number]) => ({
    avatar_id: s.avatarId,
    script: s.script,
    ...(s.voiceId ? { voice_id: s.voiceId } : {}),
    ...(s.background ? { background: { type: "color", value: s.background } } : {}),
  });
  const common = {
    title: req.title,
    aspect_ratio: req.aspectRatio,
    resolution: req.resolution,
    caption: req.burnCaptions ? { file_format: "srt", style: "default" } : { file_format: "srt" },
  };
  const body =
    req.scenes.length === 1
      ? { type: "avatar", ...common, ...avatar(req.scenes[0]!) }
      : {
          type: "studio",
          ...common,
          resolution: req.resolution === "4k" ? "1080p" : req.resolution,
          scenes: req.scenes.map((s) => ({ type: "avatar_video", input: avatar(s) })),
        };
  return [(await heygen.createVideo(body, job.id)).video_id];
}

async function agentIds({ ctx, job, heygen }: Step, req: JobRequest<"agent">): Promise<string[]> {
  const files: { type: "asset_id"; asset_id: string }[] = [];
  for (const id of req.presentationIds) {
    const [p] = await ctx.tx(
      job,
      (tx) =>
        tx<{ fileKey: string | null; title: string }[]>`select file_key, title from presentations where id = ${id}`,
    );
    const stream = p?.fileKey ? await ctx.store.get(p.fileKey) : null;
    if (stream)
      files.push({
        type: "asset_id",
        asset_id: await heygen.uploadAsset(await readAll(stream), `${p!.title}.pdf`, "application/pdf"),
      });
  }
  // The slides' pictures, in order: the prompt calls them "slide 1", "slide 2", ….
  for (const [n, image] of (req.slideImages?.images ?? []).entries()) {
    if (files.length >= 20) break;
    const picture = await slideImage(ctx, job, req.slideImages!.presentationId, image);
    files.push({
      type: "asset_id",
      asset_id: await heygen.uploadAsset(
        picture.bytes,
        `slide-${n + 1}.${image.split(".").pop()}`,
        picture.contentType,
      ),
    });
  }
  const session = await heygen.createAgent(
    {
      prompt: req.prompt,
      mode: "generate",
      ...(req.avatarId ? { avatar_id: req.avatarId } : {}),
      ...(req.voiceId ? { voice_id: req.voiceId } : {}),
      ...(req.orientation ? { orientation: req.orientation } : {}),
      ...(req.styleId ? { style_id: req.styleId } : {}),
      ...(req.brandKitId ? { brand_kit_id: req.brandKitId } : {}),
      ...(files.length ? { files } : {}),
      callback_id: job.id,
    },
    job.id,
  );
  return [session.session_id];
}

async function slidesIds({ ctx, job, heygen }: Step, req: JobRequest<"slides">): Promise<string[]> {
  // HeyGen's scenes fill the frame: the avatar stands cut out in front of the slide, or only its voice speaks over it.
  const last = req.slides.length - 1;
  const scenes = [];
  for (const [n, slide] of req.slides.entries()) {
    const picture = await slideImage(ctx, job, req.presentationId, slide.image);
    const assetId = await heygen.uploadAsset(
      picture.bytes,
      `slide-${n + 1}.${slide.image.split(".").pop()}`,
      picture.contentType,
    );
    const withAvatar = req.presence === "all" || (req.presence === "ends" && (n === 0 || n === last));
    scenes.push(
      withAvatar
        ? {
            type: "avatar_video",
            input: {
              type: "avatar",
              avatar_id: req.avatarId,
              script: slide.script,
              ...(req.voiceId ? { voice_id: req.voiceId } : {}),
              background: { type: "image", source: { type: "asset_id", asset_id: assetId } },
              remove_background: true,
            },
          }
        : {
            type: "image",
            source: { type: "asset_id", asset_id: assetId },
            script: slide.script,
            voice_id: req.voiceId,
          },
    );
  }
  const body = {
    type: "studio",
    title: req.title,
    aspect_ratio: "16:9",
    resolution: req.resolution,
    caption: { file_format: "srt" },
    scenes,
  };
  return [(await heygen.createVideo(body, job.id)).video_id];
}

async function translationIds({ ctx, job, heygen }: Step, req: JobRequest<"translation">): Promise<string[]> {
  const video = await libraryVideo(ctx, job, req.videoAssetId);
  const assetId = await heygen.uploadAsset(video.bytes, `${req.title}.mp4`, video.contentType);
  const created = await heygen.createTranslation(
    {
      video: { type: "asset_id", asset_id: assetId },
      output_languages: req.languages,
      mode: req.mode,
      title: req.title,
    },
    job.id,
  );
  return created.video_translation_ids;
}
