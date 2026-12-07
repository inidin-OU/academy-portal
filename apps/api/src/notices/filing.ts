/** Filing a notice: who handles it, the record, the receipt and the word to the organisation's administrators. */
import {
  categoryFits,
  type Locale,
  type NoticeCategory,
  type NoticeGround,
  type NoticeHandler,
} from "@academy/contracts";
import { audit } from "../compliance/audit.js";
import { platformAudit } from "../auth/platform.js";
import { withTenant } from "../db/client.js";
import { HttpError } from "../errors.js";
import type { NoticeItem } from "./items.js";
import type { NoticeDeps } from "./common.js";
import { deliverNotice, mailOrganisationAdmins } from "./mails.js";

export interface FileNoticeInput {
  source: "portal" | "email";
  reporter: { accountId: string | null; name: string; email: string | null; locale: Locale | null };
  item: NoticeItem;
  ground: NoticeGround;
  category: NoticeCategory;
  explanation: string;
  /** An emailed notice: when it arrived, who entered it, where it pointed. */
  receivedAt?: Date;
  enteredBy?: string;
  link?: string | null;
  /** The reported text where the people deciding can't open it themselves (a message, a post). */
  excerpt?: string | null;
}

/**
 * Categories only the platform's team handles, whoever's the content (ADR 0351): a notice of child
 * sexual abuse material never reaches the organisation, its administrators or its moderators,
 * who could be the person concerned. It keeps the evidence intact and tips nobody off.
 */
export const PLATFORM_ONLY_CATEGORIES: readonly NoticeCategory[] = ["illegal_child_safety"];
export const platformOnly = (category: NoticeCategory) => PLATFORM_ONLY_CATEGORIES.includes(category);

/** Who decides first: the organisation responsible for the item, else the platform's team; always the platform's for the categories above. */
export const handlerFor = (item: NoticeItem, category: NoticeCategory): NoticeHandler =>
  item.tenantId && !item.platformOwned && !platformOnly(category) ? "organisation" : "platform";

/**
 * Records a notice and sends its receipt. A person's second report of the same item while the first
 * is open updates it (no second receipt). A report of a community post also reaches the area's
 * moderators in their view of reports.
 */
export async function fileNotice(
  deps: NoticeDeps,
  input: FileNoticeInput,
): Promise<{ id: string; ref: number; created: boolean }> {
  const { sql } = deps;
  if (!categoryFits(input.ground, input.category))
    throw new HttpError(400, "validation_failed", "the category doesn't fit the ground");
  const item = input.item;
  const handler = handlerFor(item, input.category);
  const filed = await sql.begin(async (tx) => {
    if (input.source === "portal" && input.reporter.accountId && item.id) {
      await tx`select pg_advisory_xact_lock(hashtext(${`notice:${input.reporter.accountId}:${item.id}`}))`;
      const [open] = await tx<{ id: string; ref: string }[]>`
        select id, ref from content_notices where reporter_account_id = ${input.reporter.accountId} and item_kind = ${item.kind} and item_id = ${item.id} and status = 'open'`;
      if (open) {
        // Changed to a platform-only category: from now on the platform's team handles it (ADR 0351).
        await tx`update content_notices set ground = ${input.ground}, category = ${input.category}, explanation = ${input.explanation},
          handler = case when ${platformOnly(input.category)} then 'platform' else handler end where id = ${open.id}`;
        return { id: open.id, ref: Number(open.ref), created: false };
      }
    }
    const [n] = await tx<{ id: string; ref: string }[]>`
      insert into content_notices (source, reporter_account_id, reporter_name, reporter_email, reporter_locale, item_kind, item_id, item_label, item_link,
        tenant_id, affected_account_id, affected_user_id, ground, category, explanation, good_faith, received_at, handler, entered_by, item_excerpt)
      values (${input.source}, ${input.reporter.accountId}, ${input.reporter.name.slice(0, 200)}, ${input.reporter.email?.toLowerCase() ?? null}, ${input.reporter.locale},
        ${item.kind}, ${item.id}, ${item.label.slice(0, 300)}, ${input.link ?? item.link}, ${item.tenantId}, ${item.affectedAccountId}, ${item.affectedUserId},
        ${input.ground}, ${input.category}, ${input.explanation}, true, ${input.receivedAt ?? new Date()}, ${handler}, ${input.enteredBy ?? null},
        ${input.excerpt ? input.excerpt.slice(0, 4000) : null})
      returning id, ref`;
    return { id: n!.id, ref: Number(n!.ref), created: true };
  });
  if (item.kind === "community_post" && item.id && input.reporter.accountId && !platformOnly(input.category)) {
    // The area's moderators see it with the community's other reports and decide it there (ADR 0082).
    await sql`insert into community_reports (post_id, reporter_id, reason, notice_id) values (${item.id}, ${input.reporter.accountId}, ${input.explanation.slice(0, 1000)}, ${filed.id})
      on conflict (post_id, reporter_id) do update set reason = excluded.reason, notice_id = excluded.notice_id, resolved_at = null, outcome = null, created_at = now()`;
  }
  if (filed.created) {
    const details = {
      noticeId: filed.id,
      kind: item.kind,
      ground: input.ground,
      category: input.category,
      source: input.source,
      handler,
    };
    if (item.tenantId && handler === "organisation")
      await withTenant(sql, { tenantId: item.tenantId }, (tx) =>
        audit(tx, {
          tenantId: item.tenantId!,
          actorId: null,
          action: "notice.received",
          target: item.id ? `${item.kind}:${item.id}` : undefined,
          details,
        }),
      );
    else
      await platformAudit(sql, {
        actorId: null,
        action: "platform.notice_received",
        target: item.id ? `${item.kind}:${item.id}` : undefined,
        details,
      });
    await deliverNotice(deps, filed.id);
    await mailOrganisationAdmins(deps, filed.id);
  }
  return filed;
}

/** A notice states the person's good faith (Art. 16(2)(d) DSA): they file it themselves, signed in, never through an access token (ADR 0354). */
export const noticeNeedsPerson = () =>
  new HttpError(
    403,
    "notice_needs_person",
    "a notice states your good faith: file it yourself in the portal, not through an access token",
  );
