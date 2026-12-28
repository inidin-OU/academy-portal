// The routes of a knowledge document's handling (ADR 0494): how an administrator wants it read and searched.
import type { FastifyInstance, RouteShorthandOptions } from "fastify";
import { z } from "zod";
import { KnowledgeHandlingRequest, type KnowledgeHandling } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { processedAnyway } from "../../knowledge/handling.js";
import type { ConnectorRelay } from "../../knowledge/relay.js";
import { knowledgeEnabled } from "../mentor/access.js";
import { analyseAgain } from "./documents.js";
import { warnIgnored } from "../../logging/ignored.js";

const IdParams = z.object({ id: z.uuid() });
/** Documents a handling can be set for: read at least once, not still waiting for their content. */
const SETTABLE = new Set(["pending", "ready", "review", "excluded", "skipped", "failed"]);

/** How an administrator wants a document handled (ADR 0494). */
export async function knowledgeHandlingRoutes(
  app: FastifyInstance,
  { sql, relay }: { sql: Sql; relay?: ConnectorRelay },
) {
  const admins = {
    preHandler: [
      app.authenticate,
      requirePermission("manageOrg"),
      async (req: { user: { tid: string } }) => {
        if (!(await knowledgeEnabled(sql, req.user.tid)))
          throw new HttpError(409, "knowledge_disabled", "knowledge sources aren't switched on for your organisation");
      },
    ],
  };

  rereadRoute(app, admins, { sql, relay });

  /**
   * Sets a document's handling. Skip leaves it out now (its passages go) and keeps it out, also when
   * it changes in its source. Auto, force and search only have it analysed again, except between force
   * and search only: the portal keeps the same of both. Recorded with what it was before.
   */
  app.post(
    "/v1/admin/knowledge/documents/:id/handling",
    admins,
    async (req): Promise<{ handling: KnowledgeHandling; status: string }> => {
      const { id } = IdParams.parse(req.params);
      const { handling } = parseBody(KnowledgeHandlingRequest, req.body);
      const { tid: tenantId, sub: actorId } = req.user;
      return withTenant(sql, { tenantId }, async (tx) => {
        const [d] = await tx<{ status: string; handling: KnowledgeHandling }[]>`
          select status, handling from knowledge_documents where id = ${id} for update
        `;
        if (!d) throw notFound("document");
        if (d.handling === handling) return { handling, status: d.status };
        if (!SETTABLE.has(d.status))
          throw new HttpError(409, "not_analysed", "the document hasn't been read yet; choose once it has");
        let status = d.status;
        if (handling === "skip") {
          await tx`delete from knowledge_document_chunks where document_id = ${id}`;
          await tx`delete from knowledge_document_topics where document_id = ${id}`;
          status = "excluded";
          await tx`
            update knowledge_documents set status = 'excluded', status_reason = 'skipped_by_admin', decision = 'exclude',
              decided_by = ${actorId}, decided_at = now(), summary = null, stage = null, updated_at = now()
            where id = ${id}
          `;
        } else if (!(processedAnyway(handling) && processedAnyway(d.handling))) {
          status = await analyseAgain(tx, id);
        }
        await tx`
          update knowledge_documents set handling = ${handling}, handling_by = ${actorId}, handling_at = now(), updated_at = now()
          where id = ${id}
        `;
        await audit(tx, {
          tenantId,
          actorId,
          action: "knowledge.document_handling",
          target: `knowledge_document:${id}`,
          details: { from: d.handling, to: handling, status },
        });
        return { handling, status };
      });
    },
  );
}

/** Statuses a document can't be read again in: a trainer's upload waits for an administrator first. */
const NOT_REREAD = new Set(["quarantined"]);

/**
 * Reads a document again from the start, on request (ADR 0494): also one that hangs (waiting, being
 * read, being analysed) or failed. Whatever runs for it stops: its intake job goes (the sweep removes
 * its file), its lease and attempts are reset, and its source is asked for it again at once. An
 * upload has no source to ask: it is analysed again from its passages, or has to be uploaded again.
 */
function rereadRoute(
  app: FastifyInstance,
  admins: RouteShorthandOptions,
  { sql, relay }: { sql: Sql; relay?: ConnectorRelay },
) {
  app.post("/v1/admin/knowledge/documents/:id/reread", admins, async (req): Promise<{ status: string }> => {
    const { id } = IdParams.parse(req.params);
    const { tid: tenantId, sub: actorId } = req.user;
    const done = await withTenant(sql, { tenantId }, async (tx) => {
      const [d] = await tx<
        { status: string; sourceId: string; connectorId: string; forUploads: boolean; passages: number }[]
      >`
        select d.status, d.source_id, s.connector_id, c.for_uploads,
          (select count(*)::int from knowledge_document_chunks k where k.document_id = d.id) as passages
        from knowledge_documents d join knowledge_sources s on s.id = d.source_id join knowledge_connectors c on c.id = s.connector_id
        where d.id = ${id} for update of d
      `;
      if (!d) throw notFound("document");
      if (NOT_REREAD.has(d.status))
        throw new HttpError(409, "awaiting_approval", "approve or refuse the upload before it is read again");
      await tx`delete from knowledge_intake_jobs where document_id = ${id}`;
      let status: string;
      if (d.forUploads) {
        if (!d.passages) throw new HttpError(409, "upload_again", "an upload is read again by uploading it again");
        status = await analyseAgain(tx, id);
      } else {
        status = "awaiting_content";
        await tx`
          update knowledge_documents set status = 'awaiting_content', status_reason = null, decision = null, decided_by = null, decided_at = null,
            handling = case when handling = 'skip' then 'auto' else handling end, etag = '', content_hash = null, progress = null, stage = null,
            attempts = 0, locked_until = null, run_after = now(), updated_at = now()
          where id = ${id}
        `;
        await tx`update knowledge_sources set sync_requested_at = now(), updated_at = now() where id = ${d.sourceId}`;
      }
      await audit(tx, {
        tenantId,
        actorId,
        action: "knowledge.document_reread",
        target: `knowledge_document:${id}`,
        details: { from: d.status, status },
      });
      return { status, connectorId: d.forUploads ? null : d.connectorId, sourceId: d.sourceId };
    });
    // The connector fetches what is missing at once, if it is online; otherwise on its next sync.
    if (done.connectorId)
      await relay
        ?.notify(done.connectorId, { op: "notify", event: "syncNow", sourceId: done.sourceId })
        .catch(
          warnIgnored("knowledge.connector-notify", "the connector isn't told to sync now: it syncs at its next round"),
        );
    return { status: done.status };
  });
}
