import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { OrgLabUsage } from "@academy/contracts";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { registerNode } from "../src/labs/nodes.js";
import { labNodes, labPoolStats, rollUpLabStats } from "../src/labs/stats.js";

/** Statistics of the lab nodes (ADR 0189). */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ labs: { ...loadConfig().labs, workers: 0 } }, { nodes: true });
});
afterAll(async () => {
  await ctx?.close();
});

const beat = (token: string, capacity: Record<string, unknown>) =>
  ctx.app.inject({
    method: "POST",
    url: "/v1/lab-nodes/heartbeat",
    headers: bearer(token),
    payload: {
      version: "test",
      languages: ["python"],
      images: [],
      capacity: {
        cpus: 4,
        memTotalMb: 8000,
        memFreeMb: 2000,
        load1: 1.5,
        running: 1,
        slots: 4,
        hosts: true,
        sessions: 2,
        ...capacity,
      },
    },
  });

describe("lab node statistics", () => {
  it("keeps each minute, condenses hours, and shows nodes and pools", async () => {
    const name = `stats-${randomBytes(3).toString("hex")}`;
    const { token, node } = await registerNode(ctx.services.sql, { name, address: null });
    expect(
      (await beat(token, { diskTotalMb: 100_000, diskFreeMb: 10_000, uptimeSeconds: 3 * 86_400 })).statusCode,
    ).toBe(200);
    const [minute] = await ctx.services.sql<
      { sessions: number; diskFreeMb: number }[]
    >`select sessions, disk_free_mb from lab_node_minutes where node_id = ${node.id}`;
    expect(minute).toMatchObject({ sessions: 2, diskFreeMb: 10_000 });
    // A second beat in the same minute stands for it.
    await beat(token, { sessions: 3, diskTotalMb: 100_000, diskFreeMb: 10_000 });
    expect((await ctx.services.sql`select 1 from lab_node_minutes where node_id = ${node.id}`).length).toBe(1);

    // An hour ago: thirty minutes reported, condensed into one hour.
    await ctx.services.sql`
      insert into lab_node_minutes (node_id, minute, cpus, load1, mem_total_mb, mem_free_mb, sessions, running)
      -- fixed clock: an hour back from now, wherever the month starts
      select ${node.id}, date_trunc('hour', now()) - interval '1 hour' + make_interval(mins => g), 4, g / 10.0, 8000, 4000, g % 5, 0 from generate_series(0, 29) g
    `;
    await rollUpLabStats(ctx.services.sql);
    const [hour] = await ctx.services.sql<{ minutes: number; sessionsMax: number; memUsedPctAvg: number }[]>`
      select minutes, sessions_max, mem_used_pct_avg from lab_node_hours where node_id = ${node.id}
    `;
    expect(hour).toMatchObject({ minutes: 30, sessionsMax: 4 });
    expect(Number(hour!.memUsedPctAvg)).toBeCloseTo(50, 1);

    // What an organisation with its own pool reads of its nodes and its month (/v1/admin/lab-usage).
    const mine = (await labNodes(ctx.services.sql)).find((n) => n.id === node.id)!;
    expect(mine).toMatchObject({
      up: true,
      status: "active",
      memUsedPct: 75,
      diskUsedPct: 90,
      sessions: 3,
      pool: null,
    });
    expect(mine.availabilityPct).toBeGreaterThan(0);
    // The hour with four sessions counts for the peak only when it lies in this month (UTC); in a
    // month's first hour it belongs to the last one and the live beat's three stand (ADR 0518).
    const [{ lastHourInMonth }] = (await ctx.services.sql`
      -- fixed clock: the expectation follows the month as the database sees it
      select date_trunc('hour', now()) - interval '1 hour' >= date_trunc('month', now()) as "lastHourInMonth"`) as unknown as [
      { lastHourInMonth: boolean },
    ];
    expect((await labPoolStats(ctx.services.sql, { pool: null })).peakSessions).toBeGreaterThanOrEqual(
      lastHourInMonth ? 4 : 3,
    );
    await ctx.services.sql`update lab_nodes set status = 'removed' where id = ${node.id}`;
  });

  it("shows an organisation's administrators their lab use this month", async () => {
    const owner = await signup(ctx.app);
    const [{ tid }] = (await ctx.services
      .sql`select tenant_id as tid from users where email = ${`owner@${owner.slug}.test`}`) as unknown as [
      { tid: string },
    ];
    await ctx.services.sql`insert into lab_start_refusals (pool, tenant_id) values (null, ${tid}), (null, ${tid})`;
    const usage = (
      await ctx.app.inject({ method: "GET", url: "/v1/admin/lab-usage", headers: bearer(owner.token) })
    ).json() as OrgLabUsage;
    expect(usage.ownPool).toBe(false);
    expect(usage.nodes).toEqual([]);
    expect(usage.usage).toMatchObject({ refusedStarts: 2, learningHours: 0 });
  });
});
