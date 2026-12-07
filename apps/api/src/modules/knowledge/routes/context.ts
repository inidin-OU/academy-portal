/**
 * What the knowledge admin route parts share, built once per registration: the services, the administrators' route
 * options, and the helpers that load connectors and sources, show a connector, and set a source's classes.
 */
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type postgres from "postgres";
import { z } from "zod";
import type { ConnectorManifest } from "@academy/contracts";
import type { Config } from "../../../config.js";
import type { Keyring } from "../../../crypto/keyring.js";
import type { Sql, Tx } from "../../../db/client.js";
import { HttpError, notFound } from "../../../errors.js";
import { requirePermission } from "../../../auth/plugin.js";
import {
  connectorColumns,
  connectorView,
  manifestOf,
  sourceColumns,
  type ConnectorRow,
  type SourceRow,
} from "../../../knowledge/connectors.js";
import type { ConnectorRelay } from "../../../knowledge/relay.js";
import { knowledgeEnabled } from "../../mentor/access.js";

/** A connector, source or document by its id. */
export const IdParams = z.object({ id: z.uuid() });

/** The services the knowledge admin routes use. */
export interface KnowledgeRouteDeps {
  sql: Sql;
  redis: Redis;
  keyring: Keyring;
  config: Config;
  relay: ConnectorRelay;
}

/**
 * Builds the context the knowledge admin route parts share: the administrators' route options (signed in, allowed
 * to manage the organisation, knowledge sources on) and the helpers the connector and source routes use.
 */
export function knowledgeContext(app: FastifyInstance, { sql, redis, keyring, config, relay }: KnowledgeRouteDeps) {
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

  const jsonOrNull = (tx: Tx, value: unknown) => (value ? tx.json(value as postgres.JSONValue) : null);
  const loadConnector = async (tx: Tx, id: string) => {
    const [row] = await tx<
      ConnectorRow[]
    >`select ${connectorColumns(tx)} from knowledge_connectors c where c.id = ${id}`;
    if (!row) throw notFound("connector");
    return row;
  };
  const view = async (tx: Tx, tenantId: string, row: ConnectorRow) =>
    connectorView(tx, keyring, tenantId, row, (await relay.online([row.id])).has(row.id));
  const needManifest = (row: ConnectorRow): ConnectorManifest => {
    const m = manifestOf(row);
    if (!m)
      throw new HttpError(
        409,
        "connector_not_ready",
        "the connector hasn't connected yet, so its settings aren't known",
      );
    return m;
  };
  const loadSource = async (tx: Tx, id: string) => {
    const [row] = await tx<SourceRow[]>`select ${sourceColumns(tx)} from knowledge_sources s where s.id = ${id}`;
    if (!row) throw notFound("source");
    return row;
  };
  const checkClasses = async (tx: Tx, classIds: string[]) => {
    if (!classIds.length) return;
    const found = await tx`select id from classes where id = any(${classIds})`;
    if (found.length !== new Set(classIds).size)
      throw new HttpError(400, "class_not_found", "a chosen class doesn't exist");
  };
  const setClasses = async (tx: Tx, tenantId: string, sourceId: string, classIds: string[]) => {
    await tx`delete from knowledge_source_classes where source_id = ${sourceId}`;
    for (const classId of new Set(classIds))
      await tx`insert into knowledge_source_classes (tenant_id, source_id, class_id) values (${tenantId}, ${sourceId}, ${classId})`;
  };

  return {
    sql,
    redis,
    keyring,
    config,
    relay,
    admins,
    jsonOrNull,
    loadConnector,
    view,
    needManifest,
    loadSource,
    checkClasses,
    setClasses,
  };
}

/** What every knowledge admin route part gets: the services, the administrators' options and the shared helpers. */
export type KnowledgeRouteContext = ReturnType<typeof knowledgeContext>;
