import type { Sql } from "../db/client.js";

/**
 * What the course factory may spend, in EUR: a Pro course runs on at its soft cap and
 * waits for the platform's team at the hard one; one block's job of an order spends at most the block
 * cap. Runtime settings in the database (platform_settings 'courseCostCaps', edited in the admin
 * console), read for every order; these are the values until it says otherwise.
 */
export const COURSE_COST_CAPS = { proSoftEur: 0, proHardEur: 0, blockEur: 0 } as const;
export interface CourseCostCaps {
  proSoftEur: number;
  proHardEur: number;
  blockEur: number;
}

const eur = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1000 ? value : fallback;

export async function courseCostCaps(sql: Sql): Promise<CourseCostCaps> {
  const [row] = await sql<
    { value: Record<string, unknown> | null }[]
  >`select value from platform_settings where key = 'courseCostCaps'`;
  const v = row?.value && typeof row.value === "object" ? row.value : {};
  const soft = eur(v.proSoftEur, COURSE_COST_CAPS.proSoftEur);
  return {
    proSoftEur: soft,
    proHardEur: Math.max(soft, eur(v.proHardEur, COURSE_COST_CAPS.proHardEur)),
    blockEur: eur(v.blockEur, COURSE_COST_CAPS.blockEur),
  };
}
