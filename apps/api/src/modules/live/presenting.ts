// The live session's stage: what is presented, checked and turned into what the room shows.
import type { z } from "zod";
import {
  ReadingContent,
  VideoContent,
  type PresentedContent,
  type PresentedMaterial,
  type Presenting,
  type PresentingUpdateRequest,
  type PresentRequest,
  type WhiteboardScene,
} from "@academy/contracts";
import { withTenant, type Tx } from "../../db/client.js";
import { HttpError, forbidden, notFound } from "../../errors.js";
import { can, type Claims } from "../../auth/plugin.js";
import type { Config } from "../../config.js";
import { signMediaToken } from "../../media/tokens.js";
import { deckVideos, loadPresentation, presentationView } from "../presentations/load.js";
import { loadDiagram } from "../diagrams/load.js";
import { requireLive, visible } from "./access.js";
import type { LiveContext } from "./context.js";
import { pushStage } from "./push.js";
import * as repo from "./repo.js";

type Present = z.infer<typeof PresentRequest>;

/** Clears the stage if `userId` (or anyone, without it) is presenting. */
export async function stopPresenting(c: LiveContext, tenantId: string, sessionId: string, userId?: string) {
  const res = await withTenant(
    c.sql,
    { tenantId, system: true },
    (tx) => tx`
      update live_sessions set presenting = null
      where id = ${sessionId} and presenting is not null ${userId ? tx`and presenting ->> 'userId' = ${userId}` : tx``}
    `,
  );
  if (res.count > 0) await pushStage(c, tenantId, sessionId, null);
}

/** Turns a request into what the stage shows, checking that the content exists and is ready. */
export async function resolveContent(tx: Tx, body: Present): Promise<PresentedContent> {
  if (body.kind === "screen") return { kind: "screen" };
  if (body.kind === "whiteboard") {
    const [w] = await tx<
      { id: string; title: string }[]
    >`select id, title from whiteboards where id = ${body.whiteboardId}`;
    if (!w) throw notFound("whiteboard");
    return { kind: "whiteboard", whiteboardId: w.id, title: w.title };
  }
  if (body.kind === "diagram") {
    const [d] = await tx<{ id: string; title: string }[]>`select id, title from diagrams where id = ${body.diagramId}`;
    if (!d) throw notFound("diagram");
    return { kind: "diagram", diagramId: d.id, title: d.title, step: 0 };
  }
  if (body.kind === "presentation") {
    const p = await loadPresentation(tx, body.presentationId);
    if (!p) throw notFound("presentation");
    return { kind: "presentation", presentationId: p.id, title: p.title, slide: body.slide };
  }
  if (body.kind === "video") {
    const [v] = await tx<{ id: string; title: string | null; originalFilename: string; status: string }[]>`
      select id, title, original_filename, status from video_assets where id = ${body.videoAssetId}
    `;
    if (!v) throw notFound("video");
    if (v.status !== "ready") throw new HttpError(409, "not_ready", "the video is still being processed");
    return {
      kind: "video",
      videoAssetId: v.id,
      title: v.title ?? v.originalFilename,
      playing: false,
      positionMs: 0,
      syncedAt: new Date().toISOString(),
    };
  }
  return resolveItem(tx, body.learningObjectId);
}

/** A course item on the stage: as the presentation, video, text or diagram it shows. */
async function resolveItem(tx: Tx, learningObjectId: string): Promise<PresentedContent> {
  const [lo] = await tx<{ id: string; type: string; title: string; content: Record<string, unknown> }[]>`
    select id, type, title, content from learning_objects where id = ${learningObjectId}
  `;
  if (!lo) throw notFound("learning object");
  if (lo.type === "presentation" && typeof lo.content.presentationId === "string") {
    return resolveContent(tx, { kind: "presentation", presentationId: lo.content.presentationId, slide: 0 });
  }
  if (lo.type === "video" || lo.type === "live_recording") {
    const videoAssetId = VideoContent.safeParse(lo.content).data?.videoAssetId;
    if (!videoAssetId) throw new HttpError(409, "not_ready", "this item has no video yet");
    return { ...(await resolveContent(tx, { kind: "video", videoAssetId })), title: lo.title } as PresentedContent;
  }
  if (lo.type === "reading") return { kind: "reading", learningObjectId: lo.id, title: lo.title };
  if (lo.type === "diagram" && typeof lo.content.diagramId === "string") {
    return {
      ...(await resolveContent(tx, { kind: "diagram", diagramId: lo.content.diagramId })),
      title: lo.title,
    } as PresentedContent;
  }
  throw new HttpError(400, "not_presentable", "videos, presentations, texts and diagrams can be shown in a session");
}

/** The id a request names, to check that it was prepared for the session. */
const presentedRef = (body: Exclude<Present, { kind: "screen" }>) =>
  body.kind === "item"
    ? body.learningObjectId
    : body.kind === "presentation"
      ? body.presentationId
      : body.kind === "video"
        ? body.videoAssetId
        : body.kind === "diagram"
          ? body.diagramId
          : body.whiteboardId;

/**
 * A presenter puts something on the stage; returns what it shows now. Library and course content
 * is for trainers, and only what was prepared for this session or is an item of its course.
 */
export async function present(tx: Tx, user: Claims, id: string, body: Present): Promise<Presenting> {
  const s = await visible(tx, user, id);
  requireLive(s);
  const me = (await repo.participants(tx, id)).find((p) => p.userId === user.sub);
  if (!me || (me.role !== "host" && me.role !== "presenter")) throw forbidden();
  if (body.kind !== "screen" && !can(user, "teach")) throw forbidden();
  const content = await resolveContent(tx, body);
  // Only what was prepared for this session, or an item of its course.
  if (body.kind !== "screen") {
    const ref = presentedRef(body);
    if (!(await repo.prepared(tx, id, s.courseId, body.kind, ref)))
      throw new HttpError(403, "not_prepared", "only content prepared for this session can be shown");
  }
  const value: Presenting = { userId: user.sub, name: me.name, startedAt: new Date().toISOString(), ...content };
  await tx`update live_sessions set presenting = ${tx.json(value)} where id = ${id}`;
  return value;
}

/** The one presenting moves on: another slide, play, pause and jump in the video, or a diagram's next step. */
export async function movePresenting(
  tx: Tx,
  user: Claims,
  id: string,
  body: z.infer<typeof PresentingUpdateRequest>,
): Promise<Presenting> {
  const s = await visible(tx, user, id);
  const current = s.presenting;
  if (!current || current.userId !== user.sub) throw new HttpError(409, "not_presenting", "you aren't presenting");
  let next: Presenting;
  if ("slide" in body && current.kind === "presentation") next = { ...current, slide: body.slide };
  else if ("step" in body && current.kind === "diagram") next = { ...current, step: body.step };
  else if ("playing" in body && current.kind === "video")
    next = { ...current, playing: body.playing, positionMs: body.positionMs, syncedAt: new Date().toISOString() };
  else throw new HttpError(400, "wrong_content", "that doesn't fit what is presented");
  await tx`update live_sessions set presenting = ${tx.json(next)} where id = ${id}`;
  return next;
}

/** What it takes to show the presented content, for everyone in the session (and only while it is shown). */
export async function presentedMaterial(tx: Tx, config: Config, user: Claims, id: string): Promise<PresentedMaterial> {
  const s = await visible(tx, user, id);
  requireLive(s);
  const current = s.presenting;
  if (!current || current.kind === "screen") throw notFound("presented content");
  if (current.kind === "presentation") {
    const p = await loadPresentation(tx, current.presentationId);
    if (!p) throw notFound("presentation");
    // Speaker notes only for trainers.
    return {
      kind: "presentation",
      presentation: presentationView(config, p, [], {
        learner: !can(user, "teach"),
        videos: await deckVideos(tx, config, p.deck),
      }),
    };
  }
  if (current.kind === "video") {
    const [v] = await tx<{ id: string; hlsKey: string | null; thumbnailKey: string | null }[]>`
      select id, hls_key, thumbnail_key from video_assets where id = ${current.videoAssetId} and likeness_revoked_at is null
    `;
    if (!v?.hlsKey) throw notFound("video");
    const token = signMediaToken(config.keys.media, v.id, user.tid);
    return {
      kind: "video",
      playbackUrl: `/v1/media/${token}/hls/master.m3u8`,
      posterUrl: v.thumbnailKey ? `/v1/media/${token}/thumb.jpg` : null,
    };
  }
  if (current.kind === "whiteboard") {
    const [w] = await tx<
      { scene: WhiteboardScene }[]
    >`select scene from whiteboards where id = ${current.whiteboardId}`;
    if (!w) throw notFound("whiteboard");
    return { kind: "whiteboard", whiteboardId: current.whiteboardId, scene: w.scene };
  }
  if (current.kind === "diagram") {
    const diagram = await loadDiagram(tx, current.diagramId);
    if (!diagram) throw notFound("diagram");
    return { kind: "diagram", diagram };
  }
  const [lo] = await tx<
    { title: string; content: Record<string, unknown> }[]
  >`select title, content from learning_objects where id = ${current.learningObjectId}`;
  if (!lo) throw notFound("learning object");
  return { kind: "reading", title: lo.title, body: ReadingContent.safeParse(lo.content).data?.body ?? "" };
}
