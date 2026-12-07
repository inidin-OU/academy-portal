/**
 * The AI video jobs (Studio → AI avatars): starting one after the checks on its texts, likenesses and sources,
 * and listing them. The worker hands a job to the provider.
 */
import type { FastifyInstance } from "fastify";
import type postgres from "postgres";
import { z } from "zod";
import {
  CreateAvatarJobRequest,
  type AvatarJobRequest,
  type AvatarJobView,
  type VideoProvider,
} from "@academy/contracts";
import { withTenant, type Tx } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import type { ObjectStore } from "../../../storage/store.js";
import { heygenClient, integrationRow, credentials } from "../../../integrations/settings.js";
import { assertMediaText, stringsIn } from "../../../policy/media-safety.js";
import {
  assertLikenessUsable,
  assertSourceVoiceUsable,
  heygenOwnAvatars,
  heygenOwnVoices,
  jobLikenessRefs,
  ownListFailure,
  synthesiaOwnAvatar,
  type LikenessRef,
} from "../../../policy/likeness.js";
import type { IntegrationContext } from "./context.js";

const IdParams = z.object({ id: z.uuid() });

interface JobRow {
  id: string;
  provider: VideoProvider;
  kind: AvatarJobView["kind"];
  title: string;
  status: AvatarJobView["status"];
  error: string | null;
  videoAssetIds: string[];
  createdByName: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const toJob = (r: JobRow): AvatarJobView => ({
  id: r.id,
  provider: r.provider,
  kind: r.kind,
  title: r.title,
  // A failed attempt that will be retried still shows as in progress, with its last error.
  status: r.status,
  error: r.error,
  videoAssetIds: r.videoAssetIds,
  createdBy: r.createdByName,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

const JOB_SELECT = (tx: Tx) => tx`
  select j.id, j.provider, j.kind, j.title, j.status, j.error, j.video_asset_ids, u.name as created_by_name, j.created_at, j.updated_at
  from avatar_jobs j left join users u on u.id = j.created_by
`;

/**
 * The avatars and voices a job uses, and which of them are own ones of real people (ADR 0288): HeyGen
 * says so in its private lists, Synthesia's are every avatar but its stock ones. A template's
 * variables can name avatars and voices too: each of their values is looked up.
 */
async function likenessOf(
  { sql, keyring, config }: IntegrationContext,
  tenantId: string,
  body: AvatarJobRequest,
): Promise<{ refs: LikenessRef[]; own: (r: LikenessRef) => boolean }> {
  const provider = body.provider;
  const refs = jobLikenessRefs(body);
  if (!refs.length) return { refs, own: () => false };
  if (provider === "synthesia")
    return { refs, own: (r) => r.kind === "avatar" && body.kind !== "template" && synthesiaOwnAvatar(r.externalId) };
  const creds = await withTenant(sql, { tenantId }, (tx) => credentials(tx, tenantId, keyring, "heygen"));
  if (!creds) return { refs, own: () => false };
  const heygen = heygenClient(config, creds.apiKey);
  const [avatars, voices] = await Promise.all([
    heygenOwnAvatars(heygen, tenantId, creds.apiKey),
    heygenOwnVoices(heygen, tenantId, creds.apiKey),
  ]).catch(ownListFailure);
  return { refs, own: (r) => (r.kind === "avatar" ? avatars : voices).has(r.externalId) };
}

/** What the video is to show and say, besides its title. */
function jobTexts(body: AvatarJobRequest) {
  return body.kind === "agent"
    ? [body.prompt]
    : body.kind === "video"
      ? body.scenes.map((s) => s.script)
      : body.kind === "slides"
        ? body.slides.map((s) => s.script)
        : body.kind === "template"
          ? stringsIn(body.variables)
          : [];
}

/** A translation or dubbing needs a processed video whose speaker consented to being re-voiced. */
async function checkSourceVideo(tx: Tx, body: AvatarJobRequest) {
  if (body.kind === "translation" || body.kind === "dubbing") {
    const [v] = await tx<
      { status: string; sourceKey: string | null }[]
    >`select status, source_key from video_assets where id = ${body.videoAssetId}`;
    if (!v) throw notFound("video");
    if (v.status !== "ready" || !v.sourceKey)
      throw new HttpError(409, "not_ready", "the video is still being processed");
    // The AI re-voices the person speaking: their consent first (ADR 0315, KI-08).
    await assertSourceVoiceUsable(tx, body.videoAssetId);
  }
}

/** The Video Agent's files: the organisation's PDF presentations, at most 20 files with the slide pictures. */
async function checkAgentFiles(tx: Tx, body: AvatarJobRequest) {
  if (body.kind === "agent" && body.presentationIds.length) {
    const found = await tx<
      { id: string }[]
    >`select id from presentations where id in ${tx(body.presentationIds)} and file_key is not null`;
    if (found.length !== new Set(body.presentationIds).size)
      throw new HttpError(400, "unknown_presentation", "attach PDF presentations of this organisation");
  }
  if (body.kind === "agent" && body.presentationIds.length + (body.slideImages?.images.length ?? 0) > 20) {
    throw new HttpError(
      400,
      "too_many_files",
      "the Video Agent takes at most 20 files (PDFs and slide pictures together)",
    );
  }
}

/** Slides: the pictures must be the presentation's, already uploaded from the browser. */
async function checkSlidePictures(tx: Tx, store: ObjectStore, tenantId: string, body: AvatarJobRequest) {
  const pictures =
    body.kind === "slides"
      ? { id: body.presentationId, images: body.slides.map((s) => s.image) }
      : body.kind === "agent" && body.slideImages
        ? { id: body.slideImages.presentationId, images: body.slideImages.images }
        : null;
  if (pictures) {
    const [p] = await tx<{ id: string }[]>`select id from presentations where id = ${pictures.id}`;
    if (!p) throw notFound("presentation");
    for (const image of new Set(pictures.images)) {
      if ((await store.size(`presentations/${tenantId}/${pictures.id}/img/${image}`)) === null)
        throw new HttpError(400, "missing_picture", "a picture of a slide was not uploaded");
    }
  }
}

/** Starting a job, then listing the jobs and reading one. */
export function registerAvatarJobs(app: FastifyInstance, ctx: IntegrationContext) {
  const { sql, store, gateway, authoring } = ctx;

  /** Starts a job; the worker hands it to the provider, so this answers at once. */
  app.post("/v1/ai-video/jobs", authoring, async (req, reply) => {
    const body = parseBody(CreateAvatarJobRequest, req.body);
    const user = req.user;
    // The Academy's own filter before the provider's (ADR 0288): what the video is to show and say.
    const texts = jobTexts(body);
    await assertMediaText(gateway, { tenantId: user.tid, userId: user.sub }, [body.title, ...texts]);
    const likeness = await likenessOf(ctx, user.tid, body);
    const job = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      if (!(await integrationRow(tx, body.provider)))
        throw new HttpError(409, "not_connected", `connect ${body.provider} under Admin → Integrations first`);
      await assertLikenessUsable(tx, likeness.refs, likeness.own);
      await checkSourceVideo(tx, body);
      await checkAgentFiles(tx, body);
      await checkSlidePictures(tx, store, user.tid, body);
      // HeyGen speaks over a slide without the avatar only with a voice of its own.
      if (body.kind === "slides" && body.provider === "heygen" && body.presence !== "all" && !body.voiceId) {
        throw new HttpError(
          400,
          "voice_needed",
          "choose a voice: HeyGen speaks over slides without the avatar only with one",
        );
      }
      const [row] = await tx<{ id: string }[]>`
        insert into avatar_jobs (tenant_id, provider, kind, title, request, created_by)
        values (${user.tid}, ${body.provider}, ${body.kind}, ${body.title}, ${tx.json(body as unknown as postgres.JSONValue)}, ${user.sub})
        returning id
      `;
      const [view] = await tx<JobRow[]>`${JOB_SELECT(tx)} where j.id = ${row!.id}`;
      return toJob(view!);
    });
    return reply.status(201).send({ job });
  });

  app.get("/v1/ai-video/jobs", authoring, async (req) => {
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<JobRow[]>`${JOB_SELECT(tx)} order by j.created_at desc limit 100`,
    );
    return { jobs: rows.map(toJob) };
  });

  app.get("/v1/ai-video/jobs/:id", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const [row] = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<JobRow[]>`${JOB_SELECT(tx)} where j.id = ${id}`,
    );
    if (!row) throw notFound("job");
    return { job: toJob(row) };
  });
}
