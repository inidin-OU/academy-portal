/**
 * The AI set-up routes of one side. The routes are in parts by what they do: the overview, the
 * vendor's lists, a provider's life and the tasks' routing; the checks and shared helpers have
 * their own files.
 */
import type { FastifyInstance } from "fastify";
import type { AiKeys } from "../../ai/connections.js";
import type { Effort } from "../../ai/anthropic.js";
import type { Config } from "../../config.js";
import type { Sql } from "../../db/client.js";
import { registerAddConnection, registerChangeConnection, registerConnectionUpkeep } from "./connections.js";
import { aiSetupContext } from "./context.js";
import { registerProviderLists } from "./lists.js";
import { registerSetupOverview } from "./overview.js";
import { registerRouting } from "./routing.js";
import type { AiSetupSide } from "./shared.js";

export type { AiSetupSide } from "./shared.js";

/**
 * The AI set-up of one side: providers with their keys and a model per role, and per task the
 * providers in order. Every model is checked with the vendor before anything is stored; keys never
 * leave the server.
 */
export async function aiSetupRoutes(
  app: FastifyInstance,
  deps: { sql: Sql; config: Config; keys: AiKeys; effort: Effort; forget: (scope: string) => void },
  side: AiSetupSide,
) {
  const ctx = aiSetupContext(deps, side);
  registerSetupOverview(app, ctx);
  registerProviderLists(app, ctx);
  registerAddConnection(app, ctx);
  registerChangeConnection(app, ctx);
  registerConnectionUpkeep(app, ctx);
  registerRouting(app, ctx);
}
