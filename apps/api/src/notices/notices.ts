/** Deciding notices of illegal content (DSA); the parts of the notices module are re-exported from here. */
import {
  DECISIONS_FOR,
  ORGANISATION_DECISIONS,
  type NoticeCategory,
  type NoticeEnteredKind,
  type NoticeGround,
  type NoticeHandler,
} from "@academy/contracts";
import { HttpError } from "../errors.js";
import { applyToContent, resolveItem } from "./items.js";
import type { NoticeDeps } from "./common.js";
import { closeNotice, type DecideInput, type Decider } from "./closing.js";
import { platformOnly } from "./filing.js";
import { deliverStatement } from "./mails.js";
import { moderateAccount } from "./moderation.js";
import { recordStatement } from "./statements.js";

/*
 * Notices and statements of reasons (ADR 0332). A notice is filed (in the portal by someone signed
 * in, or entered by the platform's team for one that came by email), confirmed to the reporter at
 * once (Art. 16(4) DSA), decided by a person (the organisation responsible first, the platform's
 * team for its own and the free learners' content and after the deadline), and the decision goes to
 * the reporter (Art. 16(5)). Every measure against content or an account, whether on a notice or
 * not, is recorded as a statement of reasons and mailed to the person it concerns (Art. 17).
 * Mails that the mail server refuses are tried again by sweepNotices.
 */

// The module in parts: the services they share (common.ts), filing (filing.ts), deciding (here and closing.ts),
// statements of reasons (statements.ts), measures on an account (moderation.ts, measures.ts), the mails (mails.ts)
// and the sweep (sweep.ts). Callers import everything from here.
export type { NoticeDeps } from "./common.js";
export {
  fileNotice,
  handlerFor,
  noticeNeedsPerson,
  PLATFORM_ONLY_CATEGORIES,
  platformOnly,
  type FileNoticeInput,
} from "./filing.js";
export { closeNotice, type DecideInput, type Decider } from "./closing.js";
export { giveStatement, recordStatement, type StatementInput } from "./statements.js";
export { liftAccountModeration, moderateAccount, type ModerateInput } from "./moderation.js";
export { accountMeasure, assertMayWrite } from "./measures.js";
export { deliverNotice, deliverStatement, mailOrganisationAdmins } from "./mails.js";
export { sweepNotices } from "./sweep.js";

// ── Deciding ──

interface NoticeRow {
  id: string;
  ref: string;
  itemKind: NoticeEnteredKind;
  itemId: string | null;
  tenantId: string | null;
  handler: NoticeHandler;
  status: "open" | "decided";
  ground: NoticeGround;
  category: NoticeCategory;
  escalatedAt: Date | null;
}

/** Refuses a decision the decider may not take on this notice, or one that isn't possible or lacks its ground. */
function checkDecision(n: NoticeRow, input: DecideInput, who: Decider): void {
  if (who.by === "organisation") {
    // A platform-only notice doesn't exist for the organisation (ADR 0351).
    if (n.tenantId !== who.tenantId || platformOnly(n.category))
      throw new HttpError(404, "not_found", "no such notice");
    if (n.status !== "open") throw new HttpError(409, "notice_decided", "this notice is decided already");
    if (n.handler !== "organisation")
      throw new HttpError(409, "notice_escalated", "the platform's team decides this notice now");
    if (!(ORGANISATION_DECISIONS as readonly string[]).includes(input.decision))
      throw new HttpError(403, "platform_decision", "measures on an account are the platform's to take");
  }
  if (!DECISIONS_FOR[n.itemKind].includes(input.decision))
    throw new HttpError(400, "decision_not_possible", `a ${n.itemKind} can't be ${input.decision}`);
  if (input.decision !== "no_action" && (!input.ground || input.rule.trim().length < 3)) {
    throw new HttpError(400, "ground_required", "a measure needs its ground and the provision or clause it rests on");
  }
}

/** Who acts: the organisation's member, or the platform's team (an account, an operator). */
function actorOf(who: Decider): { userId: string | null; accountId: string | null; operator: string | null } {
  return who.by === "organisation"
    ? { userId: who.userId, accountId: who.accountId, operator: null }
    : { userId: null, accountId: who.accountId ?? null, operator: who.operator ?? null };
}

/**
 * Decides a notice: does what the decision says to the content or the account, records the
 * decision and the statement of reasons, and mails the reporter and the person concerned. An
 * organisation decides its own open notices before the deadline; the platform's team any notice,
 * also again (a later decision stands, the earlier ones stay in the history).
 */
export async function decideNotice(
  deps: NoticeDeps,
  noticeId: string,
  input: DecideInput,
  who: Decider,
): Promise<{ statementId: string | null }> {
  const { sql } = deps;
  const [n] = await sql<
    NoticeRow[]
  >`select id, ref, item_kind, item_id, tenant_id, handler, status, ground, category, escalated_at from content_notices where id = ${noticeId}`;
  if (!n) throw new HttpError(404, "not_found", "no such notice");
  checkDecision(n, input, who);
  const item = await resolveItem(sql, n.itemKind, n.itemId);
  if (!item || (n.itemId && !item.id)) {
    if (input.decision !== "no_action") throw new HttpError(409, "item_gone", "the reported content no longer exists");
  }
  const actor = actorOf(who);
  let statementId: string | null = null;
  if (input.decision === "removed" || input.decision === "restricted") {
    const action = await applyToContent(sql, item!, input.decision, actor.userId);
    statementId = await recordStatement(sql, {
      accountId: item!.affectedAccountId,
      userId: item!.affectedAccountId ? null : item!.affectedUserId,
      tenantId: item!.tenantId,
      decidedBy: who.by,
      actorUserId: actor.userId,
      actorAccountId: actor.accountId,
      operator: actor.operator,
      action,
      itemKind: item!.kind,
      itemId: item!.id,
      itemLabel: item!.label,
      facts: input.facts,
      ground: input.ground!,
      rule: input.rule,
      until: null,
      noticeId: n.id,
      automatedDetection: false,
      automatedDecision: input.automated,
    });
  } else if (input.decision === "account_restricted" || input.decision === "account_suspended") {
    if (!item?.affectedAccountId)
      throw new HttpError(409, "no_account", "the content has no account behind it to restrict");
    const m = await moderateAccount(deps, {
      accountId: item.affectedAccountId,
      kind: input.decision === "account_suspended" ? "suspended" : "restricted",
      facts: input.facts,
      ground: input.ground!,
      rule: input.rule,
      until: input.until,
      noticeId: n.id,
      operator: actor.operator ?? "portal",
      tenantId: item.tenantId,
      itemLabel: item.label,
      automated: input.automated,
      actorAccountId: actor.accountId,
      mail: false,
    });
    statementId = m.statementId;
  }
  await closeNotice(deps, n, input, who, statementId);
  if (statementId) await deliverStatement(deps, statementId);
  return { statementId };
}
