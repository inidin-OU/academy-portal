import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createSql } from "../src/db/client.js";
import { eventOf, type OpsEvent } from "../src/http/log-redaction.js";
import { EventRecorder, reportEvents } from "../src/logging/events.js";
import { opsEventDays, sweepOpsEvents } from "../src/retention/ops-events.js";

/**
 * The portal's errors in the console's events store (ADR 0667): batched by kind, counted, a resolved kind new again
 * when it comes back, what doesn't fit dropped, a fatal error noted for after the restart, and only counts after the
 * retention's 90 days. Against the copy of the console's store (test/console-ops-events.sql).
 */
const sql = createSql(process.env.DATABASE_URL ?? "", { max: 1 });
afterAll(() => sql.end());

/** An event of its own kind for this test: its component and message make the fingerprint. */
const event = (msg: string, more: Partial<Parameters<typeof eventOf>[0]> = {}): OpsEvent =>
  eventOf({ component: "portal-api", level: "error", msg, err: new Error(msg), ...more });

const row = async (fingerprint: string) =>
  (
    await sql<{ count: string; state: string; msg: string | null; tenantId: string | null; reducedAt: Date | null }[]>`
      select count::text, state, msg, tenant_id, reduced_at from platform.ops_events where fingerprint = ${fingerprint}`
  )[0];

describe("the error events", () => {
  it("writes a burst of one kind as one row, with its organisations and samples", async () => {
    const recorder = new EventRecorder();
    const tenant = randomUUID();
    const kind = `burst ${randomUUID()}`;
    recorder.attach(sql, () => undefined);
    for (let i = 0; i < 5; i++) recorder.record(event(kind, { tenant, requestId: `req-${i}-0123456789` }));
    await recorder.flush();
    const e = event(kind);
    expect(await row(e.fingerprint)).toMatchObject({ count: "5", state: "new", tenantId: tenant });
    const [samples] = await sql<{ n: number; requests: string[] }[]>`
      select count(*)::int as n, array_agg(request_id) as requests from platform.ops_event_samples where fingerprint = ${e.fingerprint}`;
    expect(samples).toEqual({ n: 1, requests: ["req-4-0123456789"] });
    const [t] = await sql<{ count: string }[]>`
      select count::text from platform.ops_event_tenants where fingerprint = ${e.fingerprint} and tenant_id = ${tenant}`;
    expect(t?.count).toBe("5");
    await recorder.stop();
  });

  it("makes a resolved kind new again when it comes back", async () => {
    const e = event(`back ${randomUUID()}`);
    await reportEvents(sql, [{ ...e, count: 1, tenants: [] }]);
    await sql`update platform.ops_events set state = 'resolved' where fingerprint = ${e.fingerprint}`;
    await reportEvents(sql, [{ ...e, count: 2, tenants: [] }]);
    expect(await row(e.fingerprint)).toMatchObject({ count: "3", state: "new" });
  });

  it("drops what doesn't fit and keeps the rest", async () => {
    const good = event(`fits ${randomUUID()}`);
    const kept = await reportEvents(sql, [
      { ...good, count: 1, tenants: [] },
      { ...good, fingerprint: "not-a-fingerprint", count: 1, tenants: [] },
      { ...good, component: "Has Spaces", count: 1, tenants: [] },
      { ...good, msg: "x".repeat(1001), count: 1, tenants: [] },
      { ...good, tenants: ["not-a-uuid"], count: 1 },
    ]);
    expect(kept).toBe(1);
  });

  it("notes a fatal error at once and writes it with the next batch, also after a restart", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ops-events-"));
    try {
      const fatal = eventOf({
        component: "portal-api",
        level: "fatal",
        msg: `crash ${randomUUID()}`,
        err: new Error("x"),
      });
      new EventRecorder(dir).record(fatal);
      expect(await row(fatal.fingerprint)).toBeUndefined();
      // The next process takes it from the file.
      const next = new EventRecorder(dir);
      next.attach(sql, () => undefined);
      await next.flush();
      expect(await row(fatal.fingerprint)).toMatchObject({ count: "1" });
      await next.stop();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps only the counts of a kind not seen for 90 days", async () => {
    const e = event(`old ${randomUUID()}`, { tenant: randomUUID() });
    await reportEvents(sql, [{ ...e, count: 4, tenants: [] }]);
    await sql`update platform.ops_events set last_seen = now() - interval '91 days' where fingerprint = ${e.fingerprint}`;
    await sql`update platform.ops_event_samples set at = now() - interval '91 days' where fingerprint = ${e.fingerprint}`;
    await sql`update platform.ops_event_tenants set last_seen = now() - interval '91 days' where fingerprint = ${e.fingerprint}`;
    expect(await sweepOpsEvents(sql, opsEventDays(undefined))).toBeGreaterThanOrEqual(1);
    const r = await row(e.fingerprint);
    expect(r).toMatchObject({ count: "4", msg: null, tenantId: null });
    expect(r?.reducedAt).toBeInstanceOf(Date);
    const [left] = await sql<{ n: number }[]>`
      select (select count(*) from platform.ops_event_samples where fingerprint = ${e.fingerprint})
        + (select count(*) from platform.ops_event_tenants where fingerprint = ${e.fingerprint}) as n`;
    expect(Number(left?.n)).toBe(0);
  });
});
