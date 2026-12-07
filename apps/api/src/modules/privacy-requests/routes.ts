import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { MyDataRequest } from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import { HttpError, parseBody } from "../../errors.js";
import { limit } from "../../auth/ratelimit.js";

export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
/** Global Privacy Control: the browser's do-not-sell-or-share signal (https://globalprivacycontrol.org). */
const gpc = (req: FastifyRequest) => req.headers["sec-gpc"] === "1";

/**
 * Data requests, a right of every account holder: signed in only (ADR 0282). Without a session a
 * person writes through the website's contact form or by email, and the team checks the request
 * against the registered address.
 */
export async function privacyRequestRoutes(
  app: FastifyInstance,
  { sql, redis, identities }: { sql: Sql; redis: Redis; identities: IdentityDirectory },
) {
  // Signed in (My account → My data): the session shows who asks, so the request counts at once and
  // the team and the person get their mails without a confirmation link.
  app.post("/v1/me/data-request", { preHandler: [app.authenticateAccount], bodyLimit: 24_000 }, async (req, reply) => {
    const user = req.user;
    // An agent with an access token does not file a person's rights for them; the person's own app does (ADR 0379).
    if (user.via && !user.app) throw new HttpError(403, "forbidden", "a data request needs the person's own session");
    const account = user.acc ?? user.sub;
    await limit(redis, `data-request-account:${account}`, 3, 24 * 3600);
    const body = parseBody(MyDataRequest, req.body);
    // Deleting the account is decided in the portal, like the account's own security.
    if (user.app && body.kind === "deletion")
      throw new HttpError(403, "deletion_in_portal", "ask for deletion in the portal, signed in: My account → My data");
    const email = user.email.toLowerCase();
    const accounts = (await identities.find(email)).length;
    const [row] = await sql<{ id: string }[]>`
      insert into data_requests(name,email,kind,details,gpc,account_id,verification_sent_at,confirmed_at,accounts)
      values(${user.name},${email},${body.kind},${body.details},${gpc(req)},${account},now(),now(),${accounts}) returning id`;
    return reply.status(201).send({ ok: true, id: row!.id });
  });
}
