import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { Sql } from "../../db/client.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import { scimContext } from "./context.js";
import { registerDiscovery } from "./discovery.js";
import { registerGroupChanges, registerGroupReads, registerGroupWrites } from "./groups.js";
import { registerScimTokens } from "./tokens.js";
import { registerUserCreate, registerUserReads, registerUserUpdates } from "./users.js";

/**
 * SCIM 2.0 (RFC 7643/7644) for an organisation's directory: Users become memberships (with a
 * verified account, like company sign-in people), deactivating or deleting one suspends it, and
 * Groups become teams whose members follow the directory. The bearer token decides the
 * organisation; only addresses in its proven domains are accepted.
 *
 * The routes live in parts (users, groups, discovery, tokens) that share one context; they are
 * registered here in their fixed order.
 */
export async function scimRoutes(
  app: FastifyInstance,
  deps: { sql: Sql; redis: Redis; identities: IdentityDirectory; cellId: string; apiUrl: string },
) {
  app.addContentTypeParser("application/scim+json", { parseAs: "string" }, (_req, body, done) => {
    try {
      done(null, body ? JSON.parse(body as string) : {});
    } catch (err) {
      done(err as Error, undefined);
    }
  });
  const ctx = scimContext(deps);

  // ── Users ──────────────────────────────────────────────────────────────
  registerUserReads(app, ctx);
  registerUserCreate(app, ctx);
  registerUserUpdates(app, ctx);

  // ── Groups ─────────────────────────────────────────────────────────────
  registerGroupReads(app, ctx);
  registerGroupWrites(app, ctx);
  registerGroupChanges(app, ctx);

  // ── Discovery ──────────────────────────────────────────────────────────
  registerDiscovery(app, ctx);

  // ── Tokens (Admin → Sign-in) ───────────────────────────────────────────
  registerScimTokens(app, ctx);
}
