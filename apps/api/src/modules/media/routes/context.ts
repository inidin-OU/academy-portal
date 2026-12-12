/**
 * What the media route parts share, built once per registration: the services, the route options, the
 * asset row and its public shape with signed media URLs, and the checks for withdrawn and learner-visible videos.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { EditSegment, MediaKind, VideoAsset, VideoStatus } from "@academy/contracts";
import type { Sql, Tx } from "../../../db/client.js";
import { can, requirePermission, type Claims } from "../../../auth/plugin.js";
import type { Config } from "../../../config.js";
import type { ObjectStore } from "../../../storage/store.js";
import { signMediaToken } from "../../../media/tokens.js";
import * as catalog from "../../catalog/repo.js";

/** A video id in the route's path. */
export const IdParams = z.object({ id: z.uuid() });

/** A row of `video_assets` as the media routes read it. */
export interface AssetRow {
  id: string;
  tenantId: string;
  learningObjectId: string | null;
  status: VideoStatus;
  kind: MediaKind;
  title: string | null;
  originalFilename: string;
  contentType: string;
  sizeBytes: string;
  language: string;
  sourceKey: string | null;
  captionsKey: string | null;
  hlsKey: string | null;
  thumbnailKey: string | null;
  waveformKey: string | null;
  aiProvider: string | null;
  likenessRevokedAt: Date | null;
  derivedFrom: string | null;
  createdBy?: string | null;
  edits: EditSegment[] | null;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  error: string | null;
  createdAt: Date;
  readyAt: Date | null;
}

/** The services the media routes are registered with. */
export interface MediaDeps {
  sql: Sql;
  store: ObjectStore;
  config: Config;
}

/** The media routes' shared context. */
export type MediaContext = ReturnType<typeof mediaContext>;

/** Builds the shared context; the route options are made once so every route shares the same preHandlers. */
export function mediaContext(app: FastifyInstance, { sql, store, config }: MediaDeps) {
  const authed = { preHandler: [app.authenticate] };
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };

  const toAsset = (a: AssetRow): VideoAsset => {
    const token = a.status === "ready" ? signMediaToken(config.keys.media, a.id, a.tenantId) : null;
    return {
      id: a.id,
      learningObjectId: a.learningObjectId,
      status: a.status,
      kind: a.kind,
      title: a.title,
      originalFilename: a.originalFilename,
      durationMs: a.durationMs,
      width: a.width,
      height: a.height,
      language: a.language,
      hasCaptions: a.captionsKey !== null,
      error: a.error,
      createdAt: a.createdAt.toISOString(),
      readyAt: a.readyAt?.toISOString() ?? null,
      playbackUrl: token && a.hlsKey ? `/v1/media/${token}/hls/master.m3u8` : null,
      thumbnailUrl: token && a.thumbnailKey ? `/v1/media/${token}/thumb.jpg` : null,
      waveformUrl: token && a.waveformKey ? `/v1/media/${token}/waves.png` : null,
      derivedFrom: a.derivedFrom,
      edits: a.edits,
      aiProvider: a.aiProvider,
      likenessRevokedAt: a.likenessRevokedAt?.toISOString() ?? null,
    };
  };

  const loadAsset = async (tx: Tx, id: string) => {
    const [a] = await tx<AssetRow[]>`select * from video_assets where id = ${id}`;
    return a;
  };

  /**
   * A live session's recording someone in it withdrew from (ADR 0309): only that session's host and
   * the organisation's administrators may still open, download or reuse it.
   */
  const withdrawnFrom = async (tx: Tx, ids: string[], user: Claims) => {
    if (ids.length === 0 || can(user, "manageOrg")) return false;
    const rows = await tx<
      { hostId: string }[]
    >`select host_id from live_sessions where recording_video_asset_id in ${tx(ids)} and recording_hidden_at is not null`;
    return rows.some((r) => r.hostId !== user.sub);
  };

  /**
   * Learners may only see videos attached to learning objects of published courses, and none that
   * shows a person who revoked their consent (ADR 0315): those wait for the organisation to delete
   * or replace them.
   */
  const visibleToLearner = async (tx: Tx, asset: AssetRow, userId: string) => {
    if (!asset.learningObjectId || asset.likenessRevokedAt) return false;
    const ctx = await catalog.learningObjectContext(tx, asset.learningObjectId, userId);
    return ctx?.accessible ?? false;
  };

  return { sql, store, config, authed, authoring, toAsset, loadAsset, withdrawnFrom, visibleToLearner };
}
