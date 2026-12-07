/** Creative boards (whiteboard canvases): reading a board and merging a member's changes into it. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type postgres from "postgres";
import type { Redis } from "ioredis";
import { z } from "zod";
import {
  CreativeBoardChange,
  boardAssetOf,
  boardCanonical,
  creativeToolOf,
  emptyCreativeBoard,
  mergeCreativeElements,
  type CreativeBoardScene,
  type CreativeBoardState,
} from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";
import { scanUpload } from "../../security/upload-scan.js";
import { creativeActor, creativeEvent, requireCreativeMember, withCreative } from "./access.js";
import { loadArtifact, requireArtifactEditor, type ArtifactRow } from "./artifact-access.js";
const Params = z.object({ id: z.uuid(), artifactId: z.uuid() });
const Query = z.object({ revision: z.coerce.number().int().nonnegative().optional() });
const sceneOf = (a: ArtifactRow) => a.content as unknown as CreativeBoardScene;
/** Header dimensions bound decoding cost; SVG, external URLs and animated uploads are excluded by format. */
function dimensions(bytes: Buffer, mime: string): [number, number] | null {
  if (mime === "image/png") return pngSize(bytes);
  if (mime === "image/webp") return webpSize(bytes);
  return jpegSize(bytes);
}
/** A PNG's size from its IHDR chunk. */
function pngSize(bytes: Buffer): [number, number] | null {
  if (
    bytes.length < 24 ||
    !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
    bytes.toString("ascii", 12, 16) !== "IHDR"
  )
    return null;
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}
/** A WebP's size from its VP8X, VP8L or VP8 header; animated ones give none. */
function webpSize(bytes: Buffer): [number, number] | null {
  if (bytes.length < 30 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP")
    return null;
  const kind = bytes.toString("ascii", 12, 16);
  if (kind === "VP8X") return bytes[20]! & 2 ? null : [1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3)];
  if (kind === "VP8L" && bytes[20] === 47) {
    const bits = bytes.readUInt32LE(21);
    return [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
  }
  if (kind === "VP8 " && bytes.subarray(23, 26).equals(Buffer.from([157, 1, 42])))
    return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  return null;
}
/** A JPEG's size from its first start-of-frame segment. */
function jpegSize(bytes: Buffer): [number, number] | null {
  if (bytes[0] !== 255 || bytes[1] !== 216) return null;
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at++] !== 255) return null;
    while (bytes[at] === 255) at++;
    const marker = bytes[at++];
    if (marker === undefined || marker === 217 || marker === 218) return null;
    if (marker === 1 || (marker >= 208 && marker <= 215)) continue;
    if (at + 2 > bytes.length) return null;
    const length = bytes.readUInt16BE(at);
    if (length < 2 || at + length > bytes.length) return null;
    if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)) {
      if (length < 7) return null;
      return [bytes.readUInt16BE(at + 5), bytes.readUInt16BE(at + 3)];
    }
    at += length;
  }
  return null;
}
async function checkFiles(files: CreativeBoardChange["files"]) {
  for (const file of Object.values(files)) {
    if (!("dataURL" in file)) continue;
    const bytes = Buffer.from(file.dataURL.split(",")[1]!, "base64"),
      size = dimensions(bytes, file.mimeType);
    if (
      !size ||
      size.some((n) => n < 1 || n > 8192) ||
      size[0] * size[1] > 16_000_000 ||
      bytes.length > 2 * 1024 * 1024
    )
      throw new HttpError(400, "creative_board_invalid", "unsupported or oversized board image");
    // Kept as sent and shown to every member: scanned like every upload (ADR 0407).
    await scanUpload(bytes, "creative board image");
  }
}
const state = (a: ArtifactRow, scene: CreativeBoardScene | null, conflicts: string[] = []): CreativeBoardState => ({
  revision: a.revision,
  title: a.title,
  editable: a.editable,
  scene,
  conflicts,
});
/**
 * Takes the change's files into the board's: a file already there must stay as it is, and a referenced
 * picture must be a finished file of this very draft.
 */
async function mergeFiles(tx: Tx, artifactId: string, old: CreativeBoardScene, body: CreativeBoardChange) {
  const files = { ...old.files };
  for (const [key, file] of Object.entries(body.files)) {
    if (
      files[key] &&
      boardCanonical(files[key]) !==
        boardCanonical({ ...file, lastRetrieved: files[key]!.lastRetrieved, version: files[key]!.version })
    )
      throw new HttpError(409, "creative_board_file_conflict", "image IDs are immutable");
    if (files[key]) continue;
    // A referenced picture must be a finished file of this very draft (ADR 0093).
    const asset = boardAssetOf(file);
    if (asset) {
      const [found] =
        await tx`select id from creative_assets where id=${asset} and artifact_id=${artifactId} and state='ready' and mime=${file.mimeType}`;
      if (!found) throw new HttpError(400, "creative_board_invalid", "board image file missing");
    }
    files[key] = file;
  }
  return files;
}
/** File and picture tiles show a file of this very board (ADRs 0097, 0099). */
async function checkFileTiles(tx: Tx, artifactId: string, changed: CreativeBoardChange["elements"]) {
  for (const e of changed) {
    const asset = (e.customData as { assetId?: unknown } | undefined)?.assetId;
    if (
      e.type === "embeddable" &&
      !e.isDeleted &&
      ["file", "picture"].includes(creativeToolOf(e.link as string | null) ?? "") &&
      asset !== undefined
    ) {
      const [found] =
        typeof asset === "string" && /^[0-9a-f-]{36}$/.test(asset)
          ? await tx`select id from creative_assets where id=${asset} and artifact_id=${artifactId} and state='ready'`
          : [];
      if (!found) throw new HttpError(400, "creative_board_invalid", "board file missing");
    }
  }
}
/** The board's element and size limits, and every image element naming one of its files. */
function checkScene(scene: CreativeBoardScene) {
  const { elements, files } = scene;
  // Pictures as files of the draft keep the scene small: many may be referenced, few embedded.
  const embedded = Object.values(files).filter((f) => !boardAssetOf(f)).length;
  if (
    elements.length > 10000 ||
    embedded > 100 ||
    Object.keys(files).length > 2000 ||
    Buffer.byteLength(JSON.stringify(scene)) > 7.5 * 1024 * 1024
  )
    throw new HttpError(413, "creative_board_limit", "board exceeds its element or size limit");
  for (const element of elements)
    if (
      element.type === "image" &&
      !element.isDeleted &&
      (typeof element.fileId !== "string" || !files[element.fileId])
    )
      throw new HttpError(400, "creative_board_invalid", "image file missing");
}
/** What the assistant made keeps its mark (ADR 0122): "made", then "edited" once worked on; never taken off. */
function checkAiMarks(
  old: CreativeBoardScene,
  changed: CreativeBoardChange["elements"],
  winners: Map<string, CreativeBoardScene["elements"][number]>,
) {
  const mark = (e: unknown) => {
    const v = (e as { customData?: { ai?: unknown } } | undefined)?.customData?.ai;
    return v === true || v === "made" ? 1 : v === "edited" ? 2 : 0;
  };
  const before = new Map(old.elements.map((e) => [e.id, e]));
  for (const e of changed) {
    const was = mark(before.get(e.id));
    if (!was || e.isDeleted || boardCanonical(winners.get(e.id)) !== boardCanonical(e)) continue;
    if (mark(e) < was)
      throw new HttpError(400, "creative_ai_mark", "the mark of the assistant's work cannot be taken off");
  }
}
/** Registers the board routes, each rate-limited per account. */
export async function creativeBoardRoutes(app: FastifyInstance, { sql, redis }: { sql: Sql; redis: Redis }) {
  const rate = async (accountId: string, writing: boolean) => {
    const key =
      "creative:board:rate:" + accountId + ":" + (writing ? "write" : "read") + ":" + Math.floor(Date.now() / 1000);
    const count = Number(
      await redis.eval(
        "local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('EXPIRE',KEYS[1],2) end;return n",
        1,
        key,
      ),
    );
    if (count > (writing ? 30 : 20)) throw new HttpError(429, "creative_busy", "too many board requests");
  };
  const authed = {
    preHandler: [
      app.authenticateAccount,
      async (_req: FastifyRequest, reply: FastifyReply) => {
        reply.header("Cache-Control", "private, no-store");
      },
    ],
  };
  app.get("/v1/creative/spaces/:id/artifacts/:artifactId/board", authed, async (req) => {
    const { id, artifactId } = Params.parse(req.params),
      query = Query.parse(req.query),
      actor = await creativeActor(sql, req.user);
    await rate(actor.accountId, false);
    return withCreative(sql, actor, async (tx) => {
      const a = await loadArtifact(tx, id, artifactId);
      if (a.kind !== "whiteboard") throw notFound("creative board");
      return state(a, query.revision === a.revision ? null : sceneOf(a));
    });
  });
  app.post(
    "/v1/creative/spaces/:id/artifacts/:artifactId/board",
    { ...authed, bodyLimit: 8 * 1024 * 1024 },
    async (req) => {
      const { id, artifactId } = Params.parse(req.params),
        body = parseBody(CreativeBoardChange, req.body);
      const actor = await creativeActor(sql, req.user);
      await rate(actor.accountId, true);
      await checkFiles(body.files);
      return withCreative(sql, actor, async (tx) => {
        const a = await loadArtifact(tx, id, artifactId, true);
        requireArtifactEditor(a);
        if (a.kind !== "whiteboard") throw notFound("creative board");
        const old = sceneOf(a),
          elements = mergeCreativeElements(old.elements, body.elements),
          files = await mergeFiles(tx, artifactId, old, body);
        await checkFileTiles(tx, artifactId, body.elements);
        const scene: CreativeBoardScene = { ...emptyCreativeBoard(), elements, files };
        checkScene(scene);
        const winners = new Map(elements.map((e) => [e.id, e]));
        checkAiMarks(old, body.elements, winners);
        const conflicts = body.elements
          .filter((e) => boardCanonical(winners.get(e.id)) !== boardCanonical(e))
          .map((e) => e.id);
        if (boardCanonical(scene) === boardCanonical(old)) return state(a, scene, conflicts);
        const [written] =
          await tx`update creative_artifacts set content=${tx.json(scene as unknown as postgres.JSONValue)} where id=${artifactId} returning id`;
        if (!written) throw forbidden();
        const space = await requireCreativeMember(tx, id);
        await creativeEvent(tx, actor, space, "board.updated", artifactId);
        return state(await loadArtifact(tx, id, artifactId), scene, conflicts);
      });
    },
  );
}
