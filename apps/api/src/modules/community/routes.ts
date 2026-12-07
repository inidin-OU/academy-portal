import { type Readable } from "node:stream";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { type CommunityTranslation, type CommunityLinkPreview } from "@academy/contracts";
import { limit } from "../../auth/ratelimit.js";
import { type RichNode } from "../../community/rich.js";
import { communityTranslator, targetLanguage, translateDoc, translateMarkdownText } from "../../community/translate.js";
import { linksOf, previews } from "../../community/previews.js";
import { deeplFailure } from "../translation/routes.js";
import { HttpError, notFound } from "../../errors.js";

import { openCommunity, type CommunityContext, type CommunityDeps } from "./context.js";
import { Id, postOf } from "./shared.js";
import { postAreasFilesRoute, getFilesRoute } from "./files-routes.js";
import {
  postPostsReportRoute,
  getReportsRoute,
  postReportsResolveRoute,
  postAreasMutesRoute,
  deleteAreasMutesRoute,
} from "./report-routes.js";
import { postAreasRoute, patchAreasRoute, putSettingsRoute, getCreativeRoute } from "./area-routes.js";
import {
  getBoardRoute,
  getTopicsRoute,
  postTopicsRoute,
  getTopicRoute,
  postTopicsPostsRoute,
  patchPostsRoute,
  deletePostsRoute,
  postPostsLikeRoute,
  patchTopicsRoute,
} from "./board-routes.js";

/**
 * The community board (ADR 0082). Every query goes through visibleAreas(): an area someone may not
 * see does not exist for them, in lists, topics, search and reports alike.
 */
export async function communityRoutes(app: FastifyInstance, deps: CommunityDeps) {
  app.addContentTypeParser("application/octet-stream", (_req: FastifyRequest, payload: Readable, done) =>
    done(null, payload),
  );
  const c = openCommunity(app, deps);
  postAreasFilesRoute(c);
  getFilesRoute(c);
  getBoardRoute(c);
  getTopicsRoute(c);
  postTopicsRoute(c);
  getTopicRoute(c);
  postTopicsPostsRoute(c);
  patchPostsRoute(c);
  deletePostsRoute(c);
  postPostsLikeRoute(c);
  patchTopicsRoute(c);
  postPostsTranslateRoute(c);
  getPostsPreviewsRoute(c);
  postPostsReportRoute(c);
  getReportsRoute(c);
  postReportsResolveRoute(c);
  postAreasMutesRoute(c);
  deleteAreasMutesRoute(c);
  postAreasRoute(c);
  patchAreasRoute(c);
  putSettingsRoute(c);
  getCreativeRoute(c);
}

// ── Translation and link previews (ADR 0087) ──
function postPostsTranslateRoute(c: CommunityContext) {
  const { app, sql, redis, config, keyring, kms, authed, actorOf } = c;
  app.post("/v1/community/posts/:id/translate", authed, async (req): Promise<CommunityTranslation> => {
    const a = await actorOf(req),
      { id } = Id.parse(req.params);
    const { p, area } = await postOf(sql, a, id);
    const [post] = await sql<
      { body: string; format: string; doc: unknown | null; hidden: boolean }[]
    >`select body, format, doc, hidden from community_posts where id = ${p.id}`;
    if (p.deletedAt || (post!.hidden && p.authorId !== a.accountId && !area.moderates)) throw notFound("post");
    const deepl = await communityTranslator(sql, { keyring, kms, config }, a);
    if (!deepl) throw new HttpError(403, "community_translate_off", "translating is not offered to you here");
    const lang = await targetLanguage(sql, a);
    const [cached] = await sql<
      { body: string; doc: unknown | null }[]
    >`select body, doc from community_translations where post_id = ${id} and lang = ${lang}`;
    if (cached) return { postId: id, lang, body: cached.body, doc: cached.doc };
    await limit(redis, `community:translate:${a.accountId}`, 60, 60 * 60);
    let body: string,
      doc: unknown = null;
    try {
      if (post!.format === "rich" && post!.doc) {
        doc = await translateDoc(deepl, post!.doc as RichNode, lang);
        body = (await deepl.translate([post!.body], { target: lang }))[0]!.text;
      } else body = await translateMarkdownText(deepl, post!.body, lang);
    } catch (err) {
      deeplFailure(err);
    }
    await sql`insert into community_translations (post_id, lang, body, doc) values (${id}, ${lang}, ${body}, ${doc === null ? null : sql.json(doc as never)})
      on conflict (post_id, lang) do update set body = excluded.body, doc = excluded.doc, created_at = now()`;
    return { postId: id, lang, body, doc };
  });
}

/** Previews only of links in posts the person may see: no open fetching service. */
function getPostsPreviewsRoute(c: CommunityContext) {
  const { app, sql, redis, config, proxies, authed, actorOf } = c;
  app.get("/v1/community/posts/:id/previews", authed, async (req): Promise<{ previews: CommunityLinkPreview[] }> => {
    const a = await actorOf(req),
      { id } = Id.parse(req.params);
    const { p, area } = await postOf(sql, a, id);
    const [post] = await sql<
      { body: string; format: string; doc: unknown | null; hidden: boolean }[]
    >`select body, format, doc, hidden from community_posts where id = ${p.id}`;
    if (p.deletedAt || (post!.hidden && p.authorId !== a.accountId && !area.moderates)) return { previews: [] };
    const urls = linksOf(post!.format, post!.body, post!.doc);
    if (!urls.length) return { previews: [] };
    await limit(redis, `community:previews:${a.accountId}`, 120, 10 * 60);
    return { previews: await previews(sql, urls, config.env === "test", proxies?.area("previews")) };
  });
}
