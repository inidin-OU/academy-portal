/**
 * The scope's settings per task and as a whole: the providers of each task in order, each task's
 * own effort, and whether the scope's AI is switched on.
 */
import { aiPurposes, type AiEffort, type AiPurpose } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { at, type AiScope } from "../scope-tables.js";
import { scopeIs } from "./shared.js";

/** Each task's own effort, above its models' (ADR 0416). */
export async function taskEfforts(tx: Tx, scope: AiScope): Promise<Partial<Record<AiPurpose, AiEffort>>> {
  const rows = await tx<
    { purpose: AiPurpose; effort: AiEffort }[]
  >`select purpose, effort from ${at(tx, scope, "ai_task_efforts")} where ${scopeIs(tx, scope)}`;
  const out: Partial<Record<AiPurpose, AiEffort>> = {};
  for (const r of rows) if ((aiPurposes as readonly string[]).includes(r.purpose)) out[r.purpose] = r.effort;
  return out;
}

/** Sets the given tasks' own effort; null drops it, so the models' own applies again. */
export async function saveTaskEfforts(
  tx: Tx,
  scope: AiScope,
  next: Partial<Record<AiPurpose, AiEffort | null>>,
  by: string | null,
): Promise<void> {
  for (const [purpose, effort] of Object.entries(next) as [AiPurpose, AiEffort | null][]) {
    await tx`delete from ${at(tx, scope, "ai_task_efforts")} where ${scopeIs(tx, scope)} and purpose = ${purpose}`;
    if (effort)
      await tx`insert into ${at(tx, scope, "ai_task_efforts")} (tenant_id, purpose, effort, updated_by) values (${scope}, ${purpose}, ${effort}, ${by})`;
  }
}

/** Provider ids per task, in order. */
export async function routes(tx: Tx, scope: AiScope): Promise<Partial<Record<AiPurpose, string[]>>> {
  const rows = await tx<{ purpose: AiPurpose; connectionId: string }[]>`
    select purpose, connection_id from ${at(tx, scope, "ai_task_routes")} where ${scopeIs(tx, scope)} order by purpose, position
  `;
  const out: Partial<Record<AiPurpose, string[]>> = {};
  for (const r of rows)
    if ((aiPurposes as readonly string[]).includes(r.purpose)) (out[r.purpose] ??= []).push(r.connectionId);
  return out;
}

/** Whether the scope's AI is switched on; a scope without a settings row gets its default. */
export async function scopeSettings(tx: Tx, scope: AiScope): Promise<{ enabled: boolean }> {
  const [row] = await tx<
    { enabled: boolean }[]
  >`select enabled from ${at(tx, scope, "ai_scope_settings")} where ${scopeIs(tx, scope)}`;
  // The platform's AI is off until switched on; an organisation's runs once it connects a model.
  return row ?? { enabled: scope !== null };
}

/** Switches the scope's AI on or off (left out: as it is), adding its settings row when there is none. */
export async function saveScopeSettings(
  tx: Tx,
  scope: AiScope,
  s: { enabled?: boolean },
  by: string | null,
): Promise<void> {
  const enabled = s.enabled ?? (await scopeSettings(tx, scope)).enabled;
  const [hit] =
    await tx`update ${at(tx, scope, "ai_scope_settings")} set enabled = ${enabled}, updated_by = ${by}, updated_at = now() where ${scopeIs(tx, scope)} returning 1`;
  if (!hit)
    await tx`insert into ${at(tx, scope, "ai_scope_settings")} (tenant_id, enabled, updated_by) values (${scope}, ${enabled}, ${by})`;
}

/** Replaces the providers of the given tasks (all tasks when `all`), in order. */
export async function saveRoutes(
  tx: Tx,
  scope: AiScope,
  next: Partial<Record<AiPurpose, string[]>>,
  all: boolean,
): Promise<void> {
  if (all) await tx`delete from ${at(tx, scope, "ai_task_routes")} where ${scopeIs(tx, scope)}`;
  for (const [purpose, ids] of Object.entries(next) as [AiPurpose, string[]][]) {
    if (!all)
      await tx`delete from ${at(tx, scope, "ai_task_routes")} where ${scopeIs(tx, scope)} and purpose = ${purpose}`;
    for (const [position, connectionId] of [...new Set(ids)].entries()) {
      await tx`insert into ${at(tx, scope, "ai_task_routes")} (tenant_id, purpose, position, connection_id) values (${scope}, ${purpose}, ${position}, ${connectionId})`;
    }
  }
}
