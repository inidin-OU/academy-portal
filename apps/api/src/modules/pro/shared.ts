/** What the Pro route parts share: the id parameter and the context built once per registration of the routes. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { AiGateway } from "../../ai/gateway.js";
import type { Sql } from "../../db/client.js";
import type { Docling } from "../../knowledge/docling.js";

/** A route's `:id` parameter. */
export const Id = z.object({ id: z.uuid() });

/**
 * What the Pro route parts share: the services, the signed-in account's preHandler options, the document reader
 * (null without Docling) and `pro`, which answers the account's id if it has Pro and refuses otherwise.
 */
export type ProContext = {
  sql: Sql;
  redis: Redis;
  gateway: AiGateway;
  docling: Docling | null;
  authed: { preHandler: FastifyInstance["authenticateAccount"][] };
  pro: (req: FastifyRequest) => Promise<string>;
};
