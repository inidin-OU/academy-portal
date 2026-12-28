/** The board: topics and posts, edits, likes, topic changes. */
import { trashForAccount } from "../../trash/trash.js";
import {
  CommunityTopicsQuery,
  CreateCommunityPost,
  CreateCommunityTopic,
  UpdateCommunityPost,
  UpdateCommunityTopic,
  type CommunityBoard,
  type CommunityTopic,
  type CommunityTopicSummary,
} from "@academy/contracts";
import { giveStatement } from "../../notices/notices.js";
import { areaFor, orgAdmin, visibleAreas, type AreaRow, type CommunityActor } from "../../community/access.js";
import { communityTranslator, targetLanguage } from "../../community/translate.js";
import type { Sql, Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";

import type { z } from "zod";
import type { CommunityContext } from "./context.js";
import {
  Id,
  DeleteReason,
  type TopicRow,
  topicJson,
  authorCols,
  areaJson,
  topicRow,
  topicView,
  canWrite,
  postText,
  attach,
  postOf,
} from "./shared.js";
import { warnIgnored } from "../../logging/ignored.js";

// ── The board ──
/** Registers the community board: the areas a person may see, with their latest posts, translated where wanted. */
export function getBoardRoute(c: CommunityContext) {
  const { app, sql, config, keyring, kms, authed, actorOf } = c;
  app.get("/v1/community", authed, async (req): Promise<CommunityBoard> => {
    const a = await actorOf(req);
    const areas = (
      await sql<
        AreaRow[]
      >`select * from (${visibleAreas(sql, a)}) v order by case v.kind when 'general' then 0 when 'organisation' then 1 when 'class' then 2 else 3 end, v.position, v.title`
    ).filter((ar) => !ar.archived || ar.moderates);
    const [s] = a.tenantId
      ? await sql<
          { translate: boolean }[]
        >`select translate from community_org_settings where tenant_id = ${a.tenantId}`
      : [];
    const translator = await communityTranslator(sql, { keyring, kms, config }, a).catch(
      warnIgnored("community.translator", "the board's translator couldn't be set up: posts show untranslated", null),
    );
    const classes = a.userId
      ? await sql<{ id: string; name: string }[]>`
      select c.id, c.name from classes c join class_members cm on cm.class_id = c.id and cm.user_id = ${a.userId} and cm.role = 'teacher'
      where c.archived_at is null and not exists (select 1 from community_areas ar where ar.class_id = c.id) order by c.name`
      : [];
    const moderated = areas.filter((ar) => ar.moderates).map((ar) => ar.id);
    const [r] = moderated.length
      ? await sql<
          { n: number }[]
        >`select count(*)::int as n from community_reports rp join community_posts p on p.id = rp.post_id
      join community_topics t on t.id = p.topic_id where rp.resolved_at is null and t.area_id in ${sql(moderated)}`
      : [{ n: 0 }];
    return {
      areas: await Promise.all(areas.map((ar) => areaJson(sql, a, ar))),
      translate: translator ? await targetLanguage(sql, a) : null,
      manage: { organisation: orgAdmin(a), translate: s?.translate ?? true, classes },
      reports: r!.n,
    };
  });
}

export function getTopicsRoute(c: CommunityContext) {
  const { app, sql, authed, actorOf } = c;
  app.get("/v1/community/topics", authed, async (req): Promise<{ topics: CommunityTopicSummary[] }> => {
    const a = await actorOf(req),
      q = CommunityTopicsQuery.parse(req.query);
    if (q.area) await areaFor(sql, a, q.area);
    const like = q.q ? `%${q.q.replace(/[\\%_]/g, (c) => "\\" + c)}%` : null;
    const rows = await sql<(TopicRow & { kind: string })[]>`
      select t.*, v.kind, ${authorCols(sql, "t.author_id")}, (select read_at from community_reads r where r.topic_id = t.id and r.account_id = ${a.accountId}) as read_at,
        (select left(regexp_replace(p.body, '[[:space:]]+', ' ', 'g'), 240) from community_posts p
          where p.topic_id = t.id and p.deleted_at is null and not p.hidden order by p.created_at limit 1) as excerpt,
        (select count(*)::int from community_likes l join community_posts p on p.id = l.post_id where p.topic_id = t.id and p.deleted_at is null) as likes
      from community_topics t join (${visibleAreas(sql, a)}) v on v.id = t.area_id
      where (not v.archived or v.moderates)
        ${q.area ? sql`and t.area_id = ${q.area}` : sql``}
        ${q.before ? sql`and t.last_post_at < ${q.before}` : sql``}
        ${like ? sql`and (t.title ilike ${like} or exists (select 1 from community_posts p where p.topic_id = t.id and p.deleted_at is null and not p.hidden and p.body ilike ${like}))` : sql``}
      order by ${q.area && !like ? sql`t.pinned desc,` : sql``} t.last_post_at desc limit 50`;
    return { topics: rows.map((t) => topicJson(t, t.kind)) };
  });
}

export function postTopicsRoute(c: CommunityContext) {
  const { app, sql, authed, actorOf, throttle } = c;
  app.post("/v1/community/topics", authed, async (req, reply) => {
    const a = await actorOf(req),
      body = parseBody(CreateCommunityTopic, req.body);
    const result = await sql.begin(async (tx) => {
      const area = await areaFor(tx, a, body.areaId);
      await canWrite(tx, a, area);
      if (area.moderatorsPost && !area.moderates)
        throw new HttpError(403, "community_moderators_post", "only moderators open topics here");
      await throttle(a);
      const text = await postText(tx, a, area, body, null);
      const [t] = await tx<
        { id: string }[]
      >`insert into community_topics (area_id, title, author_id, posts) values (${area.id}, ${body.title}, ${a.accountId}, 1) returning id`;
      const [post] = await tx<{ id: string }[]>`insert into community_posts (topic_id, author_id, body, format, doc)
        values (${t!.id}, ${a.accountId}, ${text.body}, ${text.format}, ${text.doc === null ? null : tx.json(text.doc as never)}) returning id`;
      await attach(tx, post!.id, text.files);
      return topicView(tx, a, t!.id);
    });
    return reply.status(201).send(result);
  });
}

export function getTopicRoute(c: CommunityContext) {
  const { app, sql, authed, actorOf } = c;
  app.get("/v1/community/topics/:id", authed, async (req): Promise<CommunityTopic> => {
    const a = await actorOf(req),
      { id } = Id.parse(req.params);
    return topicView(sql, a, id);
  });
}

export function postTopicsPostsRoute(c: CommunityContext) {
  const { app, sql, authed, actorOf, throttle } = c;
  app.post("/v1/community/topics/:id/posts", authed, async (req, reply) => {
    const a = await actorOf(req),
      { id } = Id.parse(req.params),
      body = parseBody(CreateCommunityPost, req.body);
    const result = await sql.begin(async (tx) => {
      const { t, area } = await topicRow(tx, a, id);
      await canWrite(tx, a, area, t.closed);
      if (body.replyTo) {
        const [r] = await tx`select 1 from community_posts where id = ${body.replyTo} and topic_id = ${t.id}`;
        if (!r) throw notFound("post");
      }
      await throttle(a);
      const text = await postText(tx, a, area, body, null);
      const [post] = await tx<
        { id: string }[]
      >`insert into community_posts (topic_id, author_id, body, format, doc, reply_to)
        values (${t.id}, ${a.accountId}, ${text.body}, ${text.format}, ${text.doc === null ? null : tx.json(text.doc as never)}, ${body.replyTo}) returning id`;
      await attach(tx, post!.id, text.files);
      await tx`update community_topics set posts = posts + 1, last_post_at = now() where id = ${t.id}`;
      return topicView(tx, a, t.id);
    });
    return reply.status(201).send(result);
  });
}

export function patchPostsRoute(c: CommunityContext) {
  const { app, sql, authed, actorOf } = c;
  app.patch("/v1/community/posts/:id", authed, async (req) => {
    const a = await actorOf(req),
      { id } = Id.parse(req.params),
      body = parseBody(UpdateCommunityPost, req.body);
    return sql.begin(async (tx) => {
      const { p, area } = await postOf(tx, a, id);
      if (p.authorId !== a.accountId || p.deletedAt) throw forbidden();
      await canWrite(tx, a, area);
      const text = await postText(tx, a, area, body, id);
      await tx`update community_posts set body = ${text.body}, format = ${text.format}, doc = ${text.doc === null ? null : tx.json(text.doc as never)}, edited_at = now() where id = ${id}`;
      await attach(tx, id, text.files);
      return topicView(tx, a, p.topicId);
    });
  });
}

export function deletePostsRoute(c: CommunityContext) {
  const { app, sql, authed, actorOf, noticeDeps, moderatorSide } = c;
  app.delete("/v1/community/posts/:id", authed, async (req) => {
    const a = await actorOf(req),
      { id } = Id.parse(req.params);
    const { reason, rule } = DeleteReason.parse(req.body ?? {});
    let removed: { authorId: string; topic: string; area: AreaRow } | null = null;
    const view = await sql.begin(async (tx) => {
      const { p, t, area } = await postOf(tx, a, id);
      if (p.authorId !== a.accountId && !area.moderates) throw forbidden();
      // A moderator removing someone else's post says why: its author gets a statement of reasons (ADR 0332).
      if (p.authorId && p.authorId !== a.accountId && !p.deletedAt) {
        if (reason.length < 10)
          throw new HttpError(
            400,
            "reason_required",
            "say why the post is removed (at least 10 characters): its author is told",
          );
        removed = { authorId: p.authorId, topic: t.title, area };
      }
      // The place stays (answers may refer to it). The post goes to the trash of whoever deleted it
      // (ADR 0325): hidden at once, its text and files go when it is deleted for good, after 30 days.
      if (!p.deletedAt) {
        const [post] = await tx<{ body: string }[]>`select body from community_posts where id = ${id}`;
        const title = `${t.title}: ${(post?.body ?? "").replace(/\s+/g, " ").trim()}`.slice(0, 200);
        await trashForAccount(tx, { accountId: a.accountId, kind: "community_post", itemId: id, title });
      }
      await tx`update community_topics set solution_id = null where solution_id = ${id}`;
      return topicView(tx, a, p.topicId);
    });
    if (removed) {
      const r = removed as { authorId: string; topic: string; area: AreaRow },
        who = await moderatorSide(a, r.area);
      await giveStatement(noticeDeps, {
        accountId: r.authorId,
        userId: null,
        tenantId: who.tenantId,
        decidedBy: who.by,
        actorUserId: a.userId,
        actorAccountId: a.accountId,
        action: "content_removed",
        itemKind: "community_post",
        itemId: id,
        itemLabel: r.topic,
        facts: reason,
        ground: "terms",
        rule,
        until: null,
        noticeId: null,
        automatedDetection: false,
        automatedDecision: false,
      });
    }
    return view;
  });
}

export function postPostsLikeRoute(c: CommunityContext) {
  const { app, sql, authed, actorOf } = c;
  app.post("/v1/community/posts/:id/like", authed, async (req) => {
    const a = await actorOf(req),
      { id } = Id.parse(req.params);
    return sql.begin(async (tx) => {
      const { p } = await postOf(tx, a, id);
      if (p.authorId === a.accountId || p.deletedAt)
        throw new HttpError(409, "community_like_own", "not your own or a deleted post");
      const gone = await tx`delete from community_likes where post_id = ${id} and account_id = ${a.accountId}`;
      if (!gone.count) await tx`insert into community_likes (post_id, account_id) values (${id}, ${a.accountId})`;
      return topicView(tx, a, p.topicId);
    });
  });
}

/** Who may change what of a topic: moderators pin, close and move it (only within its audience), the author or a moderator titles it and marks the solution. */
async function assertTopicChange(
  tx: Sql | Tx,
  a: CommunityActor,
  { t, area, body }: { t: TopicRow; area: AreaRow; body: z.output<typeof UpdateCommunityTopic> },
): Promise<void> {
  const own = t.authorId === a.accountId;
  if ((body.pinned !== undefined || body.closed !== undefined || body.areaId !== undefined) && !area.moderates)
    throw forbidden();
  if (body.title !== undefined && !own && !area.moderates) throw forbidden();
  if (body.solutionId !== undefined) {
    if (!area.questions) throw new HttpError(409, "community_not_questions", "this area has no solutions");
    if (!own && !area.moderates) throw forbidden();
    if (body.solutionId) {
      const [s] =
        await tx`select 1 from community_posts where id = ${body.solutionId} and topic_id = ${t.id} and deleted_at is null and not hidden`;
      if (!s) throw notFound("post");
    }
  }
  if (body.areaId && body.areaId !== t.areaId) {
    const target = await areaFor(tx, a, body.areaId);
    if (!target.moderates || target.archived) throw forbidden();
    // Moving never widens who saw it unnoticed: only between areas of the same audience kind.
    if (target.kind !== area.kind || target.tenantId !== area.tenantId)
      throw new HttpError(409, "community_move", "move only between areas of the same audience");
  }
}

export function patchTopicsRoute(c: CommunityContext) {
  const { app, sql, authed, actorOf } = c;
  app.patch("/v1/community/topics/:id", authed, async (req) => {
    const a = await actorOf(req),
      { id } = Id.parse(req.params),
      body = parseBody(UpdateCommunityTopic, req.body);
    return sql.begin(async (tx) => {
      const { t, area } = await topicRow(tx, a, id);
      await assertTopicChange(tx, a, { t, area, body });
      await tx`update community_topics set
        title = ${body.title ?? t.title}, pinned = ${body.pinned ?? t.pinned}, closed = ${body.closed ?? t.closed},
        area_id = ${body.areaId ?? t.areaId}, solution_id = ${body.solutionId === undefined ? t.solutionId : body.solutionId}
        where id = ${t.id}`;
      return topicView(tx, a, t.id);
    });
  });
}
