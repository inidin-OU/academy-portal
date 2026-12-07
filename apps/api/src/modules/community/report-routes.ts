/** Reports and mutes. */
import {
  MuteCommunityAuthor,
  ReportCommunityPost,
  ResolveCommunityReport,
  type CommunityReport,
  categoryFits,
  type Locale,
} from "@academy/contracts";
import { closeNotice, fileNotice, giveStatement, noticeNeedsPerson, platformOnly } from "../../notices/notices.js";
import { excerptOf, resolveItem } from "../../notices/items.js";
import { limit } from "../../auth/ratelimit.js";
import { areaFor, visibleAreas } from "../../community/access.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";
import { personActs } from "../../compliance/consents.js";

import type { CommunityContext } from "./context.js";
import { Id, Mute, keptFacts, type AuthorRow, author, authorCols, postOf } from "./shared.js";

// ── Reports and mutes ──
export function postPostsReportRoute(c: CommunityContext) {
  const { app, sql, redis, keyring, authed, actorOf, noticeDeps } = c;
  app.post("/v1/community/posts/:id/report", authed, async (req, reply) => {
    const a = await actorOf(req),
      { id } = Id.parse(req.params),
      body = parseBody(ReportCommunityPost, req.body);
    // A notice's statement of good faith is the person's own: never an agent's (ADR 0354, 0379).
    if (body.goodFaith && !personActs(req.user)) throw noticeNeedsPerson();
    if (!categoryFits(body.ground, body.category))
      throw new HttpError(400, "validation_failed", "the category doesn't fit the ground");
    const { p } = await postOf(sql, a, id);
    if (p.authorId === a.accountId) throw new HttpError(400, "own_message", "you can't report your own post");
    await limit(redis, `community:report:${a.accountId}`, 20, 60 * 60);
    // Only the platform's team sees these (ADR 0351): never a plain report in the area's moderation.
    if (platformOnly(body.category) && !(body.goodFaith && body.reason.length >= 10)) {
      throw new HttpError(
        400,
        "validation_failed",
        "this report needs an explanation of 10 characters or more and the statement of good faith",
      );
    }
    if (body.goodFaith && body.reason.length >= 10) {
      // A notice under Art. 16 DSA (ADR 0332): receipt, decision and its mail; the area's moderators still see it here.
      const item = await resolveItem(sql, "community_post", id);
      const [acc] = await sql<
        { name: string; email: string; locale: Locale | null }[]
      >`select name, email, locale from accounts where id = ${a.accountId}`;
      const filed = await fileNotice(noticeDeps, {
        source: "portal",
        reporter: { accountId: a.accountId, name: acc!.name, email: acc!.email, locale: acc!.locale },
        item: item!,
        ground: body.ground,
        category: body.category,
        explanation: body.reason,
        excerpt: await excerptOf(sql, keyring, item!),
      });
      return reply.status(201).send({ ok: true, ref: filed.ref });
    }
    await sql`insert into community_reports (post_id, reporter_id, reason) values (${id}, ${a.accountId}, ${body.reason})
      on conflict (post_id, reporter_id) do update set reason = excluded.reason, resolved_at = null, outcome = null, created_at = now()`;
    return reply.status(201).send({ ok: true });
  });
}

export function getReportsRoute(c: CommunityContext) {
  const { app, sql, authed, actorOf } = c;
  app.get("/v1/community/reports", authed, async (req): Promise<{ reports: CommunityReport[] }> => {
    const a = await actorOf(req);
    const rows = await sql<
      (AuthorRow & {
        id: string;
        areaId: string;
        areaTitle: string;
        kind: string;
        topicId: string;
        topicTitle: string;
        postId: string;
        body: string;
        reason: string;
        reporter: string | null;
        createdAt: Date;
      })[]
    >`
      select rp.id, v.id as area_id, v.title as area_title, v.kind, t.id as topic_id, t.title as topic_title, p.id as post_id, p.author_id, ${authorCols(sql, "p.author_id")},
        case when p.deleted_at is null then p.body else '' end as body, rp.reason, (select name from accounts where id = rp.reporter_id) as reporter, rp.created_at
      from community_reports rp join community_posts p on p.id = rp.post_id join community_topics t on t.id = p.topic_id
      join (${visibleAreas(sql, a)}) v on v.id = t.area_id
      where rp.resolved_at is null and v.moderates
        -- A notice only the platform's team handles stays out of the moderators' view (ADR 0351).
        and not exists (select 1 from content_notices n where n.id = rp.notice_id and n.category = 'illegal_child_safety')
      order by rp.created_at limit 200`;
    return {
      reports: rows.map((r) => ({
        id: r.id,
        areaId: r.areaId,
        areaTitle: r.areaTitle,
        topicId: r.topicId,
        topicTitle: r.topicTitle,
        postId: r.postId,
        author: author(r, r.kind),
        body: r.body,
        reason: r.reason,
        reporter: r.reporter || "—",
        createdAt: r.createdAt.toISOString(),
      })),
    };
  });
}

export function postReportsResolveRoute(c: CommunityContext) {
  const { app, sql, authed, actorOf, noticeDeps, moderatorSide } = c;
  app.post("/v1/community/reports/:id/resolve", authed, async (req) => {
    const a = await actorOf(req),
      { id } = Id.parse(req.params),
      body = parseBody(ResolveCommunityReport, req.body);
    if (body.outcome === "hidden" && body.facts.length < 10)
      throw new HttpError(
        400,
        "reason_required",
        "say why the post is hidden (at least 10 characters): its author is told",
      );
    const [r] = await sql<{ postId: string }[]>`select post_id from community_reports where id = ${id}`;
    if (!r) throw notFound("report");
    const { p, t, area } = await postOf(sql, a, r.postId);
    if (!area.moderates) throw forbidden();
    const who = await moderatorSide(a, area);
    let statementId: string | null = null;
    if (body.outcome === "hidden") {
      await sql`update community_posts set hidden = true where id = ${r.postId}`;
      const [notice] = await sql<
        { id: string }[]
      >`select notice_id as id from community_reports where post_id = ${r.postId} and notice_id is not null and resolved_at is null order by created_at limit 1`;
      // The author learns what was hidden and why (Art. 17 DSA, ADR 0332).
      statementId = p.authorId
        ? await giveStatement(noticeDeps, {
            accountId: p.authorId,
            userId: null,
            tenantId: who.tenantId,
            decidedBy: who.by,
            actorUserId: a.userId,
            actorAccountId: a.accountId,
            action: "content_hidden",
            itemKind: "community_post",
            itemId: r.postId,
            itemLabel: t.title,
            facts: body.facts,
            ground: body.ground,
            rule: body.rule,
            until: null,
            noticeId: notice?.id ?? null,
            automatedDetection: false,
            automatedDecision: false,
          })
        : null;
    }
    // Its notices are decided with it, as far as these moderators decide them (an organisation's after its deadline are the platform's).
    const open = await sql<{ id: string; tenantId: string | null; handler: string }[]>`
      select id, tenant_id, handler from content_notices where item_kind = 'community_post' and item_id = ${r.postId} and status = 'open'`;
    for (const n of open.filter(
      (n) => who.by === "platform" || (n.handler === "organisation" && n.tenantId === who.tenantId),
    )) {
      await closeNotice(
        noticeDeps,
        { id: n.id, itemKind: "community_post", itemId: r.postId },
        {
          decision: body.outcome === "hidden" ? "restricted" : "no_action",
          facts: body.facts.length >= 10 ? body.facts : keptFacts,
          ground: body.outcome === "hidden" ? body.ground : null,
          rule: body.rule,
          automated: false,
        },
        who.by === "platform"
          ? { by: "platform", accountId: a.accountId }
          : { by: "organisation", tenantId: who.tenantId!, userId: a.userId!, accountId: a.accountId },
        statementId,
      );
    }
    // One decision settles every report of the post.
    await sql`update community_reports set resolved_at = now(), resolved_by = ${a.accountId}, outcome = ${body.outcome} where post_id = ${r.postId} and resolved_at is null`;
    return { ok: true };
  });
}

export function postAreasMutesRoute(c: CommunityContext) {
  const { app, sql, authed, actorOf, noticeDeps, moderatorSide } = c;
  app.post("/v1/community/areas/:id/mutes", authed, async (req, reply) => {
    const a = await actorOf(req),
      { id } = Id.parse(req.params),
      body = parseBody(MuteCommunityAuthor, req.body);
    const area = await areaFor(sql, a, id);
    if (!area.moderates) throw forbidden();
    if (body.accountId === a.accountId) throw new HttpError(400, "community_mute_self", "not yourself");
    const [team] = await sql`select 1 from community_moderators where account_id = ${body.accountId}`;
    if (team) throw new HttpError(409, "community_mute_team", "the platform's community team can't be muted");
    const [m] = await sql<
      { until: Date }[]
    >`insert into community_mutes (area_id, account_id, until, reason, muted_by) values (${id}, ${body.accountId}, now() + make_interval(days => ${body.days}), ${body.reason}, ${a.accountId})
      on conflict (area_id, account_id) do update set until = excluded.until, reason = excluded.reason, muted_by = excluded.muted_by, created_at = now() returning until`;
    // The reason stored with a mute now reaches the person, as a statement of reasons (ADR 0332).
    const who = await moderatorSide(a, area);
    await giveStatement(noticeDeps, {
      accountId: body.accountId,
      userId: null,
      tenantId: who.tenantId,
      decidedBy: who.by,
      actorUserId: a.userId,
      actorAccountId: a.accountId,
      action: "muted",
      itemKind: "community_area",
      itemId: id,
      itemLabel: area.title,
      facts: body.reason,
      ground: "terms",
      rule: body.rule,
      until: m!.until,
      noticeId: null,
      automatedDetection: false,
      automatedDecision: false,
    });
    return reply.status(201).send({ ok: true });
  });
}

export function deleteAreasMutesRoute(c: CommunityContext) {
  const { app, sql, authed, actorOf } = c;
  app.delete("/v1/community/areas/:id/mutes/:accountId", authed, async (req) => {
    const a = await actorOf(req),
      { id, accountId } = Mute.parse(req.params);
    const area = await areaFor(sql, a, id);
    if (!area.moderates) throw forbidden();
    await sql`delete from community_mutes where area_id = ${id} and account_id = ${accountId}`;
    return { ok: true };
  });
}
