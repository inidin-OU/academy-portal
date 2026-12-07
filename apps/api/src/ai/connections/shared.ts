/**
 * The row shapes and scope helpers the parts of the AI connection store share, so none of them
 * imports back from connections.ts.
 */
import type { AiEffort, AiModelKind, AiModelRole, AiVendor } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import type { AiScope } from "../scope-tables.js";

/** The scope's rows: an organisation's under row-level security, the platform's as the owner. */
export function inScope<T>(sql: Sql, scope: AiScope, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return scope ? withTenant(sql, { tenantId: scope }, fn) : (sql.begin(fn) as Promise<T>);
}

/** A provider as stored: its key sealed, its monthly budget and the outcome of its last check. */
export interface ConnectionRow {
  id: string;
  name: string;
  vendor: AiVendor;
  apiKey: string | null;
  keyHint: string | null;
  endpoint: string | null;
  accountName: string | null;
  monthlyBudgetEur: string | null;
  checkedAt: Date | null;
  checkError: string | null;
  updatedAt: Date;
}

/** A provider's model for one role as stored, with its prices, voice and effort. */
export interface ModelRow {
  id: string;
  connectionId: string;
  kind: AiModelKind;
  role: AiModelRole;
  model: string;
  inputPrice: string | null;
  outputPrice: string | null;
  voice: string | null;
  effort: AiEffort | null;
  cacheReadPrice: string | null;
  cacheWritePrice: string | null;
}

/** A numeric column as a number for the views; null stays null. */
export const num = (v: string | null): number | null => (v === null ? null : Number(v));
/** The platform's rows have no tenant; postgres.js needs the null spelled out to compare. */
export const scopeIs = (tx: Tx, scope: AiScope) => (scope ? tx`tenant_id = ${scope}` : tx`tenant_id is null`);
