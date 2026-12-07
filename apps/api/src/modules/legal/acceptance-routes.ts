import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import { contractDocumentKeys, type ContractAcceptancesView, type ContractDocumentTextView } from "@academy/contracts";
import { accountIdOf } from "../../auth/accounts.js";
import { limit } from "../../auth/ratelimit.js";
import type { Sql } from "../../db/client.js";
import { forbidden, notFound } from "../../errors.js";
import { acceptancesOf, acceptedDocument } from "../../legal/acceptances.js";

const DocParams = z.object({ id: z.uuid(), doc: z.enum(contractDocumentKeys) });

/**
 * The person's own contracts with the versions of the texts they were made under (ADR 0286),
 * signed in only (ADR 0282): each account sees its own and nobody else's; an access token doesn't
 * read them (the person looks at their contracts themselves).
 */
export async function contractAcceptanceRoutes(app: FastifyInstance, { sql, redis }: { sql: Sql; redis: Redis }) {
  const own = { preHandler: [app.authenticateAccount] };
  const accountOf = async (req: FastifyRequest) => {
    if (req.user.via) throw forbidden();
    const id = await accountIdOf(sql, req.user);
    if (!id) throw forbidden();
    await limit(redis, `contract-acceptances:${id}`, 120, 3600);
    return id;
  };
  app.addHook("onSend", async (_req, reply) => {
    reply.header("cache-control", "no-store");
  });

  app.get("/v1/me/contract-acceptances", own, async (req): Promise<ContractAcceptancesView> => ({
    acceptances: await acceptancesOf(sql, await accountOf(req)),
  }));

  app.get("/v1/me/contract-acceptances/:id/documents/:doc", own, async (req): Promise<ContractDocumentTextView> => {
    const accountId = await accountOf(req);
    const parsed = DocParams.safeParse(req.params);
    if (!parsed.success) throw notFound("document");
    const found = await acceptedDocument(sql, accountId, parsed.data.id, parsed.data.doc);
    if (!found) throw notFound("document");
    return found;
  });
}
