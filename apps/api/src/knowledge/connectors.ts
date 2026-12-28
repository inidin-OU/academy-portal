/** Knowledge connectors and sources: tokens, the catalog, sealed settings, and the rows as the API shows them. */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyRequest } from "fastify";
import {
  ConnectorManifest,
  checkSettings,
  secretKeys,
  type ConnectorCatalogEntry,
  type KnowledgeConnectorView,
  type KnowledgeSourceView,
  type RunReport,
  type SettingField,
  type SettingValue,
} from "@academy/contracts";
import type { Keyring } from "../crypto/keyring.js";
import type { Sql, Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import { CATALOG } from "./catalog.js";
import { warnIgnored } from "../logging/ignored.js";

const F_SECRETS = "knowledge_connectors.secrets";

// ── Tokens ────────────────────────────────────────────────────────────────

/** `ck_<cell>_<secret>`: like personal access tokens, the cell routes it; only a sha256 is kept. */
export const newConnectorToken = (cellId: string) => `ck_${cellId}_${randomBytes(32).toString("base64url")}`;
/** The sha256 of a connector token, the only form it is kept in. */
export const hashConnectorToken = (token: string) => createHash("sha256").update(token).digest("hex");
/** The start of a connector token, shown so people can tell their tokens apart. */
export const tokenPrefix = (token: string) => token.slice(0, token.lastIndexOf("_") + 7);

/** The connector a call to the connector API comes from. */
export interface ConnectorIdentity {
  id: string;
  tenantId: string;
  mode: "customer" | "hosted";
  type: string;
  name: string;
  /** Knowledge sources are on: it may sync documents. Off, it may only answer an HR connection (ADR 0063). */
  knowledge: boolean;
}

/** Compares two secrets in constant time. */
export const sameSecret = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * Who calls the connector API: a connector's own token, or the portal's connector host (its
 * secret plus the id of a hosted connector). Revoked connectors and organisations without the
 * feature are turned away. Runs as the owner (no tenant is known yet).
 */
export async function identifyConnector(
  sql: Sql,
  req: FastifyRequest,
  hostSecret: string | null,
): Promise<ConnectorIdentity> {
  const auth = req.headers.authorization ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) throw new HttpError(401, "unauthorized", "a connector token is required");
  const hostId = req.headers["x-connector-id"];
  type Row = Omit<ConnectorIdentity, "knowledge"> & { revokedAt: Date | null; enabled: boolean; people: boolean };
  let row: Row | undefined;
  if (typeof hostId === "string" && hostSecret && sameSecret(token, hostSecret)) {
    if (!/^[0-9a-f-]{36}$/.test(hostId)) throw new HttpError(401, "unauthorized", "unknown connector");
    [row] = await sql<Row[]>`
      select c.id, c.tenant_id, c.mode, c.connector_type as type, c.name, c.revoked_at, t.knowledge_sources as enabled,
        c.for_people as people
      from knowledge_connectors c join tenants t on t.id = c.tenant_id where c.id = ${hostId} and c.mode = 'hosted'
    `;
  } else {
    [row] = await sql<Row[]>`
      select c.id, c.tenant_id, c.mode, c.connector_type as type, c.name, c.revoked_at, t.knowledge_sources as enabled,
        c.for_people as people
      from knowledge_connectors c join tenants t on t.id = c.tenant_id where c.token_hash = ${hashConnectorToken(token)}
    `;
  }
  if (!row) throw new HttpError(401, "unauthorized", "unknown connector token");
  if (row.revokedAt) throw new HttpError(401, "connector_revoked", "this connector was shut out; make a new token");
  // A connector made for the HR connection may sign in for that alone (ADR 0063).
  if (!row.enabled && !row.people)
    throw new HttpError(403, "knowledge_disabled", "knowledge sources are switched off for this organisation");
  return { id: row.id, tenantId: row.tenantId, mode: row.mode, type: row.type, name: row.name, knowledge: row.enabled };
}

// ── Manifests and settings ────────────────────────────────────────────────

/** The bundled catalog's entry for a connector type. */
export const catalogEntry = (type: string): ConnectorCatalogEntry | undefined =>
  CATALOG.find((e) => e.manifest.id === type);

/** The manifest the portal goes by: what the connector reported, else the bundled one. */
export function manifestOf(row: { manifest: unknown; connectorType: string }): ConnectorManifest | null {
  if (row.manifest) {
    const parsed = ConnectorManifest.safeParse(row.manifest);
    if (parsed.success) return parsed.data;
  }
  return catalogEntry(row.connectorType)?.manifest ?? null;
}

/** The connector settings the portal sets: portal-scope ones, and for a hosted connector all of them. */
export const portalFields = (manifest: ConnectorManifest, mode: "customer" | "hosted"): SettingField[] =>
  mode === "hosted" ? manifest.settings : manifest.settings.filter((f) => f.scope === "portal");

const problemText = (problems: { key: string; problem: string }[]) =>
  problems.map((p) => `${p.key}: ${p.problem}`).join(", ");

/**
 * Checks connector settings typed in the portal and splits off the secrets. An empty secret keeps
 * the one already set.
 */
export function splitConnectorSettings(
  manifest: ConnectorManifest,
  mode: "customer" | "hosted",
  input: Record<string, unknown>,
  current: { settings: Record<string, SettingValue>; secrets: Record<string, string> },
): { settings: Record<string, SettingValue>; secrets: Record<string, string> } {
  const fields = portalFields(manifest, mode);
  const secrets = new Set(secretKeys(fields));
  // Settings the portal doesn't set (local ones of a connector at the organisation) are refused.
  const foreign = Object.keys(input).filter((k) => !fields.some((f) => f.key === k));
  if (foreign.length)
    throw new HttpError(
      400,
      "settings_invalid",
      `settings don't fit the connector: ${foreign.map((k) => `${k}: unknown`).join(", ")}`,
    );
  const merged: Record<string, unknown> = { ...current.settings, ...current.secrets };
  for (const [k, v] of Object.entries(input)) {
    if (secrets.has(k) && (v === "" || v === null || v === undefined)) continue;
    merged[k] = v;
  }
  // Stored values of fields the manifest no longer has are dropped.
  for (const k of Object.keys(merged)) if (!fields.some((f) => f.key === k)) delete merged[k];
  const { values, problems } = checkSettings(fields, merged, mode === "hosted" ? "all" : "portal");
  if (problems.length)
    throw new HttpError(400, "settings_invalid", `settings don't fit the connector: ${problemText(problems)}`);
  const settings: Record<string, SettingValue> = {};
  const sealed: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) {
    if (secrets.has(k)) sealed[k] = String(v);
    else settings[k] = v;
  }
  return { settings, secrets: sealed };
}

/** Checks a source's settings against the connector's manifest; refuses what does not fit. */
export function checkSourceSettings(
  manifest: ConnectorManifest,
  input: Record<string, unknown>,
): Record<string, SettingValue> {
  const { values, problems } = checkSettings(manifest.sourceSettings, input, "all");
  if (problems.length)
    throw new HttpError(400, "settings_invalid", `source settings don't fit the connector: ${problemText(problems)}`);
  return values;
}

/** Opens a connector's sealed secrets; none when nothing is sealed. */
export async function openSecrets(
  tx: Tx,
  keyring: Keyring,
  tenantId: string,
  sealed: unknown,
): Promise<Record<string, string>> {
  if (!sealed) return {};
  return keyring.openJson<Record<string, string>>(tx, tenantId, F_SECRETS, sealed);
}

/** Seals a connector's secrets under the organisation's key; null when there are none. */
export async function sealSecrets(tx: Tx, keyring: Keyring, tenantId: string, secrets: Record<string, string>) {
  return Object.keys(secrets).length ? keyring.sealJson(tx, tenantId, F_SECRETS, secrets) : null;
}

// ── Views ─────────────────────────────────────────────────────────────────

/** A connector's row as connectorColumns reads it. */
export interface ConnectorRow {
  id: string;
  name: string;
  mode: "customer" | "hosted";
  connectorType: string;
  manifest: unknown;
  version: string | null;
  settings: Record<string, SettingValue>;
  secrets: unknown;
  localStatus: Record<string, boolean>;
  tokenPrefix: string;
  hostname: string | null;
  lastSeenAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  sources: number;
}

/** The columns of a connector row, with its number of sources. */
export const connectorColumns = (tx: Tx) => tx`
  c.id, c.name, c.mode, c.connector_type, c.manifest, c.version, c.settings, c.secrets, c.local_status, c.token_prefix,
  c.hostname, c.last_seen_at, c.revoked_at, c.created_at,
  (select count(*) from knowledge_sources s where s.connector_id = c.id)::int as sources
`;

/** A connector as the API shows it, with its settings and which secrets are set. */
export async function connectorView(
  tx: Tx,
  keyring: Keyring,
  tenantId: string,
  row: ConnectorRow,
  online: boolean,
): Promise<KnowledgeConnectorView> {
  const manifest = manifestOf(row);
  const secrets: Record<string, string> = await openSecrets(tx, keyring, tenantId, row.secrets).catch(
    warnIgnored("knowledge.connector-secrets", "a connector's secrets can't be opened: it shows them as not set", {}),
  );
  const missing = manifest
    ? manifest.settings
        .filter((f) => f.required && f.default === undefined)
        .filter((f) =>
          row.mode === "customer" && f.scope === "local"
            ? !row.localStatus[f.key]
            : row.settings[f.key] === undefined && secrets[f.key] === undefined,
        )
        .map((f) => f.key)
    : [];
  return {
    id: row.id,
    name: row.name,
    mode: row.mode,
    type: row.connectorType,
    manifest,
    version: row.version,
    online,
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
    hostname: row.hostname,
    settings: row.settings,
    secretsSet: Object.keys(secrets),
    localStatus: row.localStatus,
    missing,
    tokenPrefix: row.tokenPrefix,
    revoked: row.revokedAt !== null,
    sources: row.sources,
    createdAt: row.createdAt.toISOString(),
  };
}

/** A knowledge source's row as sourceColumns reads it. */
export interface SourceRow {
  id: string;
  connectorId: string;
  name: string;
  settings: Record<string, SettingValue>;
  contentPolicy: "markdown_only" | "files_allowed";
  audienceAll: boolean;
  classIds: string[];
  kitTopicIds: string[];
  syncEveryHours: number;
  paused: boolean;
  nextSyncAt: Date;
  lastSyncAt: Date | null;
  lastRun: RunReport | null;
  counts: Record<string, number> | null;
  createdAt: Date;
}

/** The columns of a source row, with its classes and course factory topics. */
export const sourceColumns = (tx: Tx) => tx`
  s.id, s.connector_id, s.name, s.settings, s.content_policy, s.audience_all,
  coalesce((select array_agg(k.class_id) from knowledge_source_classes k where k.source_id = s.id), '{}') as class_ids,
  coalesce((select array_agg(st.topic_id order by st.added_at) from knowledge_source_kit_topics st where st.source_id = s.id), '{}') as kit_topic_ids,
  (extract(epoch from s.sync_every) / 3600)::int as sync_every_hours, s.paused, s.next_sync_at, s.last_sync_at, s.last_run, s.created_at,
  (select json_object_agg(d.status, d.n) from (select status, count(*)::int as n from knowledge_documents where source_id = s.id group by status) d) as counts
`;

/** A knowledge source as the API shows it. */
export const sourceView = (r: SourceRow): KnowledgeSourceView => ({
  id: r.id,
  connectorId: r.connectorId,
  name: r.name,
  settings: r.settings,
  contentPolicy: r.contentPolicy,
  audience: { all: r.audienceAll, classIds: r.classIds },
  kitTopicIds: r.kitTopicIds,
  syncEveryHours: r.syncEveryHours,
  paused: r.paused,
  nextSyncAt: r.nextSyncAt.toISOString(),
  lastSyncAt: r.lastSyncAt?.toISOString() ?? null,
  lastRun: r.lastRun,
  counts: r.counts ?? {},
  createdAt: r.createdAt.toISOString(),
});

/** A source given to course factory topics: which source, which topics, and who gave it. */
export interface KitTopicsGiven {
  sourceId: string;
  topicIds: readonly string[];
  actorId: string | null;
}

/**
 * Gives a knowledge source to topics of the organisation's course factory (ADR 0402), in its tenant
 * context: only its own topics. Replaces what it was given before.
 */
export async function setKitTopics(tx: Tx, sql: Sql, tenantId: string, given: KitTopicsGiven): Promise<void> {
  const { sourceId, topicIds, actorId } = given;
  const ids = [...new Set(topicIds)];
  if (ids.length) {
    // The course factory's tables aren't the tenant context's: checked on the service's connection.
    const [n] = await sql<
      { n: number }[]
    >`select count(*)::int as n from kit_topics where id = any(${ids}::uuid[]) and tenant_id = ${tenantId}`;
    if ((n?.n ?? 0) !== ids.length)
      throw new HttpError(400, "validation_failed", "a topic isn't one of the organisation's course factory");
  }
  await tx`delete from knowledge_source_kit_topics where source_id = ${sourceId} and not (topic_id = any(${ids}::uuid[]))`;
  for (const id of ids) {
    await tx`insert into knowledge_source_kit_topics (tenant_id, source_id, topic_id, added_by) values (${tenantId}, ${sourceId}, ${id}, ${actorId}) on conflict do nothing`;
  }
}
