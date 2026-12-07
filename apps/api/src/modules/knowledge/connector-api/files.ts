/**
 * The connector API's file routes in their own scope, where bodies are streamed and not parsed: a document's
 * content in one piece or in parts, and an original fetched for an administrator.
 */
import type { Readable } from "node:stream";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { ContentEnvelope } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, parseBody } from "../../../errors.js";
import { transcriptMarkdown } from "../../../knowledge/recordings.js";
import { connectorPartRoutes, fileDocument, receiveConnectorFile } from "../connector-content.js";
import { registerFetchResult } from "./answers.js";
import { MAX_MARKDOWN_BYTES, type ConnectorApiContext } from "./context.js";

/** Registers a document's content in one piece: Markdown, a transcript, or a file to read. */
function registerContentUpload(files: FastifyInstance, ctx: ConnectorApiContext) {
  const { sql, config, intake, connectorOf, guarded, sourceOf } = ctx;

  files.put(
    "/v1/connector/sources/:id/documents/:externalId/content",
    // In one piece up to 50 MB (JSON is parsed in memory); larger files come in parts (ADR 0475).
    {
      ...guarded,
      bodyLimit: Math.max(Math.min(config.knowledge.maxFileBytes, 50 * 1048576), MAX_MARKDOWN_BYTES) + 64 * 1024,
    },
    async (req, reply) => {
      const c = connectorOf(req);
      const { id, externalId } = req.params as { id: string; externalId: string };
      const json = (req.headers["content-type"] ?? "").startsWith("application/json");
      const doc = await withTenant(sql, { tenantId: c.tenantId }, async (tx) =>
        fileDocument(tx, await sourceOf(tx, c, id), id, externalId),
      );
      const skip = async (reason: string) =>
        withTenant(
          sql,
          { tenantId: c.tenantId },
          (tx) =>
            tx`update knowledge_documents set status = 'skipped', status_reason = ${reason}, updated_at = now() where id = ${doc.id}`,
        );

      if (json) {
        const content = parseBody(ContentEnvelope, req.body);
        // A recording the connector transcribed itself is taken as what was said (ADR 0399).
        if ((content.type === "audio" || content.type === "video") && content.transcript.length) {
          const transcript = transcriptMarkdown(doc.title, content.transcript);
          const result = transcript
            ? await intake.storeMarkdown(
                c.tenantId,
                doc.id,
                transcript,
                content.type === "video" ? content.language : undefined,
              )
            : "empty";
          if (result === "empty") await skip("empty");
          return reply.status(200).send({ result });
        }
        if (content.type !== "document") {
          await skip("content_type_unsupported");
          throw new HttpError(415, "content_type_unsupported", `${content.type} content isn't processed yet`);
        }
        const result = await intake.storeMarkdown(c.tenantId, doc.id, content.markdown, content.language);
        return reply.status(200).send({ result });
      }

      await receiveConnectorFile({ sql, intake, config }, c.tenantId, doc, req.body as Readable);
      return reply.status(202).send({ result: "reading" });
    },
  );
}

/** Registers the file routes in one scope that streams every body: content, content in parts, fetched originals. */
export async function registerFileRoutes(app: FastifyInstance, ctx: ConnectorApiContext) {
  const { sql, config, intake, connectorOf, guarded, sourceOf } = ctx;

  // Content and originals come as files: their bodies are streamed, not parsed.
  await app.register(async (files) => {
    files.addContentTypeParser(
      "*",
      (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
    );

    registerContentUpload(files, ctx);
    connectorPartRoutes(files, {
      sql,
      intake,
      config,
      guarded,
      documentOf: async (req) => {
        const c = connectorOf(req);
        const { id, externalId } = req.params as { id: string; externalId: string };
        const doc = await withTenant(sql, { tenantId: c.tenantId }, async (tx) =>
          fileDocument(tx, await sourceOf(tx, c, id), id, externalId),
        );
        return { tenantId: c.tenantId, doc };
      },
    });

    registerFetchResult(files, ctx);
  });
}
