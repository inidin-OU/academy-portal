/** Revocation (RFC 7009): an agent or a paired device signs out with one of its tokens. */
import type { FastifyInstance } from "fastify";
import { revokeDevice } from "../pairing.js";
import { hashToken } from "../tokens.js";
import { rowOwner, type OwnerColumns } from "./common.js";
import type { OAuthContext } from "./context.js";

/** The revocation route. */
export function registerRevoke(app: FastifyInstance, { sql, disconnect }: OAuthContext) {
  /** RFC 7009: the agent signs out. Unknown tokens are fine (200), as the spec asks. */
  app.post("/v1/oauth/revoke", async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, string | undefined>;
    if (b.token) {
      const hash = hashToken(b.token);
      const [r] = await sql<(OwnerColumns & { clientId: string; deviceId: string | null })[]>`
        select tenant_id, user_id, account_id, client_id, device_id from oauth_refresh_tokens where token_hash = ${hash}
        union all
        select tenant_id, user_id, null, client_id, device_id from access_tokens where token_hash = ${hash} and client_id is not null
        union all
        select null, null, account_id, client_id, device_id from account_access_tokens where token_hash = ${hash} and client_id is not null
      `;
      // A paired device signs out alone; an agent's connection ends as a whole.
      if (r?.deviceId) await revokeDevice(sql, rowOwner(r), r.deviceId);
      else if (r) await disconnect(rowOwner(r), r.clientId);
    }
    return reply.status(200).send({});
  });
}
