/** Creative review routes: shared versions, their sharing settings, feedback and the version's files. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  CreateCreativeFeedback,
  isSceneAnchor,
  ShareCreativeVersion,
  type CreativeReview,
  type CreativeReviewSummary,
  type CreativeFeedback,
  type CreativeVersionSharing,
} from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import type { ObjectStore } from "../../storage/store.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";
import { creativeActor, creativeEvent, requireCreativeMember, withCreative } from "./access.js";
const Space = z.object({ id: z.uuid() });
const Version = Space.extend({ versionId: z.uuid() });
type ReviewRow = Omit<CreativeReviewSummary, "createdAt"> & {
  createdAt: Date;
  content: CreativeReview["content"];
  manifest: CreativeReview["manifest"];
};
const summary = ({ content: _c, manifest: _m, createdAt, ...v }: ReviewRow): CreativeReviewSummary => ({
  ...v,
  createdAt: createdAt.toISOString(),
});
async function loadReview(tx: Tx, id: string, versionId: string) {
  const [v] = await tx<ReviewRow[]>`
    select id,artifact_id,number,revision,title,label,kind,sha256,created_at,content,manifest,
      creative_version_owner(id) as mine,creative_version_access(id,'comment') as can_comment,
      creative_version_access(id,'derive') as can_derive
    from creative_versions where id=${versionId} and creative_version_space(id)=${id}
  `;
  if (!v) throw notFound("creative version");
  return v;
}
async function detail(tx: Tx, id: string, versionId: string): Promise<CreativeReview> {
  const v = await loadReview(tx, id, versionId);
  const rows = await tx<(Omit<CreativeFeedback, "createdAt"> & { createdAt: Date })[]>`
    select f.id,f.version_id,creative_member_name(f.author_id) as author_name,
      coalesce(f.author_id=creative_current_member_id(${id}),false) as mine,
      f.body,f.anchor,f.resolved,f.revision,f.created_at,
      (creative_version_access(f.version_id,'comment') and
        (creative_version_owner(f.version_id) or coalesce(f.author_id=creative_current_member_id(${id}),false))) as can_resolve
    from creative_feedback f where f.version_id=${versionId} order by f.created_at,f.id limit 500
  `;
  let sharing: CreativeVersionSharing | null = null;
  if (v.mine) {
    const [settings] = await tx<Omit<CreativeVersionSharing, "members">[]>`
      select revision,space_read,space_comment,space_derive from creative_version_settings where version_id=${versionId}
    `;
    const grants = await tx<{ memberId: string; comment: boolean; derive: boolean; expiresAt: Date | null }[]>`
      select member_id,comment,derive,expires_at from creative_version_grants where version_id=${versionId} order by member_id
    `;
    sharing = { ...settings!, members: grants.map((g) => ({ ...g, expiresAt: g.expiresAt?.toISOString() ?? null })) };
  }
  return {
    version: summary(v),
    content: v.content,
    manifest: v.manifest,
    sharing,
    feedback: rows.map((f) => ({ ...f, createdAt: f.createdAt.toISOString() })),
  };
}
/** What the review route parts share: built once per registration in creativeReviewRoutes. */
type ReviewRoutes = { app: FastifyInstance; sql: Sql; store: ObjectStore; auth: ReturnType<typeof authOptions> };

/** Signed-in accounts only, and no review is cached on the way. */
const authOptions = (app: FastifyInstance) => ({
  preHandler: [
    app.authenticateAccount,
    async (_r: FastifyRequest, p: FastifyReply) => {
      p.header("Cache-Control", "private, no-store");
    },
  ],
});

/** Registers the review routes of a space; the parts below share the options built here. */
export async function creativeReviewRoutes(app: FastifyInstance, { sql, store }: { sql: Sql; store: ObjectStore }) {
  const auth = authOptions(app);
  const ctx: ReviewRoutes = { app, sql, store, auth };
  registerVersionRoutes(ctx);
  registerFeedbackRoutes(ctx);
  registerAssetRoute(ctx);
}

/** The versions shared for review, one version, and its sharing settings. */
function registerVersionRoutes({ app, sql, auth }: ReviewRoutes) {
  app.get("/v1/creative/spaces/:id/reviews", auth, async (req) => {
    const { id } = Space.parse(req.params),
      actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      await requireCreativeMember(tx, id);
      const rows = await tx<ReviewRow[]>`
        select id,artifact_id,number,revision,title,label,kind,sha256,created_at,
          creative_version_owner(id) as mine,creative_version_access(id,'comment') as can_comment,
          creative_version_access(id,'derive') as can_derive
        from creative_versions where id in(select creative_review_ids(${id}))
        order by created_at desc,id limit 200
      `;
      return { versions: rows.map(summary) };
    });
  });
  app.get("/v1/creative/spaces/:id/reviews/:versionId", auth, async (req) => {
    const { id, versionId } = Version.parse(req.params),
      actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, (tx) => detail(tx, id, versionId));
  });
  app.put("/v1/creative/spaces/:id/reviews/:versionId/sharing", auth, async (req) => {
    const { id, versionId } = Version.parse(req.params),
      body = parseBody(ShareCreativeVersion, req.body);
    if (new Set(body.members.map((m) => m.memberId)).size !== body.members.length)
      throw new HttpError(400, "invalid_body", "duplicate recipient");
    if (body.members.some((m) => m.expiresAt && Date.parse(m.expiresAt) <= Date.now()))
      throw new HttpError(400, "invalid_body", "expiry must be in the future");
    const actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      const v = await loadReview(tx, id, versionId);
      if (!v.mine) throw forbidden();
      const [settings] = await tx<
        { revision: number }[]
      >`select revision from creative_version_settings where version_id=${versionId} for update`;
      if (settings?.revision !== body.revision)
        throw new HttpError(409, "creative_conflict", "version sharing has changed");
      for (const g of body.members) {
        const [m] = await tx<
          { role: string }[]
        >`select role from creative_members where id=${g.memberId} and space_id=${id} and status='active'`;
        if (
          !m ||
          !["owner", "trainer", "student", "viewer"].includes(m.role) ||
          (m.role === "viewer" && (g.comment || g.derive))
        )
          throw forbidden();
      }
      await tx`delete from creative_version_grants where version_id=${versionId}`;
      for (const g of body.members)
        await tx`insert into creative_version_grants(version_id,member_id,comment,derive,expires_at)
        values(${versionId},${g.memberId},${g.comment},${g.derive},${g.expiresAt})`;
      await tx`update creative_version_settings set space_read=${body.spaceRead},space_comment=${body.spaceComment},space_derive=${body.spaceDerive} where version_id=${versionId}`;
      const space = await requireCreativeMember(tx, id);
      await creativeEvent(tx, actor, space, "version.sharing", versionId);
      return detail(tx, id, versionId);
    });
  });
}

/** Feedback on a version: writing it, and marking it resolved. */
function registerFeedbackRoutes({ app, sql, auth }: ReviewRoutes) {
  app.post("/v1/creative/spaces/:id/reviews/:versionId/feedback", auth, async (req, reply) => {
    const { id, versionId } = Version.parse(req.params),
      body = parseBody(CreateCreativeFeedback, req.body),
      actor = await creativeActor(sql, req.user);
    const result = await withCreative(sql, actor, async (tx) => {
      // Serialize the per-version limit without acquiring owner-only settings.
      await tx`select pg_advisory_xact_lock(hashtextextended(${versionId},127))`;
      const v = await loadReview(tx, id, versionId);
      if (!v.canComment) throw forbidden();
      const anchor = body.anchor;
      // A place on a saved canvas (ADR 0111), or a region of one of the version's pictures or PDFs.
      if (isSceneAnchor(anchor)) {
        if (v.kind !== "whiteboard")
          throw new HttpError(400, "invalid_body", "a place on the canvas needs a saved canvas");
      } else if (anchor) {
        const f = v.manifest.find((f) => f.id === anchor.assetId);
        if (
          !f ||
          !["image/png", "image/jpeg", "image/webp", "application/pdf"].includes(f.mime) ||
          (f.mime !== "application/pdf" && anchor.page !== 1)
        )
          throw new HttpError(400, "invalid_body", "anchor must reference an image or PDF in this version");
      }
      const [count] = await tx<
        { n: number }[]
      >`select count(*)::int as n from creative_feedback where version_id=${versionId}`;
      if (count!.n >= 500) throw new HttpError(409, "creative_limit", "at most 500 comments per version");
      await tx`insert into creative_feedback(version_id,author_id,body,anchor)
        values(${versionId},creative_current_member_id(${id}),${body.body},${body.anchor ? tx.json(body.anchor) : null})`;
      const space = await requireCreativeMember(tx, id);
      await creativeEvent(tx, actor, space, "version.feedback", versionId);
      return detail(tx, id, versionId);
    });
    return reply.code(201).send(result);
  });
  app.patch("/v1/creative/spaces/:id/reviews/:versionId/feedback/:feedbackId", auth, async (req) => {
    const { id, versionId, feedbackId } = Version.extend({ feedbackId: z.uuid() }).parse(req.params);
    const body = parseBody(z.object({ revision: z.number().int().positive(), resolved: z.boolean() }), req.body),
      actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      const v = await loadReview(tx, id, versionId);
      if (!v.canComment) throw forbidden();
      const [f] = await tx<
        { revision: number; mine: boolean }[]
      >`select revision,coalesce(author_id=creative_current_member_id(${id}),false) as mine
        from creative_feedback where id=${feedbackId} and version_id=${versionId}`;
      if (!f) throw notFound("creative feedback");
      if (!v.mine && !f.mine) throw forbidden();
      const updated = await tx`update creative_feedback set resolved=${body.resolved}
        where id=${feedbackId} and version_id=${versionId} and revision=${body.revision} returning id`;
      if (!updated.length) throw new HttpError(409, "creative_conflict", "feedback has changed");
      const space = await requireCreativeMember(tx, id);
      await creativeEvent(tx, actor, space, "version.feedback", versionId);
      return detail(tx, id, versionId);
    });
  });
}

/** One file of a version, as a download. */
function registerAssetRoute({ app, sql, store, auth }: ReviewRoutes) {
  app.get("/v1/creative/spaces/:id/reviews/:versionId/assets/:assetId", auth, async (req, reply) => {
    const { id, versionId, assetId } = Version.extend({ assetId: z.uuid() }).parse(req.params),
      actor = await creativeActor(sql, req.user);
    const asset = await withCreative(sql, actor, async (tx) => {
      const v = await loadReview(tx, id, versionId),
        f = v.manifest.find((f) => f.id === assetId);
      if (!f) throw notFound("creative version asset");
      const [a] = await tx<{ objectKey: string; filename: string; mime: string; bytes: number }[]>`
        select object_key,filename,mime,bytes from creative_assets where id=${assetId} and artifact_id=${v.artifactId}
          and state='ready' and sha256=${f.sha256} and bytes=${f.bytes}
      `;
      if (!a) throw notFound("creative version asset");
      return a;
    });
    const stream = await store.get(asset.objectKey);
    if (!stream) throw notFound("creative version asset");
    return reply
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Security-Policy", "default-src 'none'; sandbox")
      .header(
        "Content-Disposition",
        "attachment; filename=\"download\"; filename*=UTF-8''" + encodeURIComponent(asset.filename),
      )
      .header("Content-Length", asset.bytes)
      .type(asset.mime)
      .send(stream);
  });
}
