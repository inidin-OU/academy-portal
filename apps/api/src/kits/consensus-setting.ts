import type { Sql } from "../db/client.js";

/** The platform's setting (`platform_settings.courseFactory`, edited in the admin console, ADR 0397). */
export const FACTORY_SETTING_KEY = "courseFactory";

/**
 * How a statement without a usable source is proven (ADR 0420), `courseFactory.consensus`, edited
 * in the admin console: how many providers of "third review" are asked (never the author's), how
 * many must agree, and whether a short web search must not contradict them. Defaults 2 of 2 and
 * the search on.
 */
export interface ConsensusSetting {
  voters: number;
  agree: number;
  search: boolean;
}
export const DEFAULT_CONSENSUS: ConsensusSetting = { voters: 2, agree: 2, search: true };
export const MAX_CONSENSUS_VOTERS = 4;

/** The setting as stored, made sound: 1–4 voters, 1–voters agreeing. Pure. */
export function consensusSetting(value: unknown): ConsensusSetting {
  const c = (value as { consensus?: Partial<Record<keyof ConsensusSetting, unknown>> } | undefined)?.consensus ?? {};
  const int = (n: unknown, min: number, max: number, fallback: number) =>
    typeof n === "number" && Number.isInteger(n) && n >= min && n <= max ? n : fallback;
  const voters = int(c.voters, 1, MAX_CONSENSUS_VOTERS, DEFAULT_CONSENSUS.voters);
  return {
    voters,
    agree: int(c.agree, 1, voters, Math.min(DEFAULT_CONSENSUS.agree, voters)),
    search: typeof c.search === "boolean" ? c.search : DEFAULT_CONSENSUS.search,
  };
}

export async function readConsensus(sql: Sql): Promise<ConsensusSetting> {
  const [row] = await sql<{ value: unknown }[]>`select value from platform_settings where key = ${FACTORY_SETTING_KEY}`;
  return consensusSetting(row?.value);
}
