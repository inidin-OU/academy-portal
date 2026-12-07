/** What the community routes share: request shapes, rows and their JSON, file types, and the area and topic helpers. */
import { z } from "zod";
import {
  type CommunityArea,
  type CommunityAuthor,
  type CommunityPost,
  type CommunityTopic,
  type CommunityTopicSummary,
  COMMUNITY_FILE_MAX,
  type CommunityFile,
} from "@academy/contracts";
import { assertMayWrite } from "../../notices/measures.js";
import { areaFor, mutedUntil, visibleAreas, type AreaRow, type CommunityActor } from "../../community/access.js";
import { cleanDoc } from "../../community/rich.js";
import type { Sql, Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";

export const Id = z.object({ id: z.uuid() });
export const Mute = z.object({ id: z.uuid(), accountId: z.uuid() });
/** A moderator removing someone else's post: why, and the rule (ADR 0332). */
export const DeleteReason = z.object({
  reason: z.string().trim().max(3000).default(""),
  rule: z.string().trim().max(500).default(""),
});
/** The decision's facts the reporter reads when a post is kept without a word from the moderators. */
export const keptFacts = "The moderators reviewed the post and kept it.";
export const POSTS_SHOWN = 300;

export interface AuthorRow {
  authorId: string | null;
  authorName: string | null;
  authorOrg: string | null;
  authorTeam: boolean;
  authorAvatar: string | null;
  authorAvatarPublic: boolean;
}
export interface TopicRow extends AuthorRow {
  id: string;
  areaId: string;
  title: string;
  pinned: boolean;
  closed: boolean;
  solutionId: string | null;
  posts: number;
  lastPostAt: Date;
  createdAt: Date;
  readAt: Date | null;
  /** Only in the list: the opening post's start and the likes of all posts. */
  excerpt?: string | null;
  likes?: number;
}
/** In the public areas a profile picture shows only where its owner made it public; inside an organisation, class or room it shows. */
export const author = (r: AuthorRow, kind: string): CommunityAuthor => ({
  id: r.authorId,
  name: r.authorName || "—",
  organisation: kind === "general" ? r.authorOrg : null,
  moderator: r.authorTeam,
  avatarUrl: r.authorAvatar && (kind !== "general" || r.authorAvatarPublic) ? `/v1/${r.authorAvatar}` : null,
});
export const topicJson = (t: TopicRow, kind: string): CommunityTopicSummary => ({
  id: t.id,
  areaId: t.areaId,
  title: t.title,
  author: author(t, kind),
  pinned: t.pinned,
  closed: t.closed,
  solved: !!t.solutionId,
  posts: t.posts,
  lastPostAt: t.lastPostAt.toISOString(),
  createdAt: t.createdAt.toISOString(),
  unread: !t.readAt || t.readAt < t.lastPostAt,
  excerpt: t.excerpt ?? null,
  likes: t.likes ?? 0,
});
/**
 * Name, organisation (for organisation accounts) and whether the author is on the platform's community team.
 * The aliases are its own (author_*): `col` names a column of the caller's query, which they must not shadow.
 */
export const authorCols = (tx: Sql | Tx, col: string) => tx`
  (select author_ac.name from accounts author_ac where author_ac.id = ${tx(col)}) as author_name,
  (select author_tn.name from accounts author_ac join tenants author_tn on author_tn.id = author_ac.tenant_id where author_ac.id = ${tx(col)}) as author_org,
  exists (select 1 from community_moderators author_cm where author_cm.account_id = ${tx(col)}) as author_team,
  (select author_u.avatar_key from users author_u where author_u.account_id = ${tx(col)} and author_u.erased_at is null and author_u.avatar_key is not null
    order by author_u.created_at desc limit 1) as author_avatar,
  coalesce((select author_u.avatar_public from users author_u where author_u.account_id = ${tx(col)} and author_u.erased_at is null and author_u.avatar_key is not null
    order by author_u.created_at desc limit 1), false) as author_avatar_public`;

/** What a picture or attachment may be: pictures are checked by their first bytes; other files are always downloads. */
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
export const FILE_TYPES = [
  ...IMAGE_TYPES,
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/zip",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.oasis.opendocument.text",
];
export function sniff(head: Buffer): string | null {
  if (head.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.toString("ascii", 0, 4) === "RIFF" && head.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (head.toString("ascii", 0, 4) === "GIF8") return "image/gif";
  if (head.toString("ascii", 0, 5) === "%PDF-") return "application/pdf";
  return null;
}
export const UploadHeaders = z.object({
  "x-file-name": z.string().min(1).max(1024),
  "x-file-size": z.coerce.number().int().min(1).max(COMMUNITY_FILE_MAX),
  "x-file-type": z.string().max(200).default("application/octet-stream"),
});

export async function areaJson(tx: Sql | Tx, a: CommunityActor, area: AreaRow): Promise<CommunityArea> {
  const [c] = await tx<{ topics: number; unread: number }[]>`
    select count(*)::int as topics,
      count(*) filter (where not exists (select 1 from community_reads r where r.topic_id = t.id and r.account_id = ${a.accountId} and r.read_at >= t.last_post_at))::int as unread
    from community_topics t where t.area_id = ${area.id}`;
  const muted = await mutedUntil(tx, a, area.id);
  return {
    id: area.id,
    kind: area.kind,
    title: area.title,
    description: area.description,
    moderatorsPost: area.moderatorsPost,
    questions: area.questions,
    archived: area.archived,
    classId: area.classId,
    spaceId: area.spaceId,
    topics: c!.topics,
    unread: c!.unread,
    canPost: !area.archived && !muted && (!area.moderatorsPost || area.moderates),
    canModerate: area.moderates,
    mutedUntil: muted?.toISOString() ?? null,
  };
}

export async function topicRow(tx: Sql | Tx, a: CommunityActor, id: string): Promise<{ t: TopicRow; area: AreaRow }> {
  const [t] = await tx<TopicRow[]>`
    select t.*, ${authorCols(tx, "t.author_id")}, (select read_at from community_reads r where r.topic_id = t.id and r.account_id = ${a.accountId}) as read_at
    from community_topics t where t.id = ${id} and t.area_id in (select v.id from (${visibleAreas(tx, a)}) v)`;
  if (!t) throw notFound("topic");
  return { t, area: await areaFor(tx, a, t.areaId) };
}

export async function topicView(tx: Sql | Tx, a: CommunityActor, id: string): Promise<CommunityTopic> {
  const { t, area } = await topicRow(tx, a, id);
  const rows = await tx<
    (AuthorRow & {
      id: string;
      body: string;
      format: "markdown" | "rich";
      doc: unknown | null;
      replyTo: string | null;
      reports: number;
      replyAuthor: string | null;
      replyBody: string | null;
      replyDeleted: boolean | null;
      hidden: boolean;
      editedAt: Date | null;
      deletedAt: Date | null;
      createdAt: Date;
      likes: number;
      liked: boolean;
      total: number;
    })[]
  >`
    select * from (
      select p.id, p.author_id, ${authorCols(tx, "p.author_id")}, p.body, p.format, p.doc, p.reply_to, p.hidden, p.edited_at, p.deleted_at, p.created_at,
        (select count(*)::int from community_reports rp where rp.post_id = p.id and rp.resolved_at is null) as reports,
        (select ac.name from community_posts q left join accounts ac on ac.id = q.author_id where q.id = p.reply_to) as reply_author,
        (select q.body from community_posts q where q.id = p.reply_to and not q.hidden) as reply_body,
        (select q.deleted_at is not null from community_posts q where q.id = p.reply_to) as reply_deleted,
        (select count(*)::int from community_likes l where l.post_id = p.id) as likes,
        exists (select 1 from community_likes l where l.post_id = p.id and l.account_id = ${a.accountId}) as liked,
        count(*) over ()::int as total
      from community_posts p where p.topic_id = ${t.id} order by p.created_at desc limit ${POSTS_SHOWN}
    ) x order by created_at`;
  await tx`insert into community_reads (topic_id, account_id) values (${t.id}, ${a.accountId})
    on conflict (topic_id, account_id) do update set read_at = now()`;
  const fileRows = rows.length
    ? await tx<(CommunityFile & { postId: string })[]>`
    select id, post_id, filename, mime, bytes::int as bytes, image, ai_generated from community_files
    where post_id in ${tx(rows.map((r) => r.id))} and state = 'ready' order by created_at`
    : [];
  const posts: CommunityPost[] = rows.map((p) => {
    const mine = p.authorId === a.accountId,
      deleted = !!p.deletedAt,
      show = !deleted && (!p.hidden || mine || area.moderates);
    return {
      id: p.id,
      author: author(p, area.kind),
      body: show ? p.body : "",
      format: p.format,
      doc: show ? p.doc : null,
      files: show ? fileRows.filter((f) => f.postId === p.id).map(({ postId: _p, ...f }) => f) : [],
      reports: area.moderates ? p.reports : 0,
      replyTo: p.replyTo
        ? {
            id: p.replyTo,
            author: p.replyAuthor || "—",
            excerpt: p.replyDeleted ? "" : (p.replyBody ?? "").slice(0, 240),
          }
        : null,
      likes: p.likes,
      liked: p.liked,
      mine,
      hidden: p.hidden,
      deleted,
      edited: !!p.editedAt,
      solution: p.id === t.solutionId,
      createdAt: p.createdAt.toISOString(),
    };
  });
  return {
    topic: { ...topicJson(t, area.kind), unread: false },
    area: await areaJson(tx, a, area),
    posts,
    truncated: (rows[0]?.total ?? 0) > POSTS_SHOWN,
  };
}

/** Writing checks of an area: not archived, not muted, the topic not closed (moderators may still answer). */
export async function canWrite(tx: Sql | Tx, a: CommunityActor, area: AreaRow, closed = false) {
  if (area.archived) throw new HttpError(409, "community_archived", "this area is archived");
  if (await mutedUntil(tx, a, area.id)) throw new HttpError(403, "community_muted", "you are muted in this area");
  await assertMayWrite(tx, a.accountId);
  if (closed && !area.moderates) throw new HttpError(409, "community_closed", "this topic is closed");
}

/**
 * The text of a post: a checked rich document, or Markdown from older clients. Its files must be
 * this person's uploads to this area, not yet sent with another post; its pictures must be among them.
 */
export async function postText(
  tx: Sql | Tx,
  a: CommunityActor,
  area: AreaRow,
  input: { doc?: unknown; body?: string; files: string[] },
  postId: string | null,
) {
  const files = [...new Set(input.files.map((f) => f.toLowerCase()))];
  let format: "markdown" | "rich" = "markdown",
    body = input.body ?? "",
    doc: unknown = null;
  if (input.doc !== undefined) {
    const clean = cleanDoc(input.doc);
    if (clean.images.some((i) => !files.includes(i)))
      throw new HttpError(400, "community_file_missing", "a picture is not among the post's files");
    [format, body, doc] = ["rich", clean.text, clean.doc];
  } else if (!body.trim()) throw new HttpError(400, "community_empty", "write something first");
  if (files.length) {
    const ok = await tx<
      { id: string }[]
    >`select id from community_files where id in ${tx(files)} and area_id = ${area.id} and uploader_id = ${a.accountId}
      and state = 'ready' and (post_id is null or post_id = ${postId}::uuid)`;
    if (ok.length !== files.length)
      throw new HttpError(400, "community_file_missing", "a file is missing or not yours");
  }
  return { format, body, doc, files };
}

export async function attach(tx: Sql | Tx, postId: string, files: string[]) {
  await tx`delete from community_files where post_id = ${postId} ${files.length ? tx`and id not in ${tx(files)}` : tx``}`;
  if (files.length) await tx`update community_files set post_id = ${postId} where id in ${tx(files)}`;
}

/** A post the person may see, with its topic and area; else not found. */
export const postOf = async (tx: Sql | Tx, a: CommunityActor, id: string) => {
  const [p] = await tx<{ id: string; topicId: string; authorId: string | null; deletedAt: Date | null }[]>`
    select p.id, p.topic_id, p.author_id, p.deleted_at from community_posts p join community_topics t on t.id = p.topic_id
    where p.id = ${id} and t.area_id in (select v.id from (${visibleAreas(tx, a)}) v)`;
  if (!p) throw notFound("post");
  return { p, ...(await topicRow(tx, a, p.topicId)) };
};
