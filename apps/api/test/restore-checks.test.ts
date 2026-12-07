import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "./helpers.js";

/**
 * What stays of the restore check in the portal: the migration of its switch (ADR 0390) and the evidence number
 * of a check (migration 0485). The alarm about failed and missing checks is the console's (ADR 0468).
 */
let ctx: TestContext;
const sql = () => ctx.services.sql;
const DAY = 86_400_000;
const at = (daysAgo: number) => new Date(Date.now() - daysAgo * DAY);

beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  await ctx.close();
});
beforeEach(async () => {
  await sql()`delete from restore_checks`;
  await sql()`delete from platform_settings where key = 'restoreCheck'`;
});

const add = (status: string, daysAgo: number, checks: object[] = []) => sql()<{ id: string }[]>`
  insert into restore_checks (trigger, status, started_at, finished_at, checks)
  values ('timer', ${status}, ${at(daysAgo)}, ${status === "running" ? null : at(daysAgo)}, ${sql().json(checks as never)}) returning id`;

describe("the switch's migration (ADR 0390)", () => {
  const migration = readFileSync(new URL("../migrations/0426_restore_check_switch.sql", import.meta.url), "utf8");

  it("keeps the check on, with the operator's commands, where checks ran; off elsewhere", async () => {
    await sql()`delete from platform_settings where key = 'restoreCheck'`;
    await sql().unsafe(migration);
    expect(await sql()`select 1 from platform_settings where key = 'restoreCheck'`).toHaveLength(0);
    await add("passed", 20);
    await add("failed", 5);
    await sql().unsafe(migration);
    const [row] = await sql()<
      { value: { enabled: boolean; system: string; since: string } }[]
    >`select value from platform_settings where key = 'restoreCheck'`;
    expect(row!.value).toMatchObject({ enabled: true, system: "commands" });
    expect(Math.abs(Date.parse(row!.value.since) - at(20).getTime())).toBeLessThan(1000);
    // A switch set in the console stays as it is.
    await sql()`update platform_settings set value = '{"enabled": false, "system": "borg"}' where key = 'restoreCheck'`;
    await sql().unsafe(migration);
    const [kept] = await sql()<{ value: object }[]>`select value from platform_settings where key = 'restoreCheck'`;
    expect(kept!.value).toEqual({ enabled: false, system: "borg" });
  });
});

describe("the evidence number (migration 0485)", () => {
  const evidence = (id: string) =>
    sql()<
      { year: number; seq: number }[]
    >`select evidence_year as year, evidence_seq as seq from restore_checks where id = ${id}`.then((r) => r[0]!);
  const iso = (s: string) => new Date(s);
  const insert = (startedAt: Date) =>
    sql()<
      { id: string }[]
    >`insert into restore_checks (trigger, started_at) values ('manual', ${startedAt}) returning id`.then(
      (r) => r[0]!.id,
    );

  it("is given on insert, the next of the check's year, and never changes", async () => {
    const a = await insert(iso("2026-03-01T10:00:00Z"));
    const b = await insert(iso("2026-01-02T10:00:00Z"));
    const c = await insert(iso("2027-01-01T00:30:00Z"));
    expect(await evidence(a)).toEqual({ year: 2026, seq: 1 });
    expect(await evidence(b)).toEqual({ year: 2026, seq: 2 });
    expect(await evidence(c)).toEqual({ year: 2027, seq: 1 });
    // An update (the script's result, a ticket) leaves it, even one that tries to change it.
    await sql()`update restore_checks set status = 'passed', finished_at = now(), evidence_seq = 99, evidence_year = 1999 where id = ${a}`;
    expect(await evidence(a)).toEqual({ year: 2026, seq: 1 });
    // A deleted row leaves its neighbours' numbers as they are, and the next takes a new one.
    await sql()`delete from restore_checks where id = ${a}`;
    expect(await evidence(b)).toEqual({ year: 2026, seq: 2 });
    expect(await evidence(await insert(iso("2026-06-01T00:00:00Z")))).toEqual({ year: 2026, seq: 3 });
  });

  it("is never the same for two checks inserted at once", async () => {
    const at = iso("2026-05-05T05:05:05Z");
    const ids = await Promise.all(Array.from({ length: 8 }, () => insert(at)));
    const seqs = await sql()<
      { seq: number }[]
    >`select evidence_seq as seq from restore_checks where id = any(${ids}::uuid[]) order by evidence_seq`;
    expect(seqs.map((s) => s.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("numbers the rows already there in the order the console counted them: started_at, then id", async () => {
    const file = readFileSync(new URL("../migrations/0485_restore_check_evidence_number.sql", import.meta.url), "utf8");
    const backfill = /update restore_checks r set[\s\S]*?;\n/.exec(file)?.[0];
    expect(backfill).toBeTruthy();
    const db = await sql().reserve();
    try {
      // A copy without the trigger and the constraints, standing in for restore_checks before 0485.
      await db`create temp table restore_checks as select id, started_at, evidence_year, evidence_seq from public.restore_checks limit 0`;
      const rows = [
        ["00000000-0000-4000-8000-000000000003", "2025-12-31T23:30:00Z"],
        ["00000000-0000-4000-8000-000000000002", "2026-02-01T08:00:00Z"],
        ["00000000-0000-4000-8000-000000000001", "2026-02-01T08:00:00Z"],
        ["00000000-0000-4000-8000-000000000004", "2026-01-15T08:00:00Z"],
      ] as const;
      for (const [id, startedAt] of rows)
        await db`insert into restore_checks (id, started_at) values (${id}, ${startedAt})`;
      await db.unsafe(backfill!);
      const got = await db<
        { id: string; year: number; seq: number }[]
      >`select id, evidence_year as year, evidence_seq as seq from restore_checks order by evidence_year, evidence_seq`;
      // What the console's row_number() showed until now.
      const before = await db<{ id: string; year: number; seq: number }[]>`
        select id, extract(year from started_at at time zone 'UTC')::int as year,
          (row_number() over (partition by extract(year from started_at at time zone 'UTC') order by started_at, id))::int as seq
        from restore_checks order by year, seq`;
      expect(got).toEqual(before);
      expect(got.map((r) => `${r.year}-${r.seq}:${r.id.slice(-1)}`)).toEqual([
        "2025-1:3",
        "2026-1:4",
        "2026-2:1",
        "2026-3:2",
      ]);
    } finally {
      await db`drop table if exists pg_temp.restore_checks`;
      db.release();
    }
  });
});
