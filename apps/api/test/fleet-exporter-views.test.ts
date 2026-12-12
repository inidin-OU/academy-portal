import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "./helpers.js";

/**
 * The ops_* views (migration 0429, ADR 0396) that the role academy_monitor may read, and nothing
 * else. The admin console reads them (its ADR 0001; the exporter left the portal):
 * they answer on a real database, and a lab node's chosen name, a person or an AI connection's error
 * text never shows in them.
 */
let ctx: TestContext;
const sql = () => ctx.services.sql;
const VIEWS = [
  "ops_database",
  "ops_table_sizes",
  "ops_queues",
  "ops_lab_nodes",
  "ops_lab_starts",
  "ops_ai_connections",
  "ops_ai_budget",
  "ops_restore_checks",
  "ops_maintenance",
  "ops_migrations",
  "ops_tls_handshakes",
];

beforeAll(async () => {
  ctx = await createTestApp();
  await sql()`delete from lab_nodes where name = 'frau-mueller-pc'`;
  await sql()`
    insert into lab_nodes (name, token_hash, status, version, last_seen_at)
    values ('frau-mueller-pc', ${`fleet-test-${Date.now()}`}, 'active', '1.4.2', now() - interval '20 seconds')`;
  await sql()`
    insert into ai_connections (name, vendor, account_name, checked_at, check_error)
    values ('Jane Example''s key', 'anthropic', 'Jane Example', now(), 'invalid x-api-key for jane@example.org')`;
}, 60_000);
afterAll(async () => {
  await sql()`delete from lab_nodes where name = 'frau-mueller-pc'`;
  await sql()`delete from ai_connections where name = 'Jane Example''s key'`;
  await ctx.close();
});

describe("ops views for the monitoring (ADR 0396)", () => {
  it("answer, a lab node by an 8-character prefix and an AI connection by its state only", async () => {
    for (const v of VIEWS) await sql().unsafe(`select * from ${v}`);
    const nodes = await sql()<
      { node: string; pool: string; status: string; version: string }[]
    >`select node, pool, status, version from ops_lab_nodes where version = '1.4.2'`;
    expect(nodes).toContainEqual({
      node: expect.stringMatching(/^[0-9a-f]{8}$/),
      pool: "shared",
      status: "active",
      version: "1.4.2",
    });
    const ai = await sql()<
      { vendor: string; scope: string; state: string }[]
    >`select vendor, scope, state from ops_ai_connections`;
    expect(ai).toContainEqual({ vendor: "anthropic", scope: "platform", state: "failing" });
  });

  it("never show a chosen name, a person or an error's words", async () => {
    const text = JSON.stringify(await Promise.all(VIEWS.map((v) => sql().unsafe(`select * from ${v}`))));
    expect(text).not.toMatch(/mueller|Jane|example\.org|x-api-key/i);
  });
});
