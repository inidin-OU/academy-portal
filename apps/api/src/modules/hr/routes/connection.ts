/**
 * The HR connection itself: reading it with its recent runs and the HR system's fields, creating a connector
 * for it and removing it.
 */
import type { FastifyInstance } from "fastify";
import { CreateHrConnectorRequest } from "@academy/contracts";
import { audit } from "../../../compliance/audit.js";
import { withTenant, type Tx } from "../../../db/client.js";
import { notFound, parseBody } from "../../../errors.js";
import { providerFailure } from "../../../integrations/http.js";
import {
  assertHrAdmin,
  F_HR_CREDENTIALS,
  sourceFor,
  toRun,
  type HrCredentials,
  type RunRow,
} from "../../../hr/sync.js";
import { hashConnectorToken, newConnectorToken, tokenPrefix } from "../../../knowledge/connectors.js";
import type { HrRouteContext, Row } from "./context.js";

async function runs(tx: Tx) {
  return (await tx<RunRow[]>`select * from hr_runs order by started_at desc limit 20`).map(toRun);
}

/** Registers the routes that read the connection with its runs and list the fields the HR system offers. */
export function registerConnectionReads(app: FastifyInstance, ctx: HrRouteContext) {
  const { deps, sql, keyring, admins, view, withConnector } = ctx;
  app.get("/v1/admin/hr", admins, async (req) =>
    withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const row = await withConnector(tx, (await tx<Row[]>`select * from hr_connections`)[0]);
      // A new connection starts in the organisation's zone (ADR 0535); the HR system's own zone may differ.
      const [pending] = await tx<{ n: number; zone: string }[]>`
        select count(*)::int as n, (select time_zone from tenants where id = ${req.user.tid}) as zone from hr_identity_pending`;
      const connection = row ? { ...view(row), identityUpdatesPending: pending!.n } : null;
      return { connection, runs: await runs(tx), organisationTimeZone: pending!.zone };
    }),
  );

  app.get("/v1/admin/hr/fields", admins, async (req) => {
    const tenantId = req.user.tid;
    const { row, creds } = await withTenant(sql, { tenantId }, async (tx) => {
      const [row] = await tx<Row[]>`select * from hr_connections`;
      if (!row) throw notFound("HR connection");
      return {
        row,
        creds: await keyring.openJson<HrCredentials>(tx, tenantId, F_HR_CREDENTIALS, JSON.parse(row.credentials)),
      };
    });
    const source = sourceFor(deps, row, creds);
    const fields =
      (await source.fields?.().catch((err) => {
        throw providerFailure(err);
      })) ?? [];
    await withTenant(sql, { tenantId }, (tx) => assertHrAdmin(tx, req.user.sub));
    return { fields };
  });
}

/** Registers the routes that create a connector for the HR connection and remove the connection. */
export function registerConnectorAndRemoval(app: FastifyInstance, ctx: HrRouteContext) {
  const { sql, config, admins } = ctx;
  /**
   * A connector for the HR connection (ADR 0063), installed where the HR source is. Its token is
   * shown once. It signs in even while knowledge sources are off, for people only.
   */
  app.post("/v1/admin/hr/connector", admins, async (req, reply) => {
    const body = parseBody(CreateHrConnectorRequest, req.body);
    const token = newConnectorToken(config.cell.id);
    const connector = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [row] = await tx<{ id: string }[]>`
        insert into knowledge_connectors (tenant_id, name, mode, connector_type, manifest, settings, secrets, token_hash, token_prefix, created_by, for_people)
        values (${req.user.tid}, ${body.name}, 'customer', ${body.type}, null, ${tx.json({})}, null, ${hashConnectorToken(token)}, ${tokenPrefix(token)}, ${req.user.sub}, true) returning id`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "hr.connector_created",
        target: `knowledge_connector:${row!.id}`,
        details: { type: body.type },
      });
      return { id: row!.id, name: body.name, type: body.type };
    });
    return reply.code(201).send({ connector, token, apiUrl: config.cell.apiUrl });
  });

  app.delete("/v1/admin/hr", admins, async (req) => {
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await tx`select id from tenants where id = ${user.tid} for update`;
      await assertHrAdmin(tx, user.sub);
      const [row] = await tx`delete from hr_connections returning id`;
      if (!row) throw notFound("HR connection");
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "hr.disconnected" });
    });
    return { ok: true };
  });
}
