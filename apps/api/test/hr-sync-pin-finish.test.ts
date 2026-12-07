/**
 * Pinning tests for how runHrSync (hr/sync.ts) reads the people and records the end of a run: the test's source with
 * the connection's zone, a source's failure and an ambiguous snapshot as failed runs with their texts and codes, the
 * webhook back-off after a failure, and what a preview and an apply write on the connection.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ProviderError } from "../src/integrations/http.js";
import { hrRunZone, type HrPerson } from "../src/hr/source.js";
import type { ConnectionRow, HrCredentials } from "../src/hr/sync.js";
import { createTestApp, type TestContext } from "./helpers.js";
import { DAY, person, pinOrg } from "./hr-sync-pin-kit.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const AMBIGUOUS = "The HR system returned ambiguous people. No changes were applied.";
/** The connection's bookkeeping columns. */
const connection = async (id: string) =>
  (
    await ctx.services.sql<
      {
        lastRunAt: Date | null;
        lastSuccessAt: Date | null;
        lastSyncDay: string | null;
        confirmedAt: Date | null;
        failureAlertedAt: Date | null;
        hookProcessedSeq: string;
        hookRetryAt: Date | null;
      }[]
    >`select last_run_at, last_success_at, last_sync_day::text, confirmed_at, failure_alerted_at,
      hook_processed_seq, hook_retry_at from hr_connections where id = ${id}`
  )[0]!;

describe("HR sync pins: reading the people", () => {
  it("the test's source gets the connection and its opened credentials, in the connection's zone", async () => {
    const f = await pinOrg(ctx, 1);
    await ctx.services.sql`update hr_connections set sync_time_zone = 'Europe/Berlin' where id = ${f.connectionId}`;
    const seen: { c: ConnectionRow; creds: HrCredentials; zone: string | undefined }[] = [];
    f.deps.source = (c, creds) => ({
      check: async () => "test",
      people: async () => {
        seen.push({ c, creds, zone: hrRunZone.getStore() });
        return structuredClone(f.people);
      },
    });
    expect((await f.preview()).status).toBe("succeeded");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.c).toMatchObject({ id: f.connectionId, kind: "personio", revision: 1 });
    expect(seen[0]!.creds).toEqual({ clientId: "id", clientSecret: "secret" });
    expect(seen[0]!.zone).toBe("Europe/Berlin");
  });

  it("a source's failure is a failed run with its text (at most 500 characters) and code", async () => {
    const f = await pinOrg(ctx, 1);
    const failed = async (thrown: unknown) => {
      f.during = async () => {
        throw thrown;
      };
      const run = await f.preview();
      expect(run.counts).toEqual({});
      return { status: run.status, error: run.error, errorCode: run.errorCode };
    };
    expect(await failed(new Error("x".repeat(600)))).toEqual({
      status: "failed",
      error: "x".repeat(500),
      errorCode: null,
    });
    expect(await failed("offline")).toEqual({
      status: "failed",
      error: "the HR system could not be read",
      errorCode: null,
    });
    expect(await failed(new ProviderError("Fake HR", 401, "no"))).toEqual({
      status: "failed",
      error: "Fake HR did not accept this key",
      errorCode: "integration_key_invalid",
    });
    expect(await failed(new ProviderError("Fake HR", 503, "down"))).toEqual({
      status: "failed",
      error: "Fake HR: down",
      errorCode: "integration_provider",
    });
  });

  it("an ambiguous snapshot fails; the match key follows the connection's matching", async () => {
    const f = await pinOrg(ctx, 2);
    const [a, b] = [f.users[0]!.email, f.users[1]!.email];
    const outcome = async (people: HrPerson[]) => {
      f.people = people;
      const run = await f.preview();
      return run.status === "succeeded" ? "succeeded" : { error: run.error, errorCode: run.errorCode };
    };
    const ambiguous = { error: AMBIGUOUS, errorCode: "hr_incomplete_snapshot" };
    expect(await outcome([person("", a)])).toEqual(ambiguous);
    expect(await outcome([person("p0", a), person("p0", b)])).toEqual(ambiguous);
    expect(await outcome([person("p0", a, { active: "yes" as unknown as boolean })])).toEqual(ambiguous);
    expect(await outcome([person("p0", a), person("p1", a)])).toEqual(ambiguous);
    expect(await outcome([person("p0", null), person("p1", null)])).toBe("succeeded");

    await ctx.services.sql`update hr_connections set match_by = 'employee_number' where id = ${f.connectionId}`;
    const numbered = (id: string, email: string, employeeNumber: string) =>
      person(id, email, { fields: { employeeNumber } });
    expect(await outcome([numbered("p0", a, "1"), numbered("p1", a, "2")])).toBe("succeeded");
    expect(await outcome([numbered("p0", a, "1"), numbered("p1", b, "1")])).toEqual(ambiguous);
  });
});

describe("HR sync pins: the end of a run", () => {
  it("a failed webhook run waits two minutes; a manual one leaves the wait; a success clears it", async () => {
    const f = await pinOrg(ctx, 1);
    await f.confirm();
    await ctx.services.sql`update hr_connections set hook_requested_seq = 1 where id = ${f.connectionId}`;
    f.during = async () => {
      throw new Error("Offline for the test");
    };
    const failed = await f.run({ mode: "apply", trigger: "webhook" });
    expect(failed).toMatchObject({ status: "failed", error: "Offline for the test", errorCode: null });
    const [wait] = await ctx.services.sql`select hook_retry_at > now() + interval '1 minute'
      and hook_retry_at <= now() + interval '2 minutes' as ok from hr_connections where id = ${f.connectionId}`;
    expect(wait!.ok).toBe(true);
    expect(await connection(f.connectionId)).toMatchObject({ hookProcessedSeq: "0" });

    await ctx.services.sql`update hr_connections set hook_retry_at = null where id = ${f.connectionId}`;
    expect((await f.apply()).status).toBe("failed");
    expect((await connection(f.connectionId)).hookRetryAt).toBeNull();

    f.during = null;
    await ctx.services
      .sql`update hr_connections set hook_retry_at = '2026-06-01T11:00:00Z' where id = ${f.connectionId}`;
    expect((await f.run({ mode: "apply", trigger: "webhook" })).status).toBe("succeeded");
    expect(await connection(f.connectionId)).toMatchObject({
      hookProcessedSeq: "1",
      hookRetryAt: null,
      lastSyncDay: DAY,
    });
  });

  it("a preview notes the run; an apply confirms, notes the success and local day, clears the alert", async () => {
    const f = await pinOrg(ctx, 1);
    f.deps.clock = () => new Date("2026-06-01T22:30:00Z"); // June 2 in Berlin.
    await ctx.services.sql`update hr_connections set sync_time_zone = 'Europe/Berlin',
      failure_alerted_at = now() where id = ${f.connectionId}`;
    const preview = await f.preview();
    expect(preview).toMatchObject({ status: "succeeded", error: null, errorCode: null });
    const afterPreview = await connection(f.connectionId);
    expect(afterPreview.lastRunAt).not.toBeNull();
    expect(afterPreview).toMatchObject({ lastSuccessAt: null, lastSyncDay: null, confirmedAt: null });
    expect(afterPreview.failureAlertedAt).not.toBeNull();

    expect((await f.apply(preview.id)).status).toBe("succeeded");
    const afterApply = await connection(f.connectionId);
    expect(afterApply.confirmedAt).not.toBeNull();
    expect(afterApply.lastSuccessAt).not.toBeNull();
    expect(afterApply).toMatchObject({ lastSyncDay: "2026-06-02", failureAlertedAt: null });
  });
});
