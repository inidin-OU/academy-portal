/**
 * The connector API's routes on a source's own state: its cursor, its change subscription, the documents the
 * portal knows, and the report of a finished run.
 */
import type { FastifyInstance } from "fastify";
import type postgres from "postgres";
import { RunReport, SourceState, SourceSubscription, connectorPaths, type KnownDocuments } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { parseBody } from "../../../errors.js";
import { connectorMessageForPeople } from "../../../knowledge/connector-message.js";
import { F_CURSOR, type ConnectorApiContext } from "./context.js";

/** Registers reading and saving a source's cursor and subscription, and the list of documents the portal knows. */
export function registerSourceState(app: FastifyInstance, ctx: ConnectorApiContext) {
  const { sql, keyring, connectorOf, guarded, sourceOf } = ctx;

  app.get(connectorPaths.state(":id"), guarded, async (req) => {
    const c = connectorOf(req);
    const { id } = req.params as { id: string };
    return withTenant(sql, { tenantId: c.tenantId }, async (tx) => {
      await sourceOf(tx, c, id);
      const [row] = await tx<{ cursor: string | null }[]>`select cursor from knowledge_sources where id = ${id}`;
      return { cursor: row!.cursor ? await keyring.decrypt(tx, c.tenantId, F_CURSOR, row!.cursor) : null };
    });
  });

  /** The change subscription the connector registered with its source (ADR 0019). */
  app.put(connectorPaths.subscription(":id"), guarded, async (req) => {
    const c = connectorOf(req);
    const { id } = req.params as { id: string };
    const body = parseBody(SourceSubscription, req.body);
    return withTenant(sql, { tenantId: c.tenantId }, async (tx) => {
      await sourceOf(tx, c, id);
      await tx`update knowledge_sources set subscription_id = ${body.id}, subscription_expires_at = ${new Date(body.expiresAt)} where id = ${id}`;
      return { ok: true };
    });
  });

  app.put(connectorPaths.state(":id"), guarded, async (req) => {
    const c = connectorOf(req);
    const { id } = req.params as { id: string };
    const { cursor } = parseBody(SourceState, req.body);
    await withTenant(sql, { tenantId: c.tenantId }, async (tx) => {
      await sourceOf(tx, c, id);
      const sealed = cursor === null ? null : await keyring.encrypt(tx, c.tenantId, F_CURSOR, cursor);
      await tx`update knowledge_sources set cursor = ${sealed}, updated_at = now() where id = ${id}`;
    });
    return { ok: true };
  });

  app.get(connectorPaths.documents(":id"), guarded, async (req): Promise<KnownDocuments> => {
    const c = connectorOf(req);
    const { id } = req.params as { id: string };
    const after =
      typeof (req.query as { after?: unknown }).after === "string" ? (req.query as { after: string }).after : "";
    return withTenant(sql, { tenantId: c.tenantId }, async (tx) => {
      await sourceOf(tx, c, id);
      const rows = await tx<{ externalId: string; etag: string }[]>`
        select external_id, etag from knowledge_documents where source_id = ${id} and external_id > ${after}
        order by external_id collate "C" limit 1001
      `;
      const page = rows.slice(0, 1000);
      return { documents: page, next: rows.length > 1000 ? page.at(-1)!.externalId : null };
    });
  });
}

/** Registers the run report: the source's last sync, its next one, and items that weren't delivered. */
export function registerRunReports(app: FastifyInstance, ctx: ConnectorApiContext) {
  const { sql, connectorOf, guarded, sourceOf } = ctx;

  app.post(connectorPaths.runs(":id"), guarded, async (req) => {
    const c = connectorOf(req);
    const { id } = req.params as { id: string };
    const sent = parseBody(RunReport, req.body);
    // The source's last sync shows these messages to its administrators: cleaned like any connector answer.
    const report = {
      ...sent,
      errors: sent.errors.map((e) => ({ ...e, message: connectorMessageForPeople(e.message) })),
    };
    await withTenant(sql, { tenantId: c.tenantId }, async (tx) => {
      await sourceOf(tx, c, id);
      await tx`
        update knowledge_sources set last_run = ${tx.json(report as unknown as postgres.JSONValue)}, last_sync_at = ${report.finishedAt},
          next_sync_at = ${report.finishedAt}::timestamptz + sync_every, sync_requested_at = null, updated_at = now()
        where id = ${id}
      `;
      // Items the connector couldn't deliver stop waiting; they are asked for again when they change.
      const undelivered = report.errors.flatMap((e) => (e.externalId ? [e.externalId] : []));
      if (undelivered.length) {
        await tx`
          update knowledge_documents set status = 'skipped', status_reason = 'not_delivered', updated_at = now()
          where source_id = ${id} and status = 'awaiting_content' and external_id = any(${undelivered})
        `;
      }
    });
    return { ok: true };
  });
}
