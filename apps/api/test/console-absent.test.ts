import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createSql, type Sql, type Tx } from "../src/db/client.js";
import { consoleHas, consoleTickets } from "../src/db/console-schema.js";
import { loadChains } from "../src/ai/chains.js";
import { KnowledgeProviders } from "../src/commons/providers.js";
import { eraseAccountContent } from "../src/compliance/erasure-files.js";
import { liveApproved } from "../src/policy/live-providers.js";

/**
 * A database without the admin console's schema `platform`: a Docker installation before the console is
 * installed beside it (docs/install.md, "With Docker"). What names the console's tables answers as if nothing
 * were set up there instead of failing. Each case runs in a transaction that renames the schema and is rolled
 * back, so the test database keeps it.
 */
const sql = createSql(process.env.DATABASE_URL!, { max: 1 });
afterAll(async () => {
  await sql.end();
});

class RolledBack extends Error {}

/** Runs fn with the schema platform gone, then puts everything back. */
async function withoutConsole(fn: (tx: Tx) => Promise<void>): Promise<void> {
  await sql
    .begin(async (tx) => {
      await tx`alter schema platform rename to platform_away`;
      await fn(tx);
      throw new RolledBack();
    })
    .catch((err: unknown) => {
      if (!(err instanceof RolledBack)) throw err;
    });
}

const asSql = (tx: Tx) => tx as unknown as Sql;

describe("without the admin console's schema", () => {
  it("knows the console's tables are there on a database that has it", async () => {
    expect(await consoleHas(sql, "ai_models")).toBe(true);
    expect(await consoleHas(sql, "no_such_table")).toBe(false);
    expect(await consoleTickets(sql)).toBe(true);
  });

  it("finds no table of the console and nothing of its tickets to erase", async () => {
    await withoutConsole(async (tx) => {
      expect(await consoleHas(tx, "ai_models")).toBe(false);
      expect(await consoleTickets(tx)).toBe(false);
    });
  });

  it("stops an erasure where the portal still keeps tickets that only the console can erase", async () => {
    await withoutConsole(async (tx) => {
      await tx`create table if not exists public.support_tickets (id uuid primary key)`;
      await tx`insert into public.support_tickets (id) values (${randomUUID()})`;
      await expect(consoleTickets(tx)).rejects.toThrow(/no admin console/);
    });
  });

  it("approves no live mode of the platform's, sets up no platform AI and lists no platform knowledge provider", async () => {
    await withoutConsole(async (tx) => {
      expect(await liveApproved(asSql(tx), null, "openai", "live_conversation")).toBe(false);
      expect(await loadChains(asSql(tx), null as never, null)).toEqual({ enabled: false, byPurpose: {} });
      const providers = new KnowledgeProviders({ sql: asSql(tx), kms: null as never, keyring: null as never });
      expect(await providers.list(null)).toEqual([]);
      expect(await providers.search(null, "photosynthesis", "en")).toEqual([]);
    });
  });

  it("erases an account's content without calling the console's ticket function", async () => {
    await withoutConsole(async (tx) => {
      expect(await eraseAccountContent(tx, randomUUID())).toEqual([]);
    });
  });
});
