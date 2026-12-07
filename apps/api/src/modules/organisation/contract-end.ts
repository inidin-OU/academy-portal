import type { Sql } from "../../db/client.js";

/**
 * Whether an organisation's contract has ended (ADR 0434): a termination once it takes effect, a switch to another provider once its transition
 * period is over (Data Act Art. 25). From then on every machine and agent way in ends: machine
 * clients, personal and agent tokens, SCIM, webhooks and the Teams and Slack bots. People still sign
 * in, and the global administrator exports the data until the organisation is erased. The webhook
 * dispatcher asks the same in its own query (webhooks/delivery.ts).
 */
export async function contractEnded(sql: Sql, tenantId: string): Promise<boolean> {
  const [row] = await sql<{ ended: boolean }[]>`select (
    exists (select 1 from organisation_restrictions r where r.tenant_id = ${tenantId} and r.kind = 'termination' and r.lifted_at is null and r.effective_at <= now())
    or exists (select 1 from organisation_switch_requests w where w.tenant_id = ${tenantId} and w.withdrawn_at is null and w.transition_until <= now())
  ) as ended`;
  return !!row?.ended;
}

/** The answer for a machine or agent once the contract ended. */
export const contractEndedMessage =
  "the organisation's contract has ended: machine and agent access stopped; its global administrator can still export the data";
