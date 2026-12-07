/**
 * The connector API's setup routes: which connectors the portal's host runs, and a connector's configuration with
 * its sources, settings, secrets and change-notification addresses.
 */
import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { MAX_BATCH, PROTOCOL_VERSION, connectorPaths, type ConnectorConfig } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError } from "../../../errors.js";
import { manifestOf, openSecrets, sameSecret } from "../../../knowledge/connectors.js";
import { fileTypes } from "../../../knowledge/receive.js";
import { F_NOTIFY, MAX_MARKDOWN_BYTES, type ConnectorApiContext } from "./context.js";

/** Registers the host's connector list (its secret alone) and the configuration a signed-in connector reads. */
export function registerConfig(app: FastifyInstance, ctx: ConnectorApiContext) {
  const { sql, keyring, config, intake, hooksBase, connectorOf, guarded } = ctx;

  /** The portal's connector host asks which connectors to run (its secret alone; owner connection). */
  app.get(connectorPaths.hosted, async (req): Promise<{ connectors: { id: string; type: string }[] }> => {
    const secret = config.knowledge.hostSecret;
    const given = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    if (!secret || !sameSecret(given, secret))
      throw new HttpError(401, "unauthorized", "the connector host's secret is required");
    const connectors = await sql<{ id: string; type: string }[]>`
      select c.id, c.connector_type as type from knowledge_connectors c join tenants t on t.id = c.tenant_id
      where c.mode = 'hosted' and c.revoked_at is null and t.knowledge_sources order by c.created_at
    `;
    return { connectors };
  });

  app.get(connectorPaths.config, guarded, async (req): Promise<ConnectorConfig> => {
    const c = connectorOf(req);
    return withTenant(sql, { tenantId: c.tenantId }, async (tx) => {
      const [row] = await tx<
        { settings: Record<string, unknown>; secrets: unknown; manifest: unknown }[]
      >`select settings, secrets, manifest from knowledge_connectors where id = ${c.id}`;
      const sources = await tx<
        {
          id: string;
          name: string;
          settings: Record<string, unknown>;
          contentPolicy: "markdown_only" | "files_allowed";
          syncEvery: number;
          paused: boolean;
          syncRequestedAt: Date | null;
          lastSyncAt: Date | null;
          notifySecret: string | null;
          subscriptionId: string | null;
          subscriptionExpiresAt: Date | null;
        }[]
      >`
        select id, name, settings, content_policy, extract(epoch from sync_every)::int as sync_every, paused, sync_requested_at, last_sync_at,
          notify_secret, subscription_id, subscription_expires_at
        from knowledge_sources where connector_id = ${c.id} order by created_at
      `;
      // Change notifications need a portal the source can reach over HTTPS, and a connector that registers them.
      const hooks =
        hooksBase && manifestOf({ manifest: row!.manifest, connectorType: c.type })?.capabilities.notifications
          ? hooksBase
          : null;
      const notifyOf = async (s: (typeof sources)[number]) => {
        if (!hooks) return null;
        let clientState: string;
        if (s.notifySecret) clientState = await keyring.decrypt(tx, c.tenantId, F_NOTIFY, s.notifySecret);
        else {
          clientState = randomBytes(24).toString("base64url");
          await tx`update knowledge_sources set notify_secret = ${await keyring.encrypt(tx, c.tenantId, F_NOTIFY, clientState)} where id = ${s.id}`;
        }
        return {
          url: `${hooks}/v1/connector-hooks/${s.id}`,
          clientState,
          subscription:
            s.subscriptionId && s.subscriptionExpiresAt
              ? { id: s.subscriptionId, expiresAt: s.subscriptionExpiresAt.toISOString() }
              : null,
        };
      };
      const notifies = await Promise.all(sources.map(notifyOf));
      return {
        protocol: PROTOCOL_VERSION,
        connector: { id: c.id, name: c.name, mode: c.mode, type: c.type },
        settings: { ...row!.settings, ...(await openSecrets(tx, keyring, c.tenantId, row!.secrets)) },
        sources: sources.map((s, i) => ({
          id: s.id,
          name: s.name,
          settings: s.settings,
          contentPolicy: s.contentPolicy,
          syncEvery: s.syncEvery,
          paused: s.paused,
          syncRequested: s.syncRequestedAt !== null,
          lastSyncAt: s.lastSyncAt?.toISOString() ?? null,
          notify: notifies[i] ?? null,
        })),
        limits: {
          maxFileBytes: config.knowledge.maxFileBytes,
          maxMarkdownBytes: MAX_MARKDOWN_BYTES,
          batchSize: MAX_BATCH,
          fileTypes: fileTypes(intake.readsFiles),
        },
      };
    });
  });
}
