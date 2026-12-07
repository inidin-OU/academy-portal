/** Statements of reasons (Art. 17 DSA): recording one, and recording and mailing it at once. */
import type { DecisionGround, NoticeHandler, StatementAction } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";
import type { MailDeps } from "./common.js";
import { deliverStatement } from "./mails.js";

export interface StatementInput {
  accountId: string | null;
  userId: string | null;
  tenantId: string | null;
  decidedBy: NoticeHandler;
  actorUserId?: string | null;
  actorAccountId?: string | null;
  operator?: string | null;
  action: StatementAction;
  itemKind: string | null;
  itemId: string | null;
  itemLabel: string;
  facts: string;
  ground: DecisionGround;
  rule: string;
  until: Date | null;
  noticeId: string | null;
  automatedDetection: boolean;
  automatedDecision: boolean;
}

/**
 * Records a statement of reasons, in the caller's transaction where there is one (an
 * organisation's transaction may record its own); the portal mails it after (deliverStatement, or
 * the sweep). Answers its id.
 */
export async function recordStatement(tx: Sql | Tx, s: StatementInput): Promise<string> {
  const [row] = await tx<{ id: string }[]>`
    insert into statements_of_reasons (account_id, user_id, tenant_id, decided_by, actor_user_id, actor_account_id, operator, action, item_kind, item_id, item_label,
      facts, ground, rule, until, notice_id, automated_detection, automated_decision)
    values (${s.accountId}, ${s.userId}, ${s.tenantId}, ${s.decidedBy}, ${s.actorUserId ?? null}, ${s.actorAccountId ?? null}, ${s.operator ?? null}, ${s.action},
      ${s.itemKind}, ${s.itemId}, ${s.itemLabel.slice(0, 300)}, ${s.facts.slice(0, 3000) || "—"}, ${s.ground}, ${s.rule.slice(0, 500)}, ${s.until}, ${s.noticeId},
      ${s.automatedDetection}, ${s.automatedDecision})
    returning id`;
  return row!.id;
}

/** Same as recordStatement, then mails it at once; a refused mail is tried again by the sweep. */
export async function giveStatement(deps: MailDeps, s: StatementInput): Promise<string> {
  const id = await recordStatement(deps.sql, s);
  await deliverStatement(deps, id);
  return id;
}
