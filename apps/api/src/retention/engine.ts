/** Retention: each organisation's periods, legal holds, the daily purge and the cleanup of stored files. */
import type postgres from "postgres";
import {
  defaultRetention,
  RetentionCategory,
  RetentionConfig,
  type RetentionPreview,
  type RetentionState,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { audit } from "../compliance/audit.js";
import type { ObjectStore } from "../storage/store.js";
import { purgeRecordings } from "../modules/language/routes.js";
import { purgeMinorConversations } from "../policy/retention.js";
import { purgeExpiredLiveRecordings, purgeExpiredLiveTranscripts } from "../modules/live/recording-retention.js";
import { forbidden } from "../errors.js";
import { now } from "../time/clock.js";
import { operationDailyRun, operationDay, operationPeriod } from "../time/operation.js";

/** Rows per purge statement, so each transaction stays short. */
export const BATCH = 200;
type Kind =
  | "training_records"
  | "quiz_attempts"
  | "quiz_sessions"
  | "video_assets"
  | "live_chat_messages"
  | "external_trainings"
  | "ai_usage"
  | "ai_org_outages"
  | "xapi_statements"
  | "package_statements"
  | "package_states";
/** A package state document has no id of its own: its key is the registration, unit and state. */
const stateKey = (tx: Tx): ReturnType<Tx> => tx`(a.registration_id::text || '/' || a.unit_id || '/' || a.state_id)`;
/** Locks the organisation's row: one retention change or run at a time. */
export async function lockTenant(tx: Tx, tenantId: string) {
  await tx`select id from tenants where id = ${tenantId} for update`;
}
/** The organisation's retention settings, or the defaults before it saved any. */
export async function settings(tx: Tx, tenantId: string) {
  const [row] = await tx<
    { config: unknown; revision: number; lastRunAt: Date | null }[]
  >`select * from retention_settings where tenant_id = ${tenantId}`;
  return {
    config: row ? RetentionConfig.parse(row.config) : structuredClone(defaultRetention),
    revision: row?.revision ?? 0,
    lastRunAt: row?.lastRunAt ?? null,
  };
}
async function held(tx: Tx, category: RetentionCategory) {
  const [row] = await tx<{ held: boolean }[]>`select exists(select 1 from retention_holds where released_at is null
    and (category is null or category = ${category})) as held`;
  return row!.held;
}

/** Fixed SQL sources. Preview and execution use exactly the same age and dependency conditions. */
function sources(tx: Tx, category: RetentionCategory, days: number) {
  const cutoff = tx`now() - make_interval(days => ${days})`;
  const source = (
    kind: Kind,
    from: ReturnType<Tx>,
    age: ReturnType<Tx>,
    protect: ReturnType<Tx> = tx`true`,
    id: ReturnType<Tx> = tx`a.id::text`,
  ) => ({
    kind,
    due: tx`select ${id} as id from ${from} where ${age}`,
    eligible: tx`select ${id} as id from ${from} where (${age}) and (${protect})`,
  });
  // Package logs of cmi5, Tin Can and H5P (ADR 0077): the detailed statements and state
  // documents of a registration that is finished (completed, or replaced by a newer one) expire with
  // the usage logs. The registration itself, with its completion, stays as evidence; a registration
  // still open keeps everything, so learners can resume it.
  const finished: ReturnType<Tx> = tx`(r.completed_at is not null or exists(select 1 from package_registrations newer
    where newer.user_id = r.user_id and newer.package_id = r.package_id and newer.created_at > r.created_at))`;
  switch (category) {
    case "records":
      return [
        source(
          "training_records",
          tx`training_records a join training_requirements q on q.id = a.requirement_id`,
          tx`a.status <> 'open' and coalesce(a.completed_at, a.dropped_at, a.opened_at) < ${cutoff}`,
          tx`(a.valid_until is null or a.valid_until < now()) and
        (a.status = 'dropped' or q.archived_at is not null or exists(select 1 from training_records newer
          where newer.requirement_id = a.requirement_id and newer.user_id = a.user_id and newer.status = 'completed'
          and (newer.completed_at, newer.id) > (a.completed_at, a.id)))`,
        ),
      ];
    case "attemptContents":
      return [
        source("quiz_attempts", tx`quiz_attempts a`, tx`a.created_at < ${cutoff} and a.content_purged_at is null`),
        source(
          "quiz_sessions",
          tx`quiz_sessions a`,
          tx`a.started_at < ${cutoff} and a.content_purged_at is null`,
          tx`a.submitted_at < ${cutoff} or a.deadline_at + interval '30 seconds' < ${cutoff}`,
        ),
      ];
    case "recordings":
      return [
        source(
          "video_assets",
          tx`video_assets a`,
          tx`a.created_at < ${cutoff} and exists(select 1 from live_sessions s where s.recording_video_asset_id = a.id and s.status = 'ended' and s.ended_at < ${cutoff})`,
          tx`a.status in ('ready','failed') and a.learning_object_id is null and not in_course_version(a.id)
        and not exists(select 1 from live_sessions s where s.recording_video_asset_id = a.id and (s.status <> 'ended' or s.ended_at >= ${cutoff}))`,
        ),
      ];
    // The companion's conversations are not the organisation's to keep or delete: the person decides (ADR 0138).
    case "chat":
      return [
        source(
          "live_chat_messages",
          tx`live_chat_messages a join live_sessions s on s.id = a.session_id`,
          tx`a.created_at < ${cutoff}`,
          tx`s.status = 'ended' and s.ended_at < ${cutoff}`,
        ),
      ];
    case "externalEvidence":
      return [
        source(
          "external_trainings",
          tx`external_trainings a`,
          tx`a.created_at < ${cutoff}`,
          tx`a.status <> 'submitted' and (a.status = 'rejected' or not a.passed or a.valid_until < ${operationDay()}::date)
        and not exists(select 1 from training_records r where r.evidence_id = a.id)`,
        ),
      ];
    case "usageLogs":
      return [
        source("ai_usage", tx`ai_usage a`, tx`a.created_at < ${cutoff}`),
        // The organisation's own total AI outages go with its AI records (ADR 0551), from a minute's last failure.
        source("ai_org_outages", tx`ai_org_outages a`, tx`a.last_at < ${cutoff}`),
        source("xapi_statements", tx`xapi_statements a`, tx`a.stored_at < ${cutoff}`),
        source(
          "package_statements",
          tx`package_statements a join package_sessions ps on ps.id = a.session_id join package_registrations r on r.id = ps.registration_id`,
          tx`a.stored < ${cutoff}`,
          tx`(ps.terminated_at is not null or ps.abandoned_at is not null) and ${finished}`,
        ),
        source(
          "package_states",
          tx`package_states a join package_registrations r on r.id = a.registration_id`,
          tx`a.updated_at < ${cutoff}`,
          finished,
          stateKey(tx),
        ),
      ];
  }
}

/** Per category, how many due rows a run would remove now and how many are protected (by a hold or a dependency). */
export async function previewCategories(tx: Tx, config: RetentionConfig): Promise<RetentionPreview["categories"]> {
  const out: RetentionPreview["categories"] = [];
  for (const category of RetentionCategory.options) {
    const days = config.days[category],
      hold = await held(tx, category);
    let eligible = 0,
      protectedCount = 0;
    if (days !== null)
      for (const s of sources(tx, category, days)) {
        const [counts] = await tx<{ due: number; ready: number }[]>`select
        (select count(*)::int from (${s.due}) rows) as due,
        (select count(*)::int from (${s.eligible}) rows) as ready`;
        eligible += hold ? 0 : counts!.ready;
        protectedCount += hold ? counts!.due : counts!.due - counts!.ready;
      }
    out.push({ category, days, eligible, protected: protectedCount, held: hold });
  }
  return out;
}

/** Settings, holds (open ones and the latest released), recent runs and files waiting for cleanup. */
export async function state(tx: Tx, tenantId: string): Promise<RetentionState> {
  const current = await settings(tx, tenantId);
  const holds = await tx<
    { id: string; category: RetentionCategory | null; reason: string; createdAt: Date; releasedAt: Date | null }[]
  >`
    select id, category, reason, created_at, released_at from retention_holds
    where released_at is null or id in (select id from retention_holds where released_at is not null order by created_at desc limit 200)
    order by released_at nulls first, created_at desc`;
  const runs = await tx<{ id: string; startedAt: Date; counts: Record<string, number> }[]>`
    select id, started_at, counts from retention_runs order by started_at desc limit 100`;
  const [pending] = await tx<{ n: number }[]>`select count(*)::int as n from retention_file_cleanup`;
  return {
    config: current.config,
    revision: current.revision,
    lastRunAt: current.lastRunAt?.toISOString() ?? null,
    holds: holds.map((h) => ({
      ...h,
      createdAt: h.createdAt.toISOString(),
      releasedAt: h.releasedAt?.toISOString() ?? null,
    })),
    runs: runs.map((run) => ({ ...run, startedAt: run.startedAt.toISOString() })),
    pendingFiles: pending!.n,
  };
}

/** Queues the stored files of deleted videos or external evidence for the file cleanup to remove. */
async function queueFileCleanup(
  tx: Tx,
  kind: "video_assets" | "external_trainings",
  deleted: { id: string; userId?: string }[],
  tenantId: string,
  category: RetentionCategory,
) {
  for (const row of deleted) {
    const key =
      kind === "video_assets"
        ? `videos/${tenantId}/${row.id}`
        : `external-evidence/${tenantId}/${row.userId}/${row.id}`;
    await tx`insert into retention_file_cleanup(object_key, tenant_id, category) values (${key}, ${tenantId}, ${category}) on conflict do nothing`;
  }
}

/** Caller owns the tenant lock. Re-evaluate each dependency in the mutation's statement. */
async function purge(tx: Tx, tenantId: string, config: RetentionConfig) {
  const counts: Record<string, number> = {};
  for (const category of RetentionCategory.options) {
    const days = config.days[category];
    counts[category] = 0;
    if (days === null || (await held(tx, category))) continue;
    for (const s of sources(tx, category, days)) {
      // Stable batches bound transaction length. IDs and table names originate solely in the fixed SQL above.
      const candidates = tx`select id from (${s.eligible}) candidates order by id limit ${BATCH}`;
      if (s.kind === "quiz_attempts" || s.kind === "quiz_sessions") {
        const payloadColumn = s.kind === "quiz_attempts" ? "answers" : "questions";
        const empty = s.kind === "quiz_attempts" ? {} : [];
        const changed =
          await tx`update ${tx(s.kind)} set ${tx(payloadColumn)} = ${tx.json(empty)}, content_purged_at = now()
          where id::text in (${candidates}) returning id`;
        counts[category]! += changed.length;
      } else if (s.kind === "package_states") {
        const deleted =
          await tx`delete from package_states a where ${stateKey(tx)} in (${candidates}) returning registration_id`;
        counts[category]! += deleted.length;
      } else {
        const deleted = await tx<{ id: string; userId?: string }[]>`delete from ${tx(s.kind)}
          where id::text in (${candidates}) returning id${s.kind === "external_trainings" ? tx`, user_id` : tx``}`;
        counts[category]! += deleted.length;
        if (s.kind === "video_assets" || s.kind === "external_trainings")
          await queueFileCleanup(tx, s.kind, deleted, tenantId, category);
      }
    }
  }
  return counts;
}

/**
 * Whether an organisation's scheduled retention run is due at `at`: past 03:00 on the platform's day, and not run
 * on that day yet (ADR 0535, stage 1: the run is the platform's own).
 */
export function retentionDue(lastRunAt: Date | null, at: Date = now()): boolean {
  if (!operationDailyRun(3, at).due) return false;
  return lastRunAt === null || lastRunAt < operationPeriod("day", at).start;
}

/**
 * At most once per day after 03:00, the platform's day and time (ADR 0535, stage 1: the run is the platform's own);
 * overdue runs catch up. Rollback preserves eligibility.
 */
export async function runRetention(sql: Sql, tenantId: string, opts: { manual?: boolean; actorId?: string } = {}) {
  return withTenant(sql, { tenantId, system: true }, async (tx) => {
    await lockTenant(tx, tenantId);
    if (opts.manual) {
      const [person] = await tx`select id from users where id = ${opts.actorId ?? null} and erased_at is null
        and suspended_at is null and not external and roles && array['global_admin', 'org_admin']`;
      if (!person) throw forbidden();
    }
    const current = await settings(tx, tenantId);
    if (!current.config.enabled) return null;
    if (!opts.manual && !retentionDue(current.lastRunAt)) return null;
    const counts = await purge(tx, tenantId, current.config);
    await tx`insert into retention_runs(tenant_id, counts) values (${tenantId}, ${tx.json(counts as postgres.JSONValue)})`;
    await tx`update retention_settings set last_run_at = now() where tenant_id = ${tenantId}`;
    await tx`delete from retention_previews where expires_at < now()`;
    await audit(tx, { tenantId, actorId: opts.actorId ?? null, action: "retention.completed", details: { counts } });
    return counts;
  });
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** Whether a queued file key has the exact shape its category produces, so cleanup never removes anything else. */
export function validCleanupKey(tenantId: string, category: RetentionCategory, key: string) {
  if (!new RegExp(`^${UUID}$`, "i").test(tenantId)) return false;
  return category === "recordings"
    ? new RegExp(`^videos/${tenantId}/${UUID}$`, "i").test(key)
    : category === "externalEvidence" && new RegExp(`^external-evidence/${tenantId}/${UUID}/${UUID}$`, "i").test(key);
}
/** Removes queued files from storage (held categories wait); a failure is retried an hour later. Returns the count. */
export async function cleanupRetentionFiles(sql: Sql, store: ObjectStore, tenantId: string) {
  return withTenant(sql, { tenantId, system: true }, async (tx) => {
    await lockTenant(tx, tenantId);
    if (!(await settings(tx, tenantId)).config.enabled) return 0;
    const rows = await tx<
      { objectKey: string; category: RetentionCategory }[]
    >`select object_key, category from retention_file_cleanup f
      where retry_at <= now() and not exists(select 1 from retention_holds h
        where h.released_at is null and (h.category is null or h.category = f.category))
      order by object_key limit 20 for update skip locked`;
    let removed = 0;
    for (const row of rows) {
      if (await held(tx, row.category)) continue;
      if (!validCleanupKey(tenantId, row.category, row.objectKey)) throw new Error("invalid retention cleanup key");
      try {
        await store.deletePrefix(row.objectKey);
        await tx`delete from retention_file_cleanup where object_key = ${row.objectKey}`;
        removed++;
      } catch {
        await tx`update retention_file_cleanup set attempts = attempts + 1, retry_at = now() + interval '1 hour' where object_key = ${row.objectKey}`;
      }
    }
    return removed;
  });
}
/** The background sweep: the platform's fixed periods first, then each enabled organisation's run and its files. */
export async function sweepRetention(sql: Sql, store: ObjectStore, log: { error(obj: unknown, msg: string): void }) {
  // A learner's own recordings of speaking exercises last 30 days, whatever the organisation keeps (ADR 0204).
  await purgeRecordings(sql).catch((err) => log.error({ err }, "removing old speaking recordings failed"));
  // Minors' private conversations last 90 days (ADR 0217).
  await purgeMinorConversations(sql).catch((err) => log.error({ err }, "removing minors' old conversations failed"));
  // Live session recordings last as long as their participants were told (ADR 0309).
  await purgeExpiredLiveRecordings(sql, store).catch((err) =>
    log.error({ err }, "removing expired live session recordings failed"),
  );
  // And the transcripts of live captions, recorded or not, as long as the same period (ADR 0333).
  await purgeExpiredLiveTranscripts(sql).catch((err) => log.error({ err }, "removing expired live transcripts failed"));
  const tenants = await sql<
    { tenantId: string }[]
  >`select tenant_id from retention_settings where config ->> 'enabled' = 'true' order by tenant_id`;
  for (const { tenantId } of tenants) {
    try {
      await runRetention(sql, tenantId);
      await cleanupRetentionFiles(sql, store, tenantId);
    } catch (err) {
      log.error({ err, tenantId }, "retention sweep failed");
    }
  }
}
