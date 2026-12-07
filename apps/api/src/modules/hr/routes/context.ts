/**
 * What the HR admin route parts share, built once per registration: the services, the administrators' route
 * options, a connection row and its public view, and the connector behind a connection.
 */
import type { FastifyInstance } from "fastify";
import type { HrConnectionView } from "@academy/contracts";
import { requirePermission } from "../../../auth/plugin.js";
import { withTenant, type Tx } from "../../../db/client.js";
import { assertHrAdmin, type ConnectionRow, type HrDeps } from "../../../hr/sync.js";
import { manifestOf } from "../../../knowledge/connectors.js";

/** A row of `hr_connections` as the HR routes read it, with the connector's state when it has one. */
export interface Row extends ConnectionRow {
  connectorInfo?: HrConnectionView["connector"];
  credentialsHint: string;
  syncHour: number;
  lastRunAt: Date | null;
  lastSuccessAt: Date | null;
  hookSecrets: unknown;
  hookCompanyId: string | null;
  hookNeedsSetup: boolean;
  hookReceivedAt: Date | null;
}

const rowView = (r: Row, hookUrl: string, oauthRedirectUrl: string): HrConnectionView => ({
  revision: r.revision,
  kind: r.kind,
  credentialsHint: r.credentialsHint,
  ownedFields: r.ownedFields,
  identityOwnedFields: r.identityOwnedFields,
  matchBy: r.matchBy,
  createPeople: r.createPeople,
  deactivate: r.deactivate,
  teamsFrom: r.teamsFrom,
  syncHour: r.syncHour,
  syncTimeZone: r.syncTimeZone,
  fieldMappings: r.fieldMappings,
  enabled: r.enabled,
  baseUrl: r.baseUrl,
  database: r.database,
  file: r.fileSettings,
  rest: r.restSettings,
  connector: r.connectorInfo ?? null,
  needsAuthorization: r.kind === "orangehrm" && !r.oauthAuthorizedAt,
  oauthRedirectUrl: r.kind === "orangehrm" ? oauthRedirectUrl : null,
  confirmedAt: r.confirmedAt?.toISOString() ?? null,
  lastRunAt: r.lastRunAt?.toISOString() ?? null,
  lastSuccessAt: r.lastSuccessAt?.toISOString() ?? null,
  hookUrl:
    r.kind === "personio" || r.kind === "frappe" || r.kind === "factorial" || r.kind === "hibob" ? hookUrl : null,
  webhook: {
    configured: !!r.hookSecrets,
    companyId: r.hookCompanyId,
    needsSetup: r.hookNeedsSetup,
    pending: r.hookRequestedSeq !== r.hookProcessedSeq,
    lastReceivedAt: r.hookReceivedAt?.toISOString() ?? null,
  },
});

/**
 * Builds the context the HR admin route parts share: the administrators' route options (signed in, allowed to
 * manage the organisation and an HR administrator there), the public view of a connection and its connector.
 */
export function hrContext(app: FastifyInstance, deps: HrDeps) {
  const { sql, keyring, config } = deps;
  const admins = {
    preHandler: [
      app.authenticate,
      requirePermission("manageOrg"),
      async (req: import("fastify").FastifyRequest) => {
        await withTenant(sql, { tenantId: req.user.tid }, (tx) => assertHrAdmin(tx, req.user.sub));
      },
    ],
  };
  const oauthRedirect = `${config.cell.apiUrl}/v1/hr/oauth/callback`;
  const view = (row: Row) => rowView(row, `${config.cell.apiUrl}/v1/hr/hooks/${row.id}`, oauthRedirect);

  /** The connector behind a connection of kind `connector`, and whether it is there and able. */
  const withConnector = async (tx: Tx, row: Row | undefined) => {
    if (!row?.connectorId) return row;
    const [c] = await tx<{ id: string; name: string; type: string; manifest: unknown }[]>`
      select id, name, connector_type as type, manifest from knowledge_connectors where id = ${row.connectorId} and revoked_at is null`;
    if (!c) return row;
    const online = deps.connectors ? (await deps.connectors.online([c.id])).has(c.id) : false;
    return {
      ...row,
      connectorInfo: {
        id: c.id,
        name: c.name,
        type: c.type,
        online,
        people: !!manifestOf({ manifest: c.manifest, connectorType: c.type })?.capabilities.people,
      },
    };
  };
  return { deps, sql, keyring, config, admins, oauthRedirect, view, withConnector };
}

/** The shared context each HR admin route part receives. */
export type HrRouteContext = ReturnType<typeof hrContext>;
