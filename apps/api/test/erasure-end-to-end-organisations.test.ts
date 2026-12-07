// Erased organisations in the erasure log (ADR 0330): the log and its file, the real disk store, a restore that
// brought one back, the platform job, failed replays and files tried again. Its own file to keep
// erasure-end-to-end.test.ts small; fixtures in erasure-end-to-end-fixtures.ts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addUser, createTestApp, platformJobRunner, runPlatformJob, signup, type TestContext } from "./helpers.js";
import {
  alertFailedReplays,
  REPLAY_REQUESTER,
  replayDueErasures,
  replayErasures,
  type EraseDeps,
} from "../src/compliance/erase.js";
import { decorationKey } from "../src/knowledge/picture-memory.js";
import { STORE_AREAS } from "../src/modules/organisation/erasure.js";
import { deleteErasedFiles } from "../src/compliance/erasure-files.js";
import { parseErasureLog } from "../src/compliance/erasure-log.js";
import { LocalDiskStore, type ObjectStore } from "../src/storage/store.js";
import { SealedStore } from "../src/storage/sealed.js";
import Fastify from "fastify";
import { erasureFixtures } from "./erasure-end-to-end-fixtures.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const { stored, put } = erasureFixtures(() => ctx);

describe("erased organisations in the erasure log (ADR 0330)", () => {
  const sql = () => ctx.services.sql;
  const sent = () => (ctx.services.mailer as unknown as { sent: { to: string; subject: string }[] }).sent;
  /**
   * Left, due and told twice (ADR 0315). The erasure 30 × 24 h after the export ends, as the schedule writes it
   * (organisation/erasure.ts): 30 calendar days in SQL differ by an hour over a change of daylight saving time
   * in the session's zone (ADR 0535).
   */
  const due = (tenantId: string) => sql()`
    with departed as (
      insert into organisation_switch_requests (tenant_id, requested_at, switch_at, transition_until, retrieve_until)
      values (${tenantId}, now() - interval '101 days', now() - interval '100 days',
        now() - interval '100 days' + interval '30 days', now() - interval '100 days' + interval '30 days' + interval '30 days') returning id, retrieve_until
    )
    insert into organisation_erasures (tenant_id, basis, source_id, export_ends_at, erase_at, first_notice_at, last_notice_at)
    select ${tenantId}, 'switch', id, retrieve_until, retrieve_until + interval '720 hours', now() - interval '35 days', now() - interval '8 days' from departed`;
  const commission = (tenantId: string) => sql()<{ id: string }[]>`
    insert into marketplace_commission_invoices (tenant_id, month, number, gross_cents, tax_cents, rate_bps, currency)
    -- fixed clock: any month will do: the row only has to exist
    values (${tenantId}, date_trunc('month', now())::date, ${`C-${randomUUID().slice(0, 8)}`}, 490, 88, 2200, 'eur') returning id`;
  const logFile = async (entries: object[]) => {
    const file = join(await mkdtemp(join(tmpdir(), "erasure-log-")), "erasure-log.jsonl");
    await writeFile(file, entries.map((e) => JSON.stringify(e)).join("\n") + "\n");
    return file;
  };
  const orgEntry = (tenantId: string) => ({
    id: randomUUID(),
    kind: "organisation",
    tenantId,
    userId: null,
    accountId: null,
    erasedAt: new Date(Date.now() - 3600_000).toISOString(),
  });
  const replayRow = (id: string) => sql()<
    {
      kind: string;
      status: string;
      attempts: number;
      error: string | null;
      jobId: string | null;
      ticketId: string | null;
    }[]
  >`
    select kind, status, attempts, error, job_id, ticket_id from erasure_replays where erasure_id = ${id}`;
  const tickets = () => ({ sql: sql(), mailer: ctx.services.mailer, config: ctx.config, log: { warn: () => {} } });

  it("writes the erasure of an organisation to the log and its file, ids only", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    await due(tenantId);
    // Its describer's memory of decorations (ADR 0541) goes with it.
    await ctx.services.redis.sadd(decorationKey(tenantId), "0".repeat(64));
    const done = await runPlatformJob(ctx, platformJobRunner(ctx), "erase_organisation", { tenantId });
    expect(done.status, done.errorDetail ?? "").toBe("done");
    expect(await ctx.services.redis.exists(decorationKey(tenantId))).toBe(0);
    const erasureId = String(done.result!.erasureId);
    const [entry] = await sql()<{ kind: string; tenantId: string; userId: string | null; accountId: string | null }[]>`
      select kind, tenant_id, user_id, account_id from erasure_log where id = ${erasureId}`;
    expect(entry).toEqual({ kind: "organisation", tenantId, userId: null, accountId: null });
    const text = await readFile(ctx.config.erasureLogFile, "utf8");
    expect(parseErasureLog(text).find((e) => e.id === erasureId)).toMatchObject({ kind: "organisation", tenantId });
    expect(text).not.toContain(owner.slug);
    // No organisation entry without its id, nor with a person's.
    await expect(
      sql()`insert into erasure_log (id, kind) values (${randomUUID()}, 'organisation')`,
    ).rejects.toMatchObject({ constraint_name: "erasure_log_ids_check" });
    await expect(
      sql()`insert into erasure_log (id, kind, tenant_id, user_id) values (${randomUUID()}, 'organisation', ${tenantId}, ${randomUUID()})`,
    ).rejects.toMatchObject({ constraint_name: "erasure_log_ids_check" });
  }, 120_000);

  it("erases an organisation's areas of the real disk store, with a real logger", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    await due(tenantId);
    // The real disk store, also inside the sealed one (ADR 0448).
    const store = ctx.services.store;
    expect(store instanceof SealedStore ? store.disk : store).toBeInstanceOf(LocalDiskStore);
    // A file in every area the organisation's data lies in, without a row naming it (ADR 0562 addendum): a new
    // area of the organisation goes here and into STORE_AREAS (organisation/erasure.ts).
    const areas = [
      "videos",
      "presentations",
      "avatars",
      "external-evidence",
      "assignments",
      "translations",
      "scorm",
      "mentoring-files",
      "logos",
      "learning-packages",
      "exports",
      "diagrams",
      "covers",
      "lesson-pictures",
      "slide-design-logos",
      "material-pictures",
      "course-files",
      "live-files",
      "knowledge-pictures",
      "lesson-audio",
      "course-audio",
    ];
    expect([...STORE_AREAS].sort()).toEqual([...areas].sort());
    const keys = areas.map((area) => `${area}/${tenantId}/${randomUUID()}/file.bin`);
    for (const k of keys) await put(k);
    // The platform's own files in these areas, and another organisation's, stay.
    const other = (await signup(ctx.app)).user.tenantId;
    const kept = [
      `course-audio/platform/${randomUUID()}.mp3`,
      `material-pictures/platform/${randomUUID()}.png`,
      `slide-design-logos/${other}/${randomUUID()}.png`,
      `lesson-pictures/${other}/${randomUUID()}/AAAAAAAAAAAAAAAA.png`,
    ];
    for (const k of kept) await put(k);
    // A real pino logger at info: its methods need their own `this`, a copied object throws at the first warning.
    const lines: string[] = [];
    const real = Fastify({ logger: { level: "info", stream: { write: (s: string) => void lines.push(s) } } });
    const log = real.log.child({ job: "erase_organisation" });
    log.warn({ probe: true }, "probe");
    const done = await runPlatformJob(ctx, platformJobRunner(ctx, { log }), "erase_organisation", { tenantId });
    await real.close();
    expect(done.status, done.errorDetail ?? "").toBe("done");
    expect(await sql()`select 1 from tenants where id = ${tenantId}`).toHaveLength(0);
    for (const k of keys) expect(await stored(k), k).toBe(false);
    for (const area of areas) expect(await stored(`${area}/${tenantId}`), area).toBe(false);
    for (const k of kept) expect(await stored(k), k).toBe(true);
    expect(lines.join("")).toContain("probe");
    expect(lines.join("")).not.toContain("store area of an erased organisation not deleted");
  }, 120_000);

  it("erases an organisation a restore brought back, its accounting records kept, without mailing again", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const [invoice] = await commission(tenantId);
    // The restored database has the organisation, but not its schedule.
    const entry = orgEntry(tenantId);
    const deps: EraseDeps = { ...ctx.services, config: ctx.config, erasureLogFile: await logFile([entry]) };
    const before = sent().length;
    expect(await replayErasures(deps)).toEqual({ replayed: 1, failed: [], queued: [] });
    expect(await sql()`select 1 from tenants where id = ${tenantId}`).toHaveLength(0);
    expect(await sql()`select 1 from erasure_log where id = ${entry.id} and kind = 'organisation'`).toHaveLength(1);
    expect(
      await sql()`select 1 from accounting_archive where source = 'marketplace_commission_invoices' and source_id = ${invoice!.id}`,
    ).toHaveLength(1);
    expect(
      sent()
        .slice(before)
        .filter((m) => m.to === owner.user.email),
    ).toEqual([]);
    expect(await replayRow(entry.id)).toEqual([]);
    expect(await replayErasures(deps)).toEqual({ replayed: 0, failed: [], queued: [] });
  }, 120_000);

  it("queues the platform job when the replay can't erase it at once, and the job checks the file", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const entry = orgEntry(tenantId);
    const file = await logFile([entry]);
    // Without the settings the start can't erase an organisation.
    const deps: EraseDeps = { ...ctx.services, erasureLogFile: file };
    const r = await replayErasures(deps);
    expect(r).toEqual({ replayed: 0, failed: [], queued: [entry.id] });
    const [row] = await replayRow(entry.id);
    expect(row).toMatchObject({ kind: "organisation", status: "queued", attempts: 1, error: null });
    const [job] = await sql()<
      { kind: string; payload: Record<string, unknown>; requestedBy: string }[]
    >`select kind, payload, requested_by from platform_jobs where id = ${row!.jobId}`;
    expect(job).toEqual({
      kind: "erase_organisation",
      payload: { tenantId, replay: entry.id },
      requestedBy: REPLAY_REQUESTER,
    });
    // Started again while the job waits: left to the job.
    expect(await replayErasures(deps)).toEqual({ replayed: 0, failed: [], queued: [] });
    await alertFailedReplays(tickets(), r.failed, r.queued);
    expect((await replayRow(entry.id))[0]!.ticketId).not.toBeNull();

    const runner = platformJobRunner(ctx, { config: { ...ctx.config, erasureLogFile: file } });
    // A replay the file doesn't have is refused: the payload alone erases nothing.
    const other = await signup(ctx.app);
    expect(
      await runPlatformJob(ctx, runner, "erase_organisation", { tenantId: other.user.tenantId, replay: randomUUID() }),
    ).toMatchObject({ status: "failed", error: "not_found" });
    expect(
      await runPlatformJob(ctx, runner, "erase_organisation", { tenantId: other.user.tenantId, replay: entry.id }),
    ).toMatchObject({ status: "failed", error: "not_found" });
    expect(await sql()`select 1 from tenants where id = ${other.user.tenantId}`).toHaveLength(1);
    const [done] = await sql()<
      { status: string; result: Record<string, unknown> }[]
    >`select status, result from platform_jobs where id = ${row!.jobId}`;
    expect(done).toMatchObject({ status: "done", result: { erased: true, afterRestore: true, erasureId: entry.id } });
    expect(await sql()`select 1 from tenants where id = ${tenantId}`).toHaveLength(0);
    expect(await replayRow(entry.id)).toEqual([]);
  }, 120_000);

  it("keeps a failed replay for the console, tells the team once and tries it again when due", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    // An own lab node stops the erasure (ADR 0315), as on the first run.
    await sql()`insert into lab_nodes (name, tenant_id, token_hash) values (${`n-${randomUUID().slice(0, 8)}`}, ${tenantId}, ${randomUUID()})`;
    const entry = orgEntry(tenantId);
    const deps: EraseDeps = { ...ctx.services, config: ctx.config, erasureLogFile: await logFile([entry]) };
    const r = await replayErasures(deps);
    expect(r).toEqual({ replayed: 0, failed: [entry.id], queued: [] });
    expect((await replayRow(entry.id))[0]).toMatchObject({ status: "failed", attempts: 1, error: "lab_node" });
    await alertFailedReplays(tickets(), r.failed, r.queued);
    const ticketId = (await replayRow(entry.id))[0]!.ticketId!;
    const [ticket] = await sql()<
      { queue: string; priority: string; subject: string }[]
    >`select queue, priority, subject from support_tickets where id = ${ticketId}`;
    expect(ticket).toMatchObject({
      queue: "platform",
      priority: "urgent",
      subject: "1 erasure could not be run again after a restore",
    });
    // Once per erasure.
    await alertFailedReplays(tickets(), r.failed, r.queued);
    expect((await replayRow(entry.id))[0]!.ticketId).toBe(ticketId);
    // Not due yet; "Retry now" in the console sets it due, the maintenance work runs it.
    expect(await replayDueErasures(deps)).toBeNull();
    await sql()`update erasure_replays set next_try_at = now() where erasure_id = ${entry.id}`;
    expect(await replayDueErasures(deps)).toEqual({ replayed: 0, failed: [entry.id], queued: [] });
    expect((await replayRow(entry.id))[0]).toMatchObject({ status: "failed", attempts: 2 });
    await sql()`delete from lab_nodes where tenant_id = ${tenantId}`;
    await sql()`update erasure_replays set next_try_at = now() where erasure_id = ${entry.id}`;
    expect(await replayDueErasures(deps)).toEqual({ replayed: 1, failed: [], queued: [] });
    expect(await replayRow(entry.id)).toEqual([]);
  }, 120_000);

  it("notes when a file of an erased person was last tried", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const key = `avatars/${owner.user.tenantId}/${learner.user.id}`;
    const [entry] = await sql()<{ id: string }[]>`
      insert into erasure_log (id, kind, tenant_id, user_id) values (${randomUUID()}, 'membership', ${owner.user.tenantId}, ${learner.user.id}) returning id`;
    await sql()`insert into erasure_file_cleanup (object_key, erasure_id) values (${key}, ${entry!.id})`;
    const broken: ObjectStore = Object.assign(Object.create(ctx.services.store) as ObjectStore, {
      deletePrefix: async () => {
        throw new Error("store unavailable");
      },
    });
    await deleteErasedFiles({ sql: sql(), store: broken }, { erasureId: entry!.id });
    const [row] = await sql()<
      { attempts: number; lastTriedAt: Date | null }[]
    >`select attempts, last_tried_at from erasure_file_cleanup where object_key = ${key}`;
    expect(row!.attempts).toBe(1);
    expect(row!.lastTriedAt).not.toBeNull();
    await sql()`update erasure_file_cleanup set retry_at = now() where object_key = ${key}`;
    expect(await deleteErasedFiles({ sql: sql(), store: ctx.services.store }, { erasureId: entry!.id })).toBe(1);
  }, 60_000);
});
