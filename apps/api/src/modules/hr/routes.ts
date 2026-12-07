/**
 * The organisation's HR system routes: the admin routes in parts under routes/, sharing one context, with saving
 * the connection here, and the HR system's webhooks and OrangeHRM's callback in their own scope.
 */
import type { FastifyInstance } from "fastify";
import { contractEnded, contractEndedMessage } from "../organisation/contract-end.js";
import { z } from "zod";
import { isSelfHostedHr, SaveHrConnectionRequest, type HrFileSettings, type HrRestSettings } from "@academy/contracts";
import { can, rolesNotYours } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { keyHint, providerFailure } from "../../integrations/http.js";
import {
  assertHrAdmin,
  F_HR_CREDENTIALS,
  sourceFor,
  type ConnectionRow,
  type HrCredentials,
  type HrDeps,
} from "../../hr/sync.js";
import { receiveHrWebhook } from "../../hr/hooks.js";
import { orangeExchangeCode } from "../../hr/orangehrm.js";
import { checkWebhookUrl } from "../../webhooks/delivery.js";
import { hrSyncZone } from "../../hr/sync-zone.js";
import { hrContext, type HrRouteContext, type Row } from "./routes/context.js";
import { registerConnectionReads, registerConnectorAndRemoval } from "./routes/connection.js";
import { registerRuns } from "./routes/runs.js";
import { registerHookRemoval, registerHookSetup } from "./routes/hooks.js";
import { registerOAuthStart } from "./routes/oauth.js";

const HookParams = z.object({ connectionId: z.uuid() });

/** The save request as parsed. */
type SaveBody = z.output<typeof SaveHrConnectionRequest>;

/** The connection as stored before the save, with its credentials opened; null when there is none. */
type Existing = { row: Row; creds: HrCredentials } | null;

/** An address check that fails as the HR connection's own error. */
async function checkHrUrl(url: string, config: HrRouteContext["config"]): Promise<string> {
  return checkWebhookUrl(url, config).catch((err: HttpError) => {
    throw new HttpError(400, "hr_url_invalid", err.message);
  });
}

/**
 * The HR system's address: Personio has one address (another only for test systems); self-hosted systems give
 * theirs, public and https in production.
 */
async function checkedBaseUrl(body: SaveBody, config: HrRouteContext["config"]): Promise<string | null> {
  if (
    (body.kind === "personio" || body.kind === "factorial" || body.kind === "hibob") &&
    body.baseUrl &&
    config.env === "production"
  )
    throw new HttpError(400, "validation_failed", "baseUrl: only for test systems");
  return isSelfHostedHr(body.kind)
    ? (await checkHrUrl(body.baseUrl!, config)).replace(/\/$/, "")
    : (body.baseUrl ?? null);
}

/** The addresses a REST source or a file names are checked like the base address. */
async function checkSourceAddresses(body: SaveBody, config: HrRouteContext["config"]): Promise<void> {
  if (body.kind === "rest") {
    for (const url of [body.rest!.url, body.rest!.tokenUrl].filter((u): u is string => !!u)) {
      await checkHrUrl(url, config);
    }
  }
  if (body.kind === "file") {
    const f = body.file!;
    if (f.transport === "https") await checkHrUrl(f.url!, config);
    else await checkHrUrl(`https://${f.host}`, config);
  }
}

// Stored credentials belong to the system and server they were given for: never sent to a new address.
const target = (
  kind: string,
  base: string | null,
  f: HrFileSettings | null | undefined,
  r: HrRestSettings | null | undefined,
) =>
  JSON.stringify([
    kind,
    base,
    f ? (f.transport === "https" ? [f.transport, f.url] : [f.transport, f.host, f.port]) : null,
    r ? [new URL(r.url).origin, r.tokenUrl ? new URL(r.tokenUrl).origin : null, r.auth, r.headerName] : null,
  ]);

/** The credentials the request gives, when it gives enough of them. */
function givenCredentials(body: SaveBody): HrCredentials | undefined {
  // A token for a file or an API key needs no user name.
  const secretOnly =
    body.kind === "file" ||
    body.kind === "factorial" ||
    (body.kind === "rest" && (body.rest?.auth === "header" || body.rest?.auth === "bearer"));
  return (body.clientId || secretOnly) && (body.clientSecret || body.privateKey)
    ? {
        clientId: body.clientId ?? "",
        clientSecret: body.clientSecret ?? "",
        ...(body.privateKey ? { privateKey: body.privateKey } : {}),
      }
    : undefined;
}

/** Whether the source needs no sign-in here. */
function needsNoSignIn(body: SaveBody): boolean {
  // A public file needs no sign-in.
  // A public file, an open API and a local connector (whose credentials stay with it) need no sign-in here.
  return (
    (body.kind === "file" && body.file?.transport === "https" && body.file.auth === "none") ||
    (body.kind === "rest" && body.rest?.auth === "none") ||
    body.kind === "connector"
  );
}

/**
 * The credentials the connection is saved with: none needed for an open source, else those given, else the stored
 * ones while the system and server stay the same. A connector must be one of the organisation's, not revoked.
 */
async function credentialsFor(
  sql: HrRouteContext["sql"],
  tenantId: string,
  body: SaveBody,
  { baseUrl, existing }: { baseUrl: string | null; existing: Existing },
): Promise<HrCredentials> {
  const same =
    existing &&
    target(existing.row.kind, existing.row.baseUrl, existing.row.fileSettings, existing.row.restSettings) ===
      target(body.kind, baseUrl, body.file, body.rest);
  const given = givenCredentials(body);
  const open = needsNoSignIn(body);
  if (body.kind === "connector") {
    const [c] = await withTenant(
      sql,
      { tenantId },
      (tx) => tx`select 1 from knowledge_connectors where id = ${body.connectorId!} and revoked_at is null`,
    );
    if (!c) throw notFound("connector");
  }
  const creds: HrCredentials | undefined = open
    ? { clientId: "", clientSecret: "" }
    : (given ?? (same ? existing.creds : undefined));
  if (!creds) throw new HttpError(400, "validation_failed", "clientId and clientSecret: needed to connect");
  return creds;
}

/** The connection as it would be saved, for the check with the HR system before anything is stored. */
const draftOf = (tenantId: string, body: SaveBody, baseUrl: string | null, existing: Existing) =>
  ({
    id: existing?.row.id ?? "",
    tenantId,
    kind: body.kind,
    baseUrl,
    database: body.database ?? null,
    fieldMappings: body.fieldMappings,
    matchBy: body.matchBy,
    fileSettings: body.kind === "file" ? body.file! : null,
    restSettings: body.kind === "rest" ? body.rest! : null,
    connectorId: body.kind === "connector" ? body.connectorId! : null,
  }) as ConnectionRow;

/** What the save stores, worked out before its transaction. */
interface SaveArgs {
  user: { tid: string; sub: string };
  body: SaveBody;
  existing: Existing;
  creds: HrCredentials;
  baseUrl: string | null;
  syncTimeZone: string;
  authorizedAt: Date | null;
}

/**
 * Stores the connection in the save's transaction: refused when it changed since the settings were read, the
 * credentials sealed, the change audited. The stored row.
 */
async function storeConnection(tx: Tx, keyring: HrRouteContext["keyring"], a: SaveArgs): Promise<Row | undefined> {
  const { user, body, existing, creds, baseUrl, syncTimeZone, authorizedAt } = a;
  await tx`select id from tenants where id = ${user.tid} for update`;
  await assertHrAdmin(tx, user.sub);
  const [current] = await tx<Row[]>`select * from hr_connections for update`;
  if (current?.id !== existing?.row.id || current?.revision !== existing?.row.revision)
    throw new HttpError(409, "hr_preview_stale", "The connection changed. Reload the settings.");
  const sealed = JSON.stringify(await keyring.sealJson(tx, user.tid, F_HR_CREDENTIALS, creds));
  const [row] = await tx<Row[]>`
        insert into hr_connections (tenant_id, kind, credentials, credentials_hint, owned_fields, identity_owned_fields, match_by, create_people, deactivate, teams_from, sync_hour, sync_time_zone, field_mappings, enabled, base_url, database, oauth_authorized_at, file_settings, rest_settings, connector_id, created_by)
        values (${user.tid}, ${body.kind}, ${sealed}, ${keyHint(creds.clientId)}, ${body.ownedFields}, ${body.identityOwnedFields}, ${body.matchBy}, ${body.createPeople}, ${body.deactivate},
          ${body.teamsFrom}, ${body.syncHour}, ${syncTimeZone}, ${tx.json(body.fieldMappings)}, ${body.enabled}, ${baseUrl}, ${body.database ?? null}, ${authorizedAt}, ${body.kind === "file" ? tx.json(body.file!) : null}, ${body.kind === "rest" ? tx.json(body.rest!) : null}, ${body.kind === "connector" ? body.connectorId! : null}, ${user.sub})
        on conflict (tenant_id) do update set kind = excluded.kind, credentials = excluded.credentials, credentials_hint = excluded.credentials_hint,
          owned_fields = excluded.owned_fields, identity_owned_fields = excluded.identity_owned_fields, match_by = excluded.match_by, create_people = excluded.create_people, deactivate = excluded.deactivate,
          teams_from = excluded.teams_from, sync_hour = excluded.sync_hour, enabled = excluded.enabled, base_url = excluded.base_url,
          sync_time_zone = excluded.sync_time_zone, field_mappings = excluded.field_mappings,
          database = excluded.database, oauth_authorized_at = excluded.oauth_authorized_at, file_settings = excluded.file_settings, rest_settings = excluded.rest_settings, connector_id = excluded.connector_id,
          confirmed_at = null, revision = hr_connections.revision + 1,
          updated_at = now()
        returning *
      `;
  await audit(tx, {
    tenantId: user.tid,
    actorId: user.sub,
    action: "hr.connected",
    details: {
      kind: body.kind,
      ownedFields: body.ownedFields,
      identityOwnedFields: body.identityOwnedFields,
      teamsFrom: body.teamsFrom,
      mappedFields: Object.keys(body.fieldMappings),
      timeZone: syncTimeZone,
    },
  });
  return row;
}

/**
 * Registers the route that saves the HR connection. Its checks (addresses, credentials, who may hand the email
 * address to HR, the stale-preview guard) run in this order, in the steps above.
 */
function registerSave(app: FastifyInstance, ctx: HrRouteContext) {
  const { deps, sql, keyring, config, admins, view, withConnector } = ctx;
  /** Saves the connection after checking the credentials with the HR system. Changed settings need a new preview. */
  app.put("/v1/admin/hr", admins, async (req) => {
    const body = parseBody(SaveHrConnectionRequest, req.body);
    const user = req.user;
    const baseUrl = await checkedBaseUrl(body, config);
    const syncTimeZone = await hrSyncZone(sql, user.tid, body.syncTimeZone);
    const existing: Existing = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [row] = await tx<Row[]>`select * from hr_connections`;
      return row
        ? {
            row,
            creds: await keyring.openJson<HrCredentials>(tx, user.tid, F_HR_CREDENTIALS, JSON.parse(row.credentials)),
          }
        : null;
    });
    // HR owning the email address moves every person's sign-in address, administrators' too, and the reset link
    // follows the address: only a global administrator hands that to an HR source.
    if (
      body.identityOwnedFields.includes("email") &&
      !existing?.row.identityOwnedFields?.includes("email") &&
      !can(user, "grantRoles")
    )
      throw rolesNotYours();
    await checkSourceAddresses(body, config);
    const creds = await credentialsFor(sql, user.tid, body, { baseUrl, existing });
    const authorizedAt = body.kind === "orangehrm" && creds === existing?.creds ? existing.row.oauthAuthorizedAt : null;
    const draft = draftOf(user.tid, body, baseUrl, existing);
    // OrangeHRM can only be checked after an administrator allowed access there.
    if (body.kind !== "orangehrm" || creds.refreshToken) {
      try {
        await sourceFor(deps, draft, creds).check();
      } catch (err) {
        throw providerFailure(err);
      }
    }
    const connection = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const row = await storeConnection(tx, keyring, {
        user,
        body,
        existing,
        creds,
        baseUrl,
        syncTimeZone,
        authorizedAt,
      });
      return view((await withConnector(tx, row!))!);
    });
    return { connection };
  });
}

/**
 * The organisation's HR system as a source of people (Admin → Integrations → HR system, ADR 0039):
 * connect and check, preview, confirm and run, the run log, and the address its webhooks call.
 */
export async function hrRoutes(app: FastifyInstance, deps: HrDeps) {
  const ctx = hrContext(app, deps);

  registerConnectionReads(app, ctx);
  registerSave(app, ctx);
  registerConnectorAndRemoval(app, ctx);
  registerRuns(app, ctx);
  registerHookSetup(app, ctx);
  registerOAuthStart(app, ctx);
  registerHookRemoval(app, ctx);
}

/** Separate Fastify scope preserves raw bytes without affecting normal HR JSON routes. */
export async function hrWebhookRoutes(app: FastifyInstance, deps: HrDeps) {
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "buffer", bodyLimit: 64 * 1024 }, (_req, body, done) =>
    done(null, body),
  );
  app.post("/v1/hr/hooks/:connectionId", async (req, reply) => {
    const { connectionId } = HookParams.parse(req.params);
    if (!Buffer.isBuffer(req.body)) throw new HttpError(400, "invalid_webhook", "Raw body required.");
    // Nothing from an HR system reaches an organisation whose contract ended.
    const [owner] = await deps.sql<
      { tenantId: string }[]
    >`select tenant_id from hr_connections where id = ${connectionId}`;
    if (owner && (await contractEnded(deps.sql, owner.tenantId)))
      throw new HttpError(403, "contract_ended", contractEndedMessage);
    const header = (name: string) =>
      typeof req.headers[name] === "string" ? (req.headers[name] as string) : undefined;
    await receiveHrWebhook(deps, connectionId, req.body, header);
    return reply.code(202).send({ ok: true });
  });

  /** OrangeHRM sends the administrator back here with a code; the first refresh token is kept, sealed. */
  const OAuthQuery = z.object({
    code: z.string().min(1).max(2000).optional(),
    state: z.string().min(1).max(200),
    error: z.string().max(200).optional(),
  });
  app.get("/v1/hr/oauth/callback", async (req, reply) => {
    const back = (result: string) => reply.redirect(`${deps.config.webUrl}/admin/integrations?hr=${result}#hr`);
    const q = OAuthQuery.safeParse(req.query);
    if (!q.success) return back("authorization_failed");
    const saved = await deps.redis.getdel(`hr-oauth:${q.data.state}`);
    if (!saved || q.data.error || !q.data.code) return back("authorization_failed");
    const s = JSON.parse(saved) as {
      tenantId: string;
      userId: string;
      connectionId: string;
      revision: number;
      verifier: string;
    };
    try {
      const row = await withTenant(deps.sql, { tenantId: s.tenantId }, async (tx) => {
        await assertHrAdmin(tx, s.userId);
        return (
          await tx<
            Row[]
          >`select * from hr_connections where id = ${s.connectionId} and revision = ${s.revision} and kind = 'orangehrm'`
        )[0];
      });
      if (!row?.baseUrl) return back("authorization_failed");
      const creds = await withTenant(deps.sql, { tenantId: s.tenantId }, (tx) =>
        deps.keyring.openJson<HrCredentials>(tx, s.tenantId, F_HR_CREDENTIALS, JSON.parse(row.credentials)),
      );
      const refreshToken = await orangeExchangeCode(
        row.baseUrl,
        creds,
        q.data.code,
        `${deps.config.cell.apiUrl}/v1/hr/oauth/callback`,
        s.verifier,
      );
      const full = { ...creds, refreshToken };
      await withTenant(deps.sql, { tenantId: s.tenantId }, async (tx) => {
        const sealed = JSON.stringify(await deps.keyring.sealJson(tx, s.tenantId, F_HR_CREDENTIALS, full));
        await tx`update hr_connections set credentials = ${sealed}, oauth_authorized_at = now(), updated_at = now() where id = ${row.id} and revision = ${s.revision}`;
        await audit(tx, {
          tenantId: s.tenantId,
          actorId: s.userId,
          action: "hr.authorized",
          details: { kind: "orangehrm" },
        });
      });
      // Checking uses the refresh token, which OrangeHRM replaces; the source saves its successor itself.
      try {
        await sourceFor(deps, row, full).check();
      } catch {
        await withTenant(
          deps.sql,
          { tenantId: s.tenantId },
          (tx) => tx`update hr_connections set oauth_authorized_at = null where id = ${row.id}`,
        );
        return back("authorization_failed");
      }
      return back("authorized");
    } catch {
      return back("authorization_failed");
    }
  });
}
