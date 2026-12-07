/** What the ticket route parts share: the context built once per registration of the routes. */
import type { FastifyInstance } from "fastify";
import type { Config } from "../../config.js";
import type { Sql } from "../../db/client.js";
import type { ObjectStore } from "../../storage/store.js";
import type { TicketViews } from "./views.js";

/**
 * What the ticket route parts share: the services, the signed-in account's preHandler options, the viewer of a
 * request and the tickets as the routes answer them.
 */
export type TicketContext = {
  sql: Sql;
  store: ObjectStore;
  config: Config;
  signedIn: { preHandler: FastifyInstance["authenticateAccount"][] };
} & TicketViews;
