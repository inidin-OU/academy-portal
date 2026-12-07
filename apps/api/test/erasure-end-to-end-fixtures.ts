// The erasure tests' fixtures (ADR 0316, 0330): requests, whether the store still holds a key, putting a file,
// and the rows still pointing at a person. erasure-end-to-end*.test.ts are one topic in two files (each builds
// its own app).
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { bearer, type TestContext } from "./helpers.js";

/** The password the tests' platform accounts sign in with. */
export const PASSWORD = "Learning pass phrase 7!";

/** The erasure helpers on a test file's app: `ctx` gives the app once the file's beforeAll made it. */
export function erasureFixtures(ctx: () => TestContext) {
  const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, token: string, payload?: object) =>
    ctx().app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

  /** Whether the store still has anything under a key (a file or a folder). */
  async function stored(key: string): Promise<boolean> {
    try {
      await stat(join(ctx().config.storageDir, key));
      return true;
    } catch {
      return false;
    }
  }

  const put = (key: string, body = "bytes of a person") => ctx().services.store.put(key, body);

  /** Every row of any table that still points at the user or the account, by foreign key. */
  async function rowsPointingAt(userId: string, accountId: string): Promise<Record<string, number>> {
    const refs = await ctx().services.sql<{ tbl: string; col: string; ref: string }[]>`
      select c.conrelid::regclass::text as tbl, a.attname as col, c.confrelid::regclass::text as ref
      from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
      where c.contype = 'f' and c.confrelid in ('users'::regclass, 'accounts'::regclass) and array_length(c.conkey, 1) = 1`;
    const found: Record<string, number> = {};
    for (const r of refs) {
      const id = r.ref === "users" ? userId : accountId;
      const [{ n }] = (await ctx().services.sql.unsafe(`select count(*)::int as n from ${r.tbl} where ${r.col} = $1`, [
        id,
      ])) as unknown as [{ n: number }];
      if (n) found[`${r.tbl}.${r.col}`] = n;
    }
    return found;
  }
  return { call, stored, put, rowsPointingAt };
}
