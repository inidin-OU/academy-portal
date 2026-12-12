// The live room's chat and shared files: posting, sharing, downloading and taking files away.
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  ChatRequest,
  LIVE_FILE_MAX_BYTES,
  LIVE_FILE_TYPES,
  RelayBoardRequest,
  topics,
  type BoardUpdate,
  type ChatMessage,
  type SessionEvent,
} from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, forbidden, notFound, parseBody } from "../../errors.js";
import { can } from "../../auth/plugin.js";
import { checkStoredUpload, declaredAi } from "../../media/uploads.js";
import { mayViewMedia } from "../../media/viewer.js";
import { verifyMediaToken } from "../../media/tokens.js";
import { TooLargeError } from "../../storage/store.js";
import { trashInOrganisation } from "../../trash/trash.js";
import { isModerator, isPresenter, requireLive, visible } from "./access.js";
import type { LiveContext } from "./context.js";
import { sessionFiles } from "./files.js";
import { broadcast, pushFiles } from "./push.js";
import * as repo from "./repo.js";
import { IdParams } from "./schemas.js";

/** The room's chat, and sharing a file in the session. */
export function chatRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, store, config, authed } = c;

  app.post("/v1/live-sessions/:id/chat", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { text, fileId } = parseBody(ChatRequest, req.body);
    const user = req.user;
    const message = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      requireLive(await visible(tx, user, id));
      let file: ChatMessage["file"];
      if (fileId) {
        const [f] = await tx<
          { id: string; name: string; sizeBytes: string }[]
        >`select id, name, size_bytes from live_session_files where id = ${fileId} and session_id = ${id}`;
        if (!f) throw notFound("file");
        file = { id: f.id, name: f.name, sizeBytes: Number(f.sizeBytes) };
      }
      const [row] = await tx<{ id: string; createdAt: Date }[]>`
        insert into live_chat_messages (tenant_id, session_id, user_id, text, file_id) values (${user.tid}, ${id}, ${user.sub}, ${text}, ${fileId ?? null})
        returning id, created_at
      `;
      // Without a file, `file` stays undefined and JSON leaves it out (null would mean a removed file).
      return { id: row!.id, userId: user.sub, name: user.name, text, createdAt: row!.createdAt.toISOString(), file };
    });
    await broadcast(c, user.tid, id, { kind: "chat", message });
    return reply.status(201).send({ message });
  });

  /**
   * Shares a file in the session: the host, presenters and trainers always (also before it
   * starts, as a handout); participants while it is live, if the host allows it.
   */
  app.post("/v1/live-sessions/:id/files", { ...authed, bodyLimit: LIVE_FILE_MAX_BYTES + 1024 }, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    let name: string;
    try {
      name = decodeURIComponent(String(req.headers["x-file-name"] ?? ""))
        .trim()
        .slice(0, 200);
    } catch {
      name = "";
    }
    const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
    if (!name || !ext || !LIVE_FILE_TYPES[ext])
      throw new HttpError(415, "unsupported_file", "this kind of file can't be shared");
    if (!(req.body instanceof Readable))
      throw new HttpError(415, "unsupported_media_type", "send the file as application/octet-stream");
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await visible(tx, user, id);
      if (s.status === "ended") throw new HttpError(409, "ended", "this session has ended");
      const me = (await repo.participants(tx, id)).find((p) => p.userId === user.sub);
      const trainer = isModerator(s, user) || me?.role === "presenter" || (can(user, "teach") && !!me);
      if (!trainer && !(s.participantUploads && s.status === "live" && me)) throw forbidden();
    });
    const fileId = randomUUID();
    const key = `live-files/${user.tid}/${id}/${fileId}`;
    let bytes: number;
    try {
      ({ bytes } = await store.put(key, req.body, { maxBytes: LIVE_FILE_MAX_BYTES }));
    } catch (err) {
      if (err instanceof TooLargeError) throw new HttpError(413, "file_too_large", "files may be at most 50 MB");
      throw err;
    }
    // Made by a model? What the uploader says, and what the file itself carries (ADR 0317).
    const checked = await checkStoredUpload({ config, store }, key, bytes, declaredAi(req.headers));
    bytes = checked.bytes;
    const file = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      await tx`
        insert into live_session_files (id, tenant_id, session_id, uploaded_by, name, size_bytes, storage_key, ai_generated)
        values (${fileId}, ${user.tid}, ${id}, ${user.sub}, ${name}, ${bytes}, ${key}, ${checked.ai})
      `;
      return (await sessionFiles(tx, config, id, user.tid)).find((f) => f.id === fileId)!;
    });
    await pushFiles(c, user.tid, id);
    return reply.status(201).send({ file });
  });
}

/** Taking a shared file away, downloading one, and whiteboard strokes without a media server. */
export function fileRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, hub, store, config, authed } = c;

  /** The one who shared it, or a moderator, takes a file away (from the chat too). */
  app.delete("/v1/live-sessions/:id/files/:fileId", authed, async (req, reply) => {
    const { id, fileId } = z.object({ id: z.uuid(), fileId: z.uuid() }).parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await visible(tx, user, id);
      const [f] = await tx<
        { name: string; uploadedBy: string | null }[]
      >`select name, uploaded_by from live_session_files where id = ${fileId} and session_id = ${id}`;
      if (!f) throw notFound("file");
      if (f.uploadedBy !== user.sub && !isModerator(s, user) && !(await isPresenter(tx, id, user.sub)))
        throw forbidden();
      // To the trash (ADR 0326): the file stays in the store until it is deleted for good.
      await trashInOrganisation(tx, {
        tenantId: user.tid,
        kind: "live_file",
        itemId: fileId,
        title: f.name,
        ownerUserId: f.uploadedBy,
        deletedBy: user.sub,
        scope: "organisation",
      });
    });
    await pushFiles(c, user.tid, id);
    return reply.status(204).send();
  });

  /** Downloads a file through its link, signed in (ADR 0337: the link and the session; it expires). */
  app.get("/v1/live-files/:token", { preHandler: [app.signedInMedia] }, async (req, reply) => {
    const { token } = req.params as { token: string };
    const claims = verifyMediaToken(config.keys.media, token, "live_file");
    if (!claims) return reply.status(403).send({ error: "forbidden", message: "invalid or expired link" });
    if (!(await mayViewMedia(sql, req.mediaViewer, claims, "live_file")))
      return reply.code(403).send({ error: "forbidden", message: "this link is for people of its organisation" });
    const f = await withTenant(sql, { tenantId: claims.t, system: true }, async (tx) => {
      const [row] = await tx<
        { name: string; storageKey: string }[]
      >`select name, storage_key from live_session_files where id = ${claims.a}`;
      return row;
    });
    const stream = f && (await store.get(f.storageKey));
    if (!f || !stream) return reply.status(404).send({ error: "not_found", message: "not found" });
    const ext = /\.([a-z0-9]+)$/i.exec(f.name)?.[1]?.toLowerCase() ?? "";
    return reply
      .header("content-type", LIVE_FILE_TYPES[ext] ?? "application/octet-stream")
      .header("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`)
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, max-age=3600")
      .send(stream);
  });

  /**
   * Relays whiteboard strokes when there is no media server to carry them as data messages.
   * Those who may draw: presenters in the main room, and everyone in a breakout room.
   */
  app.post("/v1/live-sessions/:id/board", { ...authed, bodyLimit: 25 * 1024 * 1024 }, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { update, to } = parseBody(RelayBoardRequest, req.body);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await visible(tx, user, id);
      requireLive(s);
      const me = (await repo.participants(tx, id)).find((p) => p.userId === user.sub);
      const draws = me && (me.role !== "attendee" || (s.breakoutsOpen && me.breakoutRoom !== null));
      if (!draws) throw forbidden();
    });
    const event: SessionEvent = { kind: "board", from: user.sub, update: update as BoardUpdate };
    if (to) await hub.publish(topics.user(user.tid, to), { ...event, sessionId: id });
    else await broadcast(c, user.tid, id, event);
    return reply.status(202).send({ ok: true });
  });
}
