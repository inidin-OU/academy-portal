/** The worker that copies a shared version into a new artifact: verified bytes first, then publication. */
import { createHash, randomUUID } from "node:crypto";
import type postgres from "postgres";
import type { Sql } from "../../db/client.js";
import type { ObjectStore } from "../../storage/store.js";
import { HttpError, forbidden } from "../../errors.js";
import { creativeActor, creativeEvent, withCreative, type CreativeActor } from "./access.js";
import { requireCreativeAuthor } from "./artifact-access.js";
import { queueCreativeCleanup } from "./maintenance.js";
import { variantSource, type VariantRow } from "./variants.js";
class IntegrityError extends Error {}
class LostLease extends Error {}
/** One durable copy per call; content reads and publication always use current member RLS. */
export async function processCreativeVariant(
  sql: Sql,
  store: ObjectStore,
  onError?: (error: unknown) => void,
): Promise<boolean> {
  const lease = randomUUID();
  const [job] = await sql<VariantRow[]>`update creative_variant_jobs set state='working',
    lease_id=${lease},lease_until=now()+interval '10 minutes',attempts=attempts+1
    where id in(select id from creative_variant_jobs where
      (state='queued' and retry_at<=now()) or (state='working' and lease_until<now())
      order by created_at limit 1 for update skip locked) returning *`;
  if (!job) return false;
  try {
    if (job.attempts > 3 || Date.now() - job.createdAt.getTime() > 3600_000)
      throw new HttpError(409, "expired", "copy expired");
    const [identity] = await sql<{ accountId: string; userId: string | null; tenantId: string | null }[]>`
      select coalesce(m.account_id,u.account_id) as account_id,m.user_id,u.tenant_id
      from creative_members m left join users u on u.id=m.user_id where m.id=${job.memberId}`;
    if (!identity?.accountId) throw forbidden();
    const getActor = () =>
      creativeActor(sql, {
        acc: identity.accountId,
        sub: identity.userId ?? identity.accountId,
        tid: identity.tenantId ?? "",
        ...(identity.userId ? {} : { kind: "account" as const }),
        roles: [],
        name: "",
        email: "",
      });
    const source = await readSources(sql, await getActor(), job);
    // Each source is verified BEFORE writing a destination. Even an expired lease
    // can only write the same immutable bytes, never overwrite a good copy with corruption.
    for (const f of job.files) await copyVariantFile(store, job, f, source[f.sourceId]!);
    const actor = await getActor();
    await publishVariant(sql, actor, job, lease);
  } catch (err) {
    onError?.(err);
    const hard = err instanceof IntegrityError || err instanceof HttpError;
    const code = failureCode(err);
    if (!(err instanceof LostLease)) {
      await sql`update creative_variant_jobs set state=${hard || job.attempts >= 3 ? "failed" : "queued"},
        error_code=${code},retry_at=now()+interval '15 seconds',
        finished_at=case when ${hard || job.attempts >= 3} then now() else null end
        where id=${job.id} and state='working' and lease_id=${lease}`;
    }
    // The job or parent may have disappeared during I/O. Live files and active
    // reservations are protected by the cleanup consumer, including uncertain commits.
    for (const f of job.files) await queueCreativeCleanup(sql, f.objectKey, f.bytes);
  }
  return true;
}

type VariantFile = VariantRow["files"][number];

/** Checks the source version and each source file against the job, as the member who asked; returns object keys. */
async function readSources(sql: Sql, actor: CreativeActor, job: VariantRow) {
  return withCreative(sql, actor, async (tx) => {
    await requireCreativeAuthor(tx, job.spaceId);
    const v = await variantSource(tx, job.spaceId, job.sourceVersionId);
    if (v.sha256 !== job.sourceSha256) throw new IntegrityError();
    const assets: Record<string, string> = {};
    for (const f of job.files) {
      const [asset] = await tx<{ objectKey: string }[]>`select object_key from creative_assets
        where id=${f.sourceId} and state='ready' and sha256=${f.sha256} and bytes=${f.bytes}`;
      if (!asset || !v.manifest.some((m) => m.id === f.sourceId && m.sha256 === f.sha256 && m.bytes === f.bytes))
        throw new IntegrityError();
      assets[f.sourceId] = asset.objectKey;
    }
    return assets;
  });
}

/** Reads one source file in full, checks its size and hash, and writes the copy while the lease still holds. */
async function copyVariantFile(store: ObjectStore, job: VariantRow, f: VariantFile, sourceKey: string) {
  const stream = await store.get(sourceKey);
  if (!stream) throw new IntegrityError();
  const chunks: Buffer[] = [];
  let total = 0;
  const timeout = setTimeout(() => stream.destroy(new Error("copy read timeout")), 60_000);
  timeout.unref();
  try {
    for await (const raw of stream) {
      const chunk = Buffer.from(raw);
      total += chunk.length;
      if (total > f.bytes) throw new IntegrityError();
      chunks.push(chunk);
    }
  } finally {
    clearTimeout(timeout);
    stream.destroy();
  }
  const bytes = Buffer.concat(chunks);
  if (total !== f.bytes || createHash("sha256").update(bytes).digest("hex") !== f.sha256) throw new IntegrityError();
  if (Date.now() > job.leaseUntil!.getTime() - 60_000) throw new LostLease();
  const written = await store.put(f.objectKey, bytes, { maxBytes: f.bytes });
  if (written.bytes !== f.bytes) throw new IntegrityError();
}

/** Publishes the copy as a new artifact if the lease is still this worker's and the source is unchanged. */
async function publishVariant(sql: Sql, actor: CreativeActor, job: VariantRow, lease: string) {
  await withCreative(sql, actor, async (tx) => {
    const { space, memberId } = await requireCreativeAuthor(tx, job.spaceId);
    await tx`select pg_advisory_xact_lock(hashtextextended(${job.spaceId},124))`;
    const [held] = await tx<VariantRow[]>`select * from creative_variant_jobs where id=${job.id} for update`;
    if (!held || held.state !== "working" || held.leaseId !== lease || held.leaseUntil!.getTime() <= Date.now())
      throw new LostLease();
    const v = await variantSource(tx, job.spaceId, job.sourceVersionId);
    if (memberId !== job.memberId || v.sha256 !== job.sourceSha256) throw forbidden();
    await tx`insert into creative_artifacts(id,space_id,owner_id,kind,title,content,source_version_id)
      values(${job.artifactId},${job.spaceId},${memberId},${v.kind},${job.title},${tx.json(v.content as postgres.JSONValue)},${v.id})`;
    for (const f of job.files) {
      await tx`insert into creative_assets(id,artifact_id,uploaded_by,object_key,filename,mime,reserved_bytes)
        values(${f.id},${job.artifactId},${memberId},${f.objectKey},${f.filename},${f.mime},${f.bytes})`;
      await tx`update creative_assets set state='ready',bytes=${f.bytes},sha256=${f.sha256},
        ai_generated=coalesce((select s.ai_generated from creative_assets s where s.id=${f.sourceId}),false) where id=${f.id}`;
    }
    await tx`update creative_variant_jobs set state='done' where id=${job.id}`;
    await creativeEvent(tx, actor, space, "variant.created", job.artifactId);
  });
}

/** The error code a failed copy keeps: integrity, expired, access (other refusals) or storage. */
function failureCode(err: unknown) {
  return err instanceof IntegrityError
    ? "integrity"
    : err instanceof HttpError
      ? err.code === "expired"
        ? "expired"
        : "access"
      : "storage";
}
