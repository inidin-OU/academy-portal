/** Atomic lab-model admission and settlement, independent of encrypted conversation content. */
import { LAB_AI_DEFAULT_LIMITS } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";

interface BudgetSession {
  id: string;
  projectId: string;
  userId: string | null;
  accountId: string | null;
  sessionEur: number | null;
  dayEur: number | null;
}

type Scope = { spent: number; held: number };

/** Include historical log-only charges and never count both records of a newer call. */
async function balance(tx: Tx, filter: ReturnType<Tx>): Promise<Scope> {
  const [row] = await tx<Scope[]>`
    select coalesce(sum(spent), 0)::float8 as spent, coalesce(sum(held), 0)::float8 as held from (
      select cost_eur as spent, 0 as held from lab_model_calls where budget_charge_id is null and ${filter}
      union all
      select coalesce(actual_eur, 0), case when actual_eur is null then reserved_eur else 0 end
      from lab_model_charges where ${filter}
    ) amounts`;
  return row ?? { spent: 0, held: 0 };
}

/** A charge ID authorizes one call. A pending charge remains effective across process restarts. */
export async function reserveLabCall(sql: Sql, session: BudgetSession, dayStart: Date) {
  const sessionLimit = session.sessionEur ?? LAB_AI_DEFAULT_LIMITS.sessionEur;
  const dayLimit = session.dayEur ?? LAB_AI_DEFAULT_LIMITS.dayEur;
  return sql.begin(async (tx) => {
    const owner = session.userId ? "user:" + session.userId : "account:" + session.accountId;
    // Serialize the short admission transaction for this person, including calls from other sessions.
    await tx`select pg_advisory_xact_lock(hashtextextended(${"lab-model:" + owner}, 0))`;
    const inSession = await balance(tx, tx`session_id = ${session.id}`);
    if (inSession.spent >= sessionLimit) return { denied: "session" } as const;
    const person = session.userId ? tx`user_id = ${session.userId}` : tx`account_id = ${session.accountId}`;
    const today = await balance(tx, tx`${person} and created_at >= ${dayStart}`);
    if (today.spent >= dayLimit) return { denied: "day" } as const;
    // The final model and provider price are only known after the call. Hold the remaining allowance
    // of the smaller scope until actual usage is settled. No DB connection is held during generation.
    const available =
      Math.round(
        Math.min(sessionLimit - inSession.spent - inSession.held, dayLimit - today.spent - today.held) * 1_000_000,
      ) / 1_000_000;
    if (available <= 0) return { denied: "pending" } as const;
    const [row] = await tx<{ id: string }[]>`
      insert into lab_model_charges(project_id, session_id, user_id, account_id, reserved_eur)
      values (${session.projectId}, ${session.id}, ${session.userId}, ${session.accountId}, ${available}) returning id`;
    if (!row) throw new Error("lab model reservation missing");
    return { id: row.id } as const;
  });
}

/** Settle once. Retrying with the same charge and cost succeeds without adding a second charge. */
export async function settleLabCall(sql: Sql, id: string, costEur: number): Promise<void> {
  const result = await sql`
    update lab_model_charges set actual_eur = ${costEur}
    where id = ${id} and (actual_eur is null or actual_eur = round(${costEur}::numeric, 6)) returning id`;
  if (!result.count) throw new Error("lab model reservation missing or already settled at a different cost");
}
