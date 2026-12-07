import type { EscalationSettings } from "@academy/contracts";
import type { Tx } from "../../db/client.js";

/**
 * The fixed escalation of ADR 0029 as the organisation's standard rule (ADR 0053); defaults without a row.
 * Off until an administrator switches it on (the DPIA; ADR 0333): telling managers about a
 * person's overdue training is the organisation's decision, taken once and audited, not a silent default.
 */
export async function escalationSettings(tx: Tx): Promise<EscalationSettings> {
  const [s] = await tx<EscalationSettings[]>`select enabled, lead_days, line_days from escalation_settings`;
  return s ?? { enabled: false, leadDays: 7, lineDays: 21 };
}
