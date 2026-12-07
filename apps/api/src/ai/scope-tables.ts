import type { Sql, Tx } from "../db/client.js";

/** Whose rows: an organisation's (its id) or the platform's (null). */
export type AiScope = string | null;

/** The tables that hold a scope's AI set-up and, for the knowledge providers and the cost estimates, its work. */
export type AiTable = "ai_connections" | "ai_models" | "ai_scope_settings" | "ai_task_routes" | "ai_task_efforts";

/**
 * A scope's table: the platform's AI is in the console's schema `platform` (ADR 0467, wave 3), an organisation's in the
 * portal's own tables of the same names (behind row security). The columns are the same, so a statement is written once.
 */
export const at = (tx: Tx | Sql, scope: AiScope, table: AiTable) => tx(scope ? table : `platform.${table}`);
