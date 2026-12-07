/** "My connected agents": the signed-in person lists the agents connected with OAuth and disconnects one. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ConnectedAgent, OAuthScope } from "@academy/contracts";
import { audit } from "../../../compliance/audit.js";
import { withTenant } from "../../../db/client.js";
import { HttpError } from "../../../errors.js";
import { ownerOf } from "../pairing.js";
import type { OAuthContext } from "./context.js";

type AgentRow = { clientId: string; name: string; connectedAt: Date; lastUsedAt: Date | null; scopes: OAuthScope[] };

/** GET /v1/me/agents, then DELETE /v1/me/agents/:clientId, both signed in. */
export function registerAgents(app: FastifyInstance, { sql, mcpUrl, disconnect }: OAuthContext) {
  const authed = { preHandler: [app.authenticateAccount] };

  app.get("/v1/me/agents", authed, async (req): Promise<{ agents: ConnectedAgent[]; mcpUrl: string }> => {
    const owner = ownerOf(req.user);
    if (!owner) throw new HttpError(403, "no_organisation", "switch to an organisation first");
    const rows =
      owner.kind === "account"
        ? await sql<AgentRow[]>`
            select c.id as client_id, c.name, min(r.created_at) as connected_at,
                   (select max(t.last_used_at) from account_access_tokens t where t.account_id = ${owner.accountId} and t.client_id = c.id) as last_used_at,
                   (select r2.scopes from oauth_refresh_tokens r2 where r2.account_id = ${owner.accountId} and r2.client_id = c.id and r2.revoked_at is null
                    order by r2.created_at desc limit 1) as scopes
            from oauth_refresh_tokens r join oauth_clients c on c.id = r.client_id
            where r.account_id = ${owner.accountId} and r.revoked_at is null and r.expires_at > now()
            group by c.id, c.name
            order by connected_at desc
          `
        : await withTenant(
            sql,
            { tenantId: owner.tenantId },
            (tx) => tx<AgentRow[]>`
            select c.id as client_id, c.name, min(r.created_at) as connected_at,
                   (select max(t.last_used_at) from access_tokens t where t.user_id = ${owner.userId} and t.client_id = c.id) as last_used_at,
                   (select r2.scopes from oauth_refresh_tokens r2 where r2.user_id = ${owner.userId} and r2.client_id = c.id and r2.revoked_at is null
                    order by r2.created_at desc limit 1) as scopes
            from oauth_refresh_tokens r join oauth_clients c on c.id = r.client_id
            where r.user_id = ${owner.userId} and r.revoked_at is null and r.expires_at > now()
            group by c.id, c.name
            order by connected_at desc
          `,
          );
    return {
      agents: rows.map((r) => ({
        clientId: r.clientId,
        name: r.name,
        connectedAt: r.connectedAt.toISOString(),
        lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
        scopes: r.scopes,
      })),
      mcpUrl,
    };
  });

  app.delete("/v1/me/agents/:clientId", authed, async (req) => {
    const { clientId } = z.object({ clientId: z.uuid() }).parse(req.params);
    const owner = ownerOf(req.user);
    if (!owner) throw new HttpError(403, "no_organisation", "switch to an organisation first");
    await disconnect(owner, clientId);
    if (owner.kind === "user") {
      await withTenant(sql, { tenantId: owner.tenantId }, (tx) =>
        audit(tx, {
          tenantId: owner.tenantId,
          actorId: owner.userId,
          action: "oauth.disconnected",
          target: `oauth_client:${clientId}`,
        }),
      );
    }
    return { ok: true };
  });
}
