/*
 * The platform's own decisions on the community board (ADR 0450): the console's team moderates the
 * general areas and the rooms of the platform's Creative Space, and asks for each decision as a
 * platform job. The portal does here what its moderators' routes do (ADR 0332): the measure, the
 * statement of reasons to the author, the notices of the post decided, the reports settled. The
 * operator is the console's email (no portal account), named in the statement and the decision.
 */

import { DECISION_GROUNDS } from "@academy/contracts";
import { z } from "zod";
import type { Sql } from "../db/client.js";
import { closeNotice, giveStatement, type NoticeDeps } from "../notices/notices.js";
import { trashForAccount } from "../trash/trash.js";

type Deps = Pick<NoticeDeps, "sql" | "mailer" | "config" | "log">;

/** The console's decision on a reported post: kept or hidden, with the facts and ground. */
export const PlatformResolve = z
  .object({
    reportId: z.uuid(),
    outcome: z.enum(["kept", "hidden"]),
    facts: z.string().trim().max(3000).default(""),
    ground: z.enum(DECISION_GROUNDS).default("terms"),
    rule: z.string().trim().max(500).default(""),
  })
  .strict();
/** The console's removal of a post, with the reason its author is told. */
export const PlatformRemove = z
  .object({
    postId: z.uuid(),
    reason: z.string().trim().min(10).max(3000),
    rule: z.string().trim().max(500).default(""),
  })
  .strict();
/** The console's mute of an account in a platform area, for some days and with a reason. */
export const PlatformMute = z
  .object({
    areaId: z.uuid(),
    accountId: z.uuid(),
    days: z.number().int().min(1).max(365),
    reason: z.string().trim().min(1).max(500),
    rule: z.string().trim().max(500).default(""),
  })
  .strict();
/** The console's lifting of a mute in a platform area. */
export const PlatformUnmute = z.object({ areaId: z.uuid(), accountId: z.uuid() }).strict();

/** Why a job can't be done: its code and sentence (the job runner turns it into JobRefused). */
export class PlatformDecisionRefused extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** The decision's facts the reporter reads when a post is kept without a word. */
const keptFacts = "The moderators reviewed the post and kept it.";

/**
 * An area whose decisions are the platform's: a general area, or a room of the platform's Creative
 * Space. Every other area is its organisation's, and stays with its administrators.
 */
async function platformArea(sql: Sql, areaId: string): Promise<{ id: string; title: string }> {
  const [area] = await sql<{ id: string; title: string; platform: boolean }[]>`
    select ar.id, ar.title, (ar.kind = 'general' or (ar.kind = 'creative' and s.scope = 'platform')) as platform
    from community_areas ar left join creative_spaces s on s.id = ar.space_id where ar.id = ${areaId}`;
  if (!area) throw new PlatformDecisionRefused("not_found", "no such area");
  if (!area.platform)
    throw new PlatformDecisionRefused(
      "not_platform_area",
      "this area is an organisation's: its administrators moderate it",
    );
  return area;
}

async function postOf(sql: Sql, postId: string) {
  const [p] = await sql<
    { id: string; authorId: string | null; areaId: string; topic: string; deleted: boolean; body: string }[]
  >`
    select p.id, p.author_id, t.area_id, t.title as topic, p.deleted_at is not null as deleted, p.body
    from community_posts p join community_topics t on t.id = p.topic_id where p.id = ${postId}`;
  if (!p) throw new PlatformDecisionRefused("not_found", "no such post");
  await platformArea(sql, p.areaId);
  return p;
}

/** The decision taken on a post: hidden or kept, by which operator, with which statement of reasons. */
interface TakenDecision {
  hidden: boolean;
  operator: string;
  statementId: string | null;
}

/** Closes the post's open notices as the platform, with the decision taken. */
async function closeNotices(
  deps: Deps,
  postId: string,
  input: { facts: string; ground: z.output<typeof PlatformResolve>["ground"]; rule: string },
  taken: TakenDecision,
) {
  const { hidden, operator, statementId } = taken;
  const open = await deps.sql<
    { id: string }[]
  >`select id from content_notices where item_kind = 'community_post' and item_id = ${postId} and status = 'open'`;
  for (const n of open) {
    await closeNotice(
      deps,
      { id: n.id, itemKind: "community_post", itemId: postId },
      {
        decision: hidden ? "restricted" : "no_action",
        facts: input.facts.length >= 10 ? input.facts : keptFacts,
        ground: hidden ? input.ground : null,
        rule: input.rule,
        automated: false,
      },
      { by: "platform", operator },
      statementId,
    );
  }
  return open.length;
}

/** Keeps or hides a reported post; one decision settles every report of it. */
export async function resolveReportAsPlatform(deps: Deps, input: z.output<typeof PlatformResolve>, operator: string) {
  const { sql } = deps;
  if (input.outcome === "hidden" && input.facts.length < 10)
    throw new PlatformDecisionRefused(
      "reason_required",
      "say why the post is hidden (at least 10 characters): its author is told",
    );
  const [r] = await sql<
    { postId: string; resolved: boolean }[]
  >`select post_id, resolved_at is not null as resolved from community_reports where id = ${input.reportId}`;
  if (!r) throw new PlatformDecisionRefused("not_found", "no such report");
  if (r.resolved) throw new PlatformDecisionRefused("report_resolved", "this report is decided already");
  const p = await postOf(sql, r.postId);
  let statementId: string | null = null;
  if (input.outcome === "hidden") {
    await sql`update community_posts set hidden = true where id = ${p.id}`;
    const [notice] = await sql<
      { id: string }[]
    >`select notice_id as id from community_reports where post_id = ${p.id} and notice_id is not null and resolved_at is null order by created_at limit 1`;
    statementId = p.authorId
      ? await giveStatement(deps, {
          accountId: p.authorId,
          userId: null,
          tenantId: null,
          decidedBy: "platform",
          operator,
          action: "content_hidden",
          itemKind: "community_post",
          itemId: p.id,
          itemLabel: p.topic,
          facts: input.facts,
          ground: input.ground,
          rule: input.rule,
          until: null,
          noticeId: notice?.id ?? null,
          automatedDetection: false,
          automatedDecision: false,
        })
      : null;
  }
  const notices = await closeNotices(deps, p.id, input, {
    hidden: input.outcome === "hidden",
    operator,
    statementId,
  });
  const settled =
    await sql`update community_reports set resolved_at = now(), resolved_by = null, outcome = ${input.outcome} where post_id = ${p.id} and resolved_at is null`;
  return { postId: p.id, outcome: input.outcome, statementId, notices, reports: settled.count };
}

/**
 * Removes a post: it goes to its author's trash marked as moderated (nobody restores it; it is deleted
 * for good after the trash's period, ADR 0325), and the author gets the statement of reasons.
 */
export async function removePostAsPlatform(deps: Deps, input: z.output<typeof PlatformRemove>, operator: string) {
  const { sql } = deps;
  const p = await postOf(sql, input.postId);
  if (p.deleted) throw new PlatformDecisionRefused("post_deleted", "the post is deleted already");
  const title = `${p.topic}: ${p.body.replace(/\s+/g, " ").trim()}`.slice(0, 200);
  await sql.begin(async (tx) => {
    if (p.authorId) await trashForAccount(tx, { accountId: p.authorId, kind: "community_post", itemId: p.id, title });
    else await tx`update community_posts set deleted_at = now() where id = ${p.id} and deleted_at is null`;
    await tx`update trash_items set moderated = true where kind = 'community_post' and item_id = ${p.id}`;
    await tx`update community_topics set solution_id = null where solution_id = ${p.id}`;
  });
  const statementId = p.authorId
    ? await giveStatement(deps, {
        accountId: p.authorId,
        userId: null,
        tenantId: null,
        decidedBy: "platform",
        operator,
        action: "content_removed",
        itemKind: "community_post",
        itemId: p.id,
        itemLabel: p.topic,
        facts: input.reason,
        ground: "terms",
        rule: input.rule,
        until: null,
        noticeId: null,
        automatedDetection: false,
        automatedDecision: false,
      })
    : null;
  await sql`update community_reports set resolved_at = now(), resolved_by = null, outcome = 'hidden' where post_id = ${p.id} and resolved_at is null`;
  return { postId: p.id, statementId };
}

/** Mutes an author in a platform area for some days; the reason reaches them as a statement of reasons. */
export async function muteAsPlatform(deps: Deps, input: z.output<typeof PlatformMute>, operator: string) {
  const { sql } = deps;
  const area = await platformArea(sql, input.areaId);
  const [person] = await sql`select 1 from accounts where id = ${input.accountId}`;
  if (!person) throw new PlatformDecisionRefused("not_found", "no such account");
  const [team] = await sql`select 1 from community_moderators where account_id = ${input.accountId}`;
  if (team)
    throw new PlatformDecisionRefused(
      "community_mute_team",
      "the platform's community moderators can't be muted: take them off the list first",
    );
  const [m] = await sql<{ until: Date }[]>`
    insert into community_mutes (area_id, account_id, until, reason, muted_by) values (${area.id}, ${input.accountId}, now() + make_interval(days => ${input.days}), ${input.reason}, null)
    on conflict (area_id, account_id) do update set until = excluded.until, reason = excluded.reason, muted_by = null, created_at = now() returning until`;
  const statementId = await giveStatement(deps, {
    accountId: input.accountId,
    userId: null,
    tenantId: null,
    decidedBy: "platform",
    operator,
    action: "muted",
    itemKind: "community_area",
    itemId: area.id,
    itemLabel: area.title,
    facts: input.reason,
    ground: "terms",
    rule: input.rule,
    until: m!.until,
    noticeId: null,
    automatedDetection: false,
    automatedDecision: false,
  });
  return { areaId: area.id, accountId: input.accountId, until: m!.until.toISOString(), statementId };
}

/** Ends a mute in a platform area. */
export async function unmuteAsPlatform(deps: Pick<Deps, "sql">, input: z.output<typeof PlatformUnmute>) {
  const area = await platformArea(deps.sql, input.areaId);
  const gone =
    await deps.sql`delete from community_mutes where area_id = ${area.id} and account_id = ${input.accountId}`;
  if (!gone.count) throw new PlatformDecisionRefused("not_muted", "this person isn't muted here");
  return { areaId: area.id, accountId: input.accountId, unmuted: true };
}
