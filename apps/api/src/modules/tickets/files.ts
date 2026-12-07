/** The ticket attachments' routes: the upload to a message of one's own and the downloads, signed in or by link. */
import type { FastifyInstance } from "fastify";
import { scanStoredUpload } from "../../security/upload-scan.js";
import type { Readable } from "node:stream";
import { z } from "zod";
import { TICKET_FILE_MAX_BYTES, type TicketFile } from "@academy/contracts";
import { HttpError, notFound } from "../../errors.js";
import { TooLargeError } from "../../storage/store.js";
import { fileLinkValid } from "./file-link.js";
import { ticketCall } from "./console.js";
import type { TicketContext } from "./shared.js";

import { attachmentDisposition } from "../../http/attachment.js";

const FileParams = z.object({ id: z.uuid(), fileId: z.uuid() });
const MessageParams = z.object({ id: z.uuid(), messageId: z.uuid() });

/** Shown inline (pictures, PDFs); everything else downloads as a file. */
const SAFE_TYPES = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif"]);

/** The upload of one file to a message of one's own, scanned once stored. */
export function registerTicketUpload(app: FastifyInstance, { sql, store, signedIn, me, view }: TicketContext) {
  /**
   * One file as the raw body, added to a message of one's own; its name and type come in `x-filename` (URL-encoded)
   * and `x-file-type`.
   */
  app.post(
    "/v1/tickets/:id/messages/:messageId/files",
    { ...signedIn, bodyLimit: TICKET_FILE_MAX_BYTES + 1024 },
    async (req, reply) => {
      const { id, messageId } = MessageParams.parse(req.params);
      const m = await me(req);
      const v = await view(m, id);
      if (v.access.readOnly) throw new HttpError(403, "forbidden", "you can read this ticket but not add to it");
      const own = v.messages.some(
        (x) =>
          x.id === messageId &&
          ((!!m.accountId && x.authorAccountId === m.accountId) || (!!m.userId && x.authorUserId === m.userId)),
      );
      if (!own) throw notFound("message");
      const fileId = crypto.randomUUID();
      const key = `tickets/${id}/${fileId}`;
      const filename = cleanName(req.headers["x-filename"] as string | undefined);
      const contentType =
        (String(req.headers["x-file-type"] || "application/octet-stream").split(";")[0] ?? "").trim().slice(0, 100) ||
        "application/octet-stream";
      let bytes: number;
      try {
        ({ bytes } = await store.put(key, req.body as Readable, { maxBytes: TICKET_FILE_MAX_BYTES }));
      } catch (err) {
        if (err instanceof TooLargeError) throw new HttpError(413, "too_large", "files can be at most 10 MB");
        throw err;
      }
      // Scanned once stored; refused and deleted when it may not be kept (ADR 0407).
      await scanStoredUpload(store, key, bytes, "ticket attachment");
      try {
        await ticketCall(sql, "ticket_file_add", m, id, {
          id: fileId,
          messageId,
          filename,
          contentType,
          sizeBytes: bytes,
          storageKey: key,
        });
      } catch (err) {
        await store.deletePrefix(key);
        throw err;
      }
      return reply
        .status(201)
        .send({ file: { id: fileId, filename, contentType, sizeBytes: bytes } satisfies TicketFile });
    },
  );
}

/** The downloads: for a signed-in person who may see the ticket, and by a link the admin console signed. */
export function registerTicketDownloads(app: FastifyInstance, { sql, store, config, signedIn, me }: TicketContext) {
  async function sendFile(
    reply: import("fastify").FastifyReply,
    file: { filename: string; contentType: string; storageKey: string },
  ) {
    const stream = await store.get(file.storageKey);
    if (!stream) throw notFound("file");
    return reply
      .header("content-type", SAFE_TYPES.has(file.contentType) ? file.contentType : "application/octet-stream")
      .header("content-disposition", attachmentDisposition(file.filename))
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, no-store")
      .send(stream);
  }

  /** Always a download: a file someone attached is not shown as a page of ours. */
  app.get("/v1/tickets/:id/files/:fileId", signedIn, async (req, reply) => {
    const { id, fileId } = FileParams.parse(req.params);
    const file = await ticketCall<{ filename: string; contentType: string; storageKey: string }>(
      sql,
      "ticket_file_get",
      await me(req),
      id,
      fileId,
    );
    return sendFile(reply, file);
  });

  /**
   * An attachment the admin console's team opens: a link the console signed (its ADR 0004), valid a
   * few minutes, checked with the key both have; no sign-in here.
   */
  const LinkQuery = z.object({ exp: z.coerce.number().int(), sig: z.string().min(20).max(100) });
  app.get("/v1/ticket-files/:fileId", async (req, reply) => {
    const fileId = z.uuid().parse((req.params as { fileId?: string }).fileId);
    const q = LinkQuery.parse(req.query);
    if (!fileLinkValid(config.consoleKmsKey, fileId, q.exp, q.sig))
      throw new HttpError(403, "link_invalid", "this link is not valid (any more)");
    const file = await ticketCall<{ filename: string; contentType: string; storageKey: string } | null>(
      sql,
      "ticket_file_locate",
      fileId,
    );
    if (!file) throw notFound("file");
    return sendFile(reply, file);
  });
}

/** A file name as given by the browser, without folders or control characters. */
function cleanName(raw: string | undefined) {
  let name = "";
  try {
    name = decodeURIComponent(raw ?? "");
  } catch {
    /* not valid percent-encoding: no name */
  }
  name = (name.split(/[\\/]/).pop() ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 255);
  return name || "file";
}
