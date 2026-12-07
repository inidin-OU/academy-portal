/** Who decides a notice and what they decide, and the record of a decision whose measure is already taken. */
import type { DecisionGround, NoticeDecision, NoticeEnteredKind } from "@academy/contracts";
import { audit } from "../compliance/audit.js";
import { platformAudit } from "../auth/platform.js";
import { withTenant } from "../db/client.js";
import type { MailDeps } from "./common.js";
import { deliverNotice } from "./mails.js";

/** Who decides: a member of the organisation (in the portal), the platform's team in the portal (its community moderators) or in the console. */
export type Decider =
  | { by: "organisation"; tenantId: string; userId: string; accountId: string | null }
  | { by: "platform"; accountId?: string | null; operator?: string | null };

export interface DecideInput {
  decision: NoticeDecision;
  facts: string;
  ground: DecisionGround | null;
  rule: string;
  automated: boolean;
  until: Date | null;
}

/**
 * Records a decision on a notice whose measure is already taken (or none is): the decision's row,
 * the notice decided, the community's reports of the post settled, the log, the reporter's mail.
 */
export async function closeNotice(
  deps: MailDeps,
  n: { id: string; itemKind: NoticeEnteredKind; itemId: string | null },
  input: Omit<DecideInput, "until">,
  who: Decider,
  statementId: string | null,
): Promise<void> {
  const { sql } = deps;
  const actor =
    who.by === "organisation"
      ? { userId: who.userId, accountId: who.accountId, operator: null }
      : { userId: null, accountId: who.accountId ?? null, operator: who.operator ?? null };
  await sql.begin(async (tx) => {
    await tx`insert into content_notice_decisions (notice_id, decided_by, actor_user_id, actor_account_id, operator, decision, facts, ground, rule, automated, statement_id)
      values (${n.id}, ${who.by}, ${actor.userId}, ${actor.accountId}, ${actor.operator}, ${input.decision}, ${input.facts}, ${input.ground},
        ${input.rule}, ${input.automated}, ${statementId})`;
    await tx`update content_notices set status = 'decided', decided_at = now(), decision = ${input.decision}, reporter_told_at = null, mail_attempts = 0 where id = ${n.id}`;
    if (n.itemKind === "community_post" && n.itemId) {
      await tx`update community_reports set resolved_at = now(), resolved_by = ${actor.accountId}, outcome = ${input.decision === "no_action" ? "kept" : "hidden"}
        where post_id = ${n.itemId} and resolved_at is null`;
    }
  });
  const details = {
    noticeId: n.id,
    decision: input.decision,
    ground: input.ground,
    rule: input.rule,
    statementId,
    ...(actor.operator ? { operator: actor.operator } : {}),
  };
  if (who.by === "organisation")
    await withTenant(sql, { tenantId: who.tenantId }, (tx) =>
      audit(tx, {
        tenantId: who.tenantId,
        actorId: who.userId,
        action: "notice.decided",
        target: n.itemId ? `${n.itemKind}:${n.itemId}` : undefined,
        details,
      }),
    );
  else
    await platformAudit(sql, {
      actorId: actor.accountId,
      action: "platform.notice_decided",
      target: n.itemId ? `${n.itemKind}:${n.itemId}` : undefined,
      details,
    });
  await deliverNotice(deps, n.id);
}
