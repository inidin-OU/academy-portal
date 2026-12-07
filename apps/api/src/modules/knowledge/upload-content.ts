import type { Readable } from "node:stream";
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import type { KnowledgeUploadView } from "@academy/contracts";
import type { Config } from "../../config.js";
import type { Sql, Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { appendPart, partsState, startParts, type PartsState } from "../../knowledge/chunked.js";
import type { KnowledgeIntake } from "../../knowledge/intake.js";
import { receiveFile } from "../../knowledge/receive.js";
import { uploads, uploadView } from "../../knowledge/uploads.js";

/**
 * The bytes of a person's upload (ADR 0400): in one piece, or in parts for a large file (ADR 0475),
 * each part under the same sign-in as the upload. Checked, scanned and read like a connector's file,
 * then deleted (ADR 0393, 0394).
 */

const IdParams = z.object({ id: z.uuid() });
const Announce = z.object({ size: z.number().int().positive(), sha256: z.string().regex(/^[0-9a-f]{64}$/) });
const Offset = z.object({ offset: z.coerce.number().int().min(0) });

interface Deps {
  sql: Sql;
  intake: KnowledgeIntake;
  config: Config;
  uploaders: { preHandler: preHandlerHookHandler[] };
  tenant: <T>(req: FastifyRequest, fn: (tx: Tx) => Promise<T>) => Promise<T>;
}

export function uploadContentRoutes(files: FastifyInstance, deps: Deps): void {
  const { sql, intake, config, uploaders, tenant } = deps;
  const receiving = { sql, intake, maxFileBytes: config.knowledge.maxFileBytes, limits: config.knowledge.limits };

  /** The person's own upload that waits for its bytes. */
  const waiting = async (req: FastifyRequest) => {
    const { id } = IdParams.parse(req.params);
    const [doc] = await tenant(req, (tx) => uploads(tx, { ids: [id], by: req.user.sub }));
    if (!doc) throw notFound("upload");
    if (doc.status !== "awaiting_content")
      throw new HttpError(409, "upload_received", "this file was received already: upload it again for a new version");
    return { doc, ref: { tenantId: req.user.tid, id, name: doc.title } };
  };
  const skip = (req: FastifyRequest, id: string) => (reason: string) =>
    tenant(
      req,
      (tx) =>
        tx`update knowledge_documents set status = 'skipped', status_reason = ${reason}, updated_at = now() where id = ${id}`,
    );
  /** The file is in: its hash on the document and in the audit log. */
  const received = (req: FastifyRequest, id: string, sha256: string, held: boolean) =>
    tenant(req, async (tx) => {
      await tx`update knowledge_documents set etag = ${sha256} where id = ${id}`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "knowledge.upload_received",
        target: `knowledge_document:${id}`,
        details: { sha256, held },
      });
      return uploadView((await uploads(tx, { ids: [id] }))[0]!);
    });

  files.put(
    "/v1/knowledge/uploads/:id/content",
    { ...uploaders, bodyLimit: config.knowledge.maxFileBytes + 64 * 1024 },
    async (req, reply): Promise<{ upload: KnowledgeUploadView }> => {
      const { doc, ref } = await waiting(req);
      const sha256 = await receiveFile(receiving, ref, req.body as Readable, skip(req, ref.id));
      return reply.status(202).send({ upload: await received(req, ref.id, sha256, doc.held) });
    },
  );

  // In parts (ADR 0475): announce the size and hash, then send the parts, each again if it failed.
  files.post("/v1/knowledge/uploads/:id/content/parts", uploaders, async (req): Promise<{ parts: PartsState }> => {
    const { ref } = await waiting(req);
    return { parts: await startParts(receiving, ref, parseBody(Announce, req.body)) };
  });
  files.get("/v1/knowledge/uploads/:id/content/parts", uploaders, async (req): Promise<{ parts: PartsState }> => {
    const { ref } = await waiting(req);
    const parts = await partsState(sql, ref);
    if (!parts) throw notFound("upload in parts");
    return { parts };
  });
  files.put(
    "/v1/knowledge/uploads/:id/content/parts",
    { ...uploaders, bodyLimit: 64 * 1048576 + 64 * 1024 },
    async (req, reply): Promise<{ parts: PartsState & { done: boolean }; upload?: KnowledgeUploadView }> => {
      const { doc, ref } = await waiting(req);
      const { offset } = Offset.parse(req.query);
      const parts = await appendPart(receiving, ref, offset, req.body as Readable, skip(req, ref.id));
      if (!parts.done) return { parts };
      return reply.status(202).send({ parts, upload: await received(req, ref.id, parts.sha256, doc.held) });
    },
  );
}
