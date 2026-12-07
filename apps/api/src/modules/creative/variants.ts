import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type postgres from "postgres";
import { z } from "zod";
import { CreateCreativeVariant, type CreativeReview, type CreativeVariant } from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import { HttpError, forbidden, notFound, parseBody } from "../../errors.js";
import { creativeActor, creativeEvent, requireCreativeMember, withCreative } from "./access.js";
import { requireCreativeAuthor } from "./artifact-access.js";
export interface VariantFile {
  sourceId: string;
  id: string;
  filename: string;
  mime: string;
  bytes: number;
  sha256: string;
  objectKey: string;
}
export type VariantRow = Omit<CreativeVariant, "createdAt" | "finishedAt" | "artifactId"> & {
  artifactId: string;
  spaceId: string;
  memberId: string;
  requestId: string;
  sourceSha256: string;
  files: VariantFile[];
  createdAt: Date;
  finishedAt: Date | null;
  leaseId: string | null;
  leaseUntil: Date | null;
  attempts: number;
};
export const variantJson = (j: VariantRow): CreativeVariant => ({
  id: j.id,
  title: j.title,
  sourceVersionId: j.sourceVersionId,
  state: j.state,
  artifactId: j.state === "done" ? j.artifactId : null,
  errorCode: j.errorCode,
  createdAt: j.createdAt.toISOString(),
  finishedAt: j.finishedAt?.toISOString() ?? null,
});
export async function variantSource(tx: Tx, spaceId: string, versionId: string) {
  const [v] = await tx<
    {
      id: string;
      kind: string;
      sha256: string;
      content: Record<string, unknown>;
      manifest: CreativeReview["manifest"];
      derive: boolean;
    }[]
  >`
    select id,kind,sha256,content,manifest,creative_version_access(id,'derive') as derive
    from creative_versions where id=${versionId} and creative_version_space(id)=${spaceId}`;
  if (!v) throw notFound("creative version");
  if (!v.derive) throw forbidden();
  if (!["document", "file", "link"].includes(v.kind))
    throw new HttpError(409, "creative_editor_required", "this format cannot be copied yet");
  return v;
}
export async function creativeVariantRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const auth = { preHandler: [app.authenticateAccount] };
  const Space = z.object({ id: z.uuid() }),
    Version = Space.extend({ versionId: z.uuid() }),
    Job = Space.extend({ jobId: z.uuid() });
  app.get("/v1/creative/spaces/:id/variants", auth, async (req, reply) => {
    const { id } = Space.parse(req.params),
      actor = await creativeActor(sql, req.user);
    const variants = await withCreative(sql, actor, async (tx) => {
      await requireCreativeMember(tx, id);
      return (
        await tx<
          VariantRow[]
        >`select * from creative_variant_jobs where space_id=${id} order by (state in ('queued','working')) desc,created_at desc limit 100`
      ).map(variantJson);
    });
    return reply.header("Cache-Control", "private, no-store").send({ variants });
  });
  app.post("/v1/creative/spaces/:id/reviews/:versionId/variants", auth, async (req, reply) => {
    const { id, versionId } = Version.parse(req.params),
      body = parseBody(CreateCreativeVariant, req.body),
      actor = await creativeActor(sql, req.user);
    const result = await withCreative(sql, actor, async (tx) => {
      const { space, memberId } = await requireCreativeAuthor(tx, id);
      await tx`select pg_advisory_xact_lock(hashtextextended(${id},124))`;
      const [prior] = await tx<
        VariantRow[]
      >`select * from creative_variant_jobs where member_id=${memberId} and request_id=${body.requestId}`;
      if (prior) {
        if (prior.sourceVersionId !== versionId || prior.title !== body.title)
          throw new HttpError(409, "creative_conflict", "request ID already used with different content");
        return { variant: variantJson(prior), created: false };
      }
      const v = await variantSource(tx, id, versionId);
      const [quota] = await tx<
        { count: number; bytes: string }[]
      >`select creative_draft_count(${id}) as count,creative_storage_bytes(${id}) as bytes`;
      if (quota!.count >= 100)
        throw new HttpError(409, "creative_limit", "at most 100 drafts and pending copies per person in a space");
      const bytes = v.manifest.reduce((n, f) => n + f.bytes, 0);
      if (v.manifest.length > 200 || bytes > 100 * 1024 ** 2 || Number(quota!.bytes) + bytes > 5 * 1024 ** 3)
        throw new HttpError(409, "creative_storage_limit", "copy exceeds available storage or file limit");
      const artifactId = randomUUID();
      const files: VariantFile[] = v.manifest.map((f) => {
        const assetId = randomUUID();
        return { ...f, sourceId: f.id, id: assetId, objectKey: "creative/" + id + "/" + artifactId + "/" + assetId };
      });
      const [j] = await tx<
        VariantRow[]
      >`insert into creative_variant_jobs(space_id,member_id,request_id,source_version_id,source_sha256,artifact_id,title,files,reserved_bytes)
        values(${id},${memberId},${body.requestId},${versionId},${v.sha256},${artifactId},${body.title},${tx.json(files as unknown as postgres.JSONValue)},${bytes}) returning *`;
      await creativeEvent(tx, actor, space, "variant.queued", j!.id);
      return { variant: variantJson(j!), created: true };
    });
    return reply
      .code(result.created ? 202 : 200)
      .header("Cache-Control", "private, no-store")
      .send({ variant: result.variant });
  });
  app.post("/v1/creative/spaces/:id/variants/:jobId/cancel", auth, async (req, reply) => {
    const { id, jobId } = Job.parse(req.params),
      actor = await creativeActor(sql, req.user);
    const variant = await withCreative(sql, actor, async (tx) => {
      const space = await requireCreativeMember(tx, id);
      const [j] = await tx<VariantRow[]>`select * from creative_variant_jobs where id=${jobId} and space_id=${id}`;
      if (!j) throw notFound("creative copy");
      if (["done", "failed", "cancelled"].includes(j.state)) return variantJson(j);
      const [cancelled] = await tx<
        VariantRow[]
      >`update creative_variant_jobs set state='cancelled' where id=${jobId} and state in ('queued','working') returning *`;
      if (!cancelled) throw new HttpError(409, "creative_conflict", "copy status changed");
      await creativeEvent(tx, actor, space, "variant.cancelled", jobId);
      return variantJson(cancelled);
    });
    return reply.header("Cache-Control", "private, no-store").send({ variant });
  });
}
