/**
 * The SCIM token routes of Admin → Sign-in: list, create (shown once) and revoke. They are ordinary admin routes
 * (session plus manageOrg), not SCIM ones, hence their own part.
 */
import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { ScimTokenView } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { notFound } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { ScimContext } from "./context.js";
import { hash, IdParams } from "./shared.js";

const toView = (r: { id: string; prefix: string; createdAt: Date; lastUsedAt: Date | null }): ScimTokenView => ({
  id: r.id,
  prefix: r.prefix,
  createdAt: r.createdAt.toISOString(),
  lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
});

/** GET /v1/admin/scim, POST /v1/admin/scim/tokens and DELETE /v1/admin/scim/tokens/:id. */
export function registerScimTokens(app: FastifyInstance, { sql, cellId, base }: ScimContext) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };

  app.get("/v1/admin/scim", admins, async (req): Promise<{ baseUrl: string; tokens: ScimTokenView[] }> => {
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) =>
        tx<{ id: string; prefix: string; createdAt: Date; lastUsedAt: Date | null }[]>`
        select id, prefix, created_at, last_used_at from scim_tokens where revoked_at is null order by created_at
      `,
    );
    return { baseUrl: base, tokens: rows.map(toView) };
  });

  /** A new token, shown once; only its hash is kept. */
  app.post("/v1/admin/scim/tokens", admins, async (req, reply) => {
    const user = req.user;
    const secret = `scim_${cellId}_${randomBytes(32).toString("base64url")}`;
    const row = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [r] = await tx<{ id: string; prefix: string; createdAt: Date; lastUsedAt: Date | null }[]>`
        insert into scim_tokens (tenant_id, token_hash, prefix, created_by) values (${user.tid}, ${hash(secret)}, ${secret.slice(0, cellId.length + 10)}, ${user.sub})
        returning id, prefix, created_at, last_used_at
      `;
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "scim.token_created", target: `scim:${r!.id}` });
      return r!;
    });
    return reply.status(201).send({ token: toView(row), secret });
  });

  app.delete("/v1/admin/scim/tokens/:id", admins, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [r] =
        await tx`update scim_tokens set revoked_at = now() where id = ${id} and revoked_at is null returning id`;
      if (!r) throw notFound("token");
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "scim.token_revoked", target: `scim:${id}` });
    });
    return reply.status(204).send();
  });
}
