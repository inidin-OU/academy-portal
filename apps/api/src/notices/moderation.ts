/** The platform's measures on an account: restricting or suspending it with its statement of reasons, and lifting it. */
import type { DecisionGround } from "@academy/contracts";
import { platformAudit } from "../auth/platform.js";
import { revokeAccount } from "../auth/plugin.js";
import { revokeEveryToken } from "../auth/accounts.js";
import { HttpError } from "../errors.js";
import type { NoticeDeps } from "./common.js";
import { deliverStatement } from "./mails.js";
import { recordStatement } from "./statements.js";

export interface ModerateInput {
  accountId: string;
  kind: "restricted" | "suspended";
  facts: string;
  ground: DecisionGround;
  rule: string;
  until: Date | null;
  noticeId: string | null;
  operator: string;
  /** For the statement: the organisation whose member it is, what the notice was about. */
  tenantId?: string | null;
  itemLabel?: string;
  automated?: boolean;
  actorAccountId?: string | null;
  /** Mail the statement now (false: the caller does it). */
  mail?: boolean;
}

/**
 * Restricts (no posting, no messages) or suspends (no sign-in) a platform account, with the
 * statement of reasons. A measure in force is replaced by the new one. Suspending ends every session
 * and access token at once.
 */
export async function moderateAccount(
  deps: NoticeDeps,
  input: ModerateInput,
): Promise<{ id: string; statementId: string }> {
  const { sql } = deps;
  if (input.facts.trim().length < 10) throw new HttpError(400, "validation_failed", "say why (at least 10 characters)");
  if (input.until && input.until.getTime() <= Date.now())
    throw new HttpError(400, "validation_failed", "the end lies in the past");
  const [acc] = await sql<
    { id: string; tenantId: string | null }[]
  >`select id, tenant_id from accounts where id = ${input.accountId}`;
  if (!acc) throw new HttpError(404, "not_found", "no such account");
  const result = await sql.begin(async (tx) => {
    await tx`update account_moderation set lifted_at = now(), lifted_by = ${input.operator}, lift_note = 'replaced by a new measure' where account_id = ${input.accountId} and lifted_at is null`;
    const statementId = await recordStatement(tx, {
      accountId: input.accountId,
      userId: null,
      tenantId: input.tenantId ?? acc.tenantId,
      decidedBy: "platform",
      actorAccountId: input.actorAccountId ?? null,
      operator: input.operator === "portal" ? null : input.operator,
      action: input.kind === "suspended" ? "account_suspended" : "account_restricted",
      itemKind: "account",
      itemId: input.accountId,
      itemLabel: input.itemLabel ?? "",
      facts: input.facts,
      ground: input.ground,
      rule: input.rule,
      until: input.until,
      noticeId: input.noticeId,
      automatedDetection: false,
      automatedDecision: input.automated ?? false,
    });
    const [m] = await tx<{ id: string }[]>`
      insert into account_moderation (account_id, kind, facts, ground, rule, until, notice_id, statement_id, operator)
      values (${input.accountId}, ${input.kind}, ${input.facts}, ${input.ground}, ${input.rule}, ${input.until}, ${input.noticeId}, ${statementId}, ${input.operator})
      returning id`;
    return { id: m!.id, statementId };
  });
  if (input.kind === "suspended") {
    await revokeAccount(deps.redis, input.accountId);
    await revokeEveryToken(sql, input.accountId);
  }
  await platformAudit(sql, {
    actorId: input.actorAccountId ?? null,
    action: `platform.account_${input.kind}`,
    target: `account:${input.accountId}`,
    details: {
      measureId: result.id,
      statementId: result.statementId,
      noticeId: input.noticeId,
      until: input.until?.toISOString() ?? null,
      operator: input.operator,
    },
  });
  // The statement goes before the mail of the decision it belongs to (the sessions are already gone).
  if (input.mail !== false) await deliverStatement(deps, result.statementId);
  return result;
}

/** Ends the measure in force on an account; false when there was none. */
export async function liftAccountModeration(
  deps: NoticeDeps,
  input: { accountId: string; note: string; operator: string },
): Promise<boolean> {
  const rows =
    await deps.sql`update account_moderation set lifted_at = now(), lifted_by = ${input.operator}, lift_note = ${input.note}
    where account_id = ${input.accountId} and lifted_at is null returning id`;
  if (!rows.count) return false;
  await platformAudit(deps.sql, {
    actorId: null,
    action: "platform.account_measure_lifted",
    target: `account:${input.accountId}`,
    details: { operator: input.operator, note: input.note },
  });
  return true;
}
