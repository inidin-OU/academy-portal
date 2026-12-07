import type { FastifyInstance } from "fastify";
import type { PasskeyMoveNotice } from "@academy/contracts";
import { accountIdOf, loadAccount } from "../../auth/accounts.js";
import type { Passkeys } from "../../auth/passkeys.js";
import type { Sql } from "../../db/client.js";
import { notFound } from "../../errors.js";

/**
 * Passkeys across a move to another domain (ADR 0501, PASSKEY_LEGACY_RP_ID).
 *
 * - The old relying party's /.well-known/webauthn (WebAuthn related origins): the web app serves it on
 *   the old host, which otherwise sends everything on to the new one. It lists the web app's origins
 *   from the configuration, never anything from a request; without a move it doesn't exist.
 * - The notice after sign-in for a person whose passkeys are all for the old relying party and who
 *   has no authenticator app: in a browser without related origins those passkeys stop working, so
 *   they add a new passkey or the app (with its recovery codes). Administrators with a duty to use
 *   two-step sign-in are among them.
 */
export async function passkeyMoveRoutes(app: FastifyInstance, { sql, passkeys }: { sql: Sql; passkeys: Passkeys }) {
  app.get("/v1/auth/passkey/related-origins", async (_req, reply) => {
    const related = passkeys.relatedOrigins();
    if (!related) throw notFound("related origins");
    return reply.header("cache-control", "public, max-age=3600").send(related);
  });

  app.get(
    "/v1/me/passkeys/move",
    { preHandler: [app.authenticateAccount] },
    async (req): Promise<PasskeyMoveNotice> => {
      const id = await accountIdOf(sql, req.user);
      const account = id ? await loadAccount(sql, id) : null;
      return { notice: !!account && !account.totpEnabledAt && (await passkeys.onlyLegacy(account.id)) };
    },
  );
}
