/**
 * Pinning tests for how runHrSync (hr/sync.ts) refuses a run: in the first transaction the lock, the administrator,
 * the connection, the webhook, schedule and confirmation conditions, the preview and the run lease, each with its
 * status, code and text; in the second transaction the administrator, the revision and the lease; and the preview
 * check at its two points (before the run and against the people read).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addUser, createTestApp, type TestContext } from "./helpers.js";
import { NOW, STALE, connect, pinOrg, refusal } from "./hr-sync-pin-kit.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const notDue = (message: string) => ({ status: 409, code: "hr_run_not_due", message });
const notConfirmed = (message: string) => ({ status: 409, code: "hr_not_confirmed", message });
const stale = { status: 409, code: "hr_preview_stale", message: STALE };
const LEASE_EXPIRED = "Run lease expired. No unfinished snapshot was applied.";

describe("HR sync pins: refusals before a run", () => {
  it("checks the administrator, the connection, the trigger's conditions, the confirmation, the preview", async () => {
    const f = await pinOrg(ctx, 1, { connection: false });
    const sql = ctx.services.sql;
    const student = f.users[0]!.id;
    const owner = f.org.user.id;
    const apply = { mode: "apply" as const, trigger: "manual" as const };
    expect(await refusal(f.run({ ...apply, actorId: student }))).toEqual({
      status: 403,
      code: "forbidden",
      message: "current administrator permission required",
    });
    expect(await refusal(f.run({ ...apply, actorId: owner }))).toEqual({
      status: 404,
      code: "not_found",
      message: "HR connection not found",
    });

    const id = await connect(ctx, f.tid);
    const webhook = () => refusal(f.run({ mode: "apply", trigger: "webhook" }));
    const schedule = () => refusal(f.run({ mode: "apply", trigger: "schedule" }));
    expect(await webhook()).toEqual(notDue("No pending HR webhook run is due."));
    await sql`update hr_connections set hook_requested_seq = 1, hook_retry_at = '2026-06-01T12:05:00Z'
      where id = ${id}`;
    expect(await webhook()).toEqual(notDue("No pending HR webhook run is due."));
    f.deps.clock = () => new Date("2026-06-01T12:10:00Z");
    expect(await webhook()).toEqual(notConfirmed("confirm a preview first"));
    f.deps.clock = () => NOW;

    await sql`update hr_connections set sync_hour = 13 where id = ${id}`;
    expect(await schedule()).toEqual(notDue("The local daily run is not due."));
    await sql`update hr_connections set sync_hour = 12, last_sync_day = '2026-06-01' where id = ${id}`;
    expect(await schedule()).toEqual(notDue("The local daily run is not due."));
    await sql`update hr_connections set last_sync_day = null, enabled = false where id = ${id}`;
    expect(await schedule()).toEqual(notConfirmed("confirm a preview first"));

    await sql`update hr_connections set confirmed_at = now() where id = ${id}`;
    expect(await schedule()).toEqual(notConfirmed("connection is disabled"));
    f.deps.clock = () => new Date("2026-06-01T12:10:00Z");
    expect(await webhook()).toEqual(notConfirmed("connection is disabled"));
    f.deps.clock = () => NOW;
    // A manual run ignores the switch; a preview id lets an unconfirmed connection through to the preview check.
    expect(await refusal(f.run({ ...apply, previewRunId: randomUUID() }))).toEqual(stale);
    await sql`update hr_connections set confirmed_at = null where id = ${id}`;
    expect(await refusal(f.run({ ...apply, previewRunId: randomUUID() }))).toEqual(stale);
    expect(await refusal(f.run(apply))).toEqual(notConfirmed("confirm a preview first"));
    expect(await sql`select id from hr_runs where tenant_id = ${f.tid}`).toHaveLength(0);
  });

  it("checks the preview before the lease; an expired lease is closed, a live one refuses", async () => {
    const f = await pinOrg(ctx, 1);
    const sql = ctx.services.sql;
    const preview = await f.preview();
    const [other] = await sql<{ id: string }[]>`insert into hr_runs (tenant_id, connection_id, mode, trigger)
      values (${f.tid}, ${f.connectionId}, 'apply', 'webhook') returning id`;
    const running = { status: 409, code: "hr_run_running", message: "a run is already going on" };
    expect(await refusal(f.apply(preview.id))).toEqual(running);
    expect(await refusal(f.apply(randomUUID()))).toEqual(stale);

    await sql`update hr_runs set lease_expires_at = now() - interval '1 minute' where id = ${other!.id}`;
    expect((await f.apply(preview.id)).status).toBe("succeeded");
    const [closed] = await sql`select status, error, error_code, finished_at from hr_runs where id = ${other!.id}`;
    expect(closed).toMatchObject({ status: "failed", error: LEASE_EXPIRED, errorCode: "hr_run_expired" });
    expect(closed!.finishedAt).not.toBeNull();
  });

  it("refuses a stale preview before the run and fails a run whose people no longer match it", async () => {
    const f = await pinOrg(ctx, 1);
    const sql = ctx.services.sql;
    const runs = async () => (await sql`select id from hr_runs where tenant_id = ${f.tid}`).length;
    const old = await f.preview();
    await sql`update hr_runs set finished_at = now() - interval '31 minutes' where id = ${old.id}`;
    const before = await runs();
    expect(await refusal(f.apply(old.id))).toEqual(stale);
    const revised = await f.preview();
    await sql`update hr_connections set revision = revision + 1 where id = ${f.connectionId}`;
    expect(await refusal(f.apply(revised.id))).toEqual(stale);
    expect(await runs()).toBe(before + 1);

    const current = await f.preview();
    f.people[0]!.fields.department = "Sales";
    const failed = await f.apply(current.id);
    expect(failed).toMatchObject({ status: "failed", error: STALE, errorCode: "hr_preview_stale" });
    expect(failed.counts).toEqual({});
    expect(await f.items(failed.id)).toEqual([]);
  });
});

describe("HR sync pins: refusals after the people were read", () => {
  it("checks the administrator, then the revision, then the lease", async () => {
    const f = await pinOrg(ctx, 1);
    const sql = ctx.services.sql;
    const admin = (await addUser(ctx.app, f.org, "org_admin")).user.id;
    const revise = () => sql`update hr_connections set revision = revision + 1 where id = ${f.connectionId}`;
    const expire = () => sql`update hr_runs set lease_expires_at = now() - interval '1 minute'
      where connection_id = ${f.connectionId} and status = 'running'`;
    const failure = async () => {
      const run = await f.preview(admin);
      expect(run.counts).toEqual({});
      return { status: run.status, error: run.error, errorCode: run.errorCode };
    };

    f.during = async () => {
      await expire();
      await revise();
      await sql`update users set roles = '{student}' where id = ${admin}`;
    };
    expect(await failure()).toEqual({
      status: "failed",
      error: "current administrator permission required",
      errorCode: "forbidden",
    });
    await sql`update users set roles = '{org_admin}' where id = ${admin}`;

    f.during = async () => {
      await expire();
      await revise();
    };
    expect(await failure()).toEqual({ status: "failed", error: STALE, errorCode: "hr_preview_stale" });

    f.during = expire;
    expect(await failure()).toEqual({
      status: "failed",
      error: "This run expired. Start a new run.",
      errorCode: "hr_run_expired",
    });
  });
});
