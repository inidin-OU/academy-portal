import type { Sql } from "../db/client.js";
import { consoleHas } from "../db/console-schema.js";
import { loadScopeChains, type AiKeys, type AiScope, type ScopeChains } from "./connections.js";

/**
 * Everything that serves the scope's tasks, keys opened, in order. The platform's AI is set up in the console
 * (ADR 0467): without its schema there is none, and the platform's AI is off.
 */
export async function loadChains(sql: Sql, keys: AiKeys, scope: AiScope): Promise<ScopeChains> {
  if (scope === null && !(await consoleHas(sql, "ai_task_routes"))) return { enabled: false, byPurpose: {} };
  return loadScopeChains(sql, keys, scope);
}
