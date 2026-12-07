import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

describe("functions with their owner's rights", () => {
  it("are never executable by PUBLIC: another role on the database can't call them", async () => {
    // Trigger functions can't be called directly; every other security definer function must have
    // PUBLIC's EXECUTE taken away and be granted to the roles that need it (migration 0450).
    const open = await ctx.services.sql<{ fn: string }[]>`
      select p.oid::regprocedure::text as fn
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prosecdef and p.prorettype <> 'trigger'::regtype
        and (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'))
      order by 1
    `;
    expect(open.map((r) => r.fn)).toEqual([]);
  });

  it("still lets the portal's role erase a person's companion data", async () => {
    const [row] = await ctx.services.sql<
      { ok: boolean }[]
    >`select has_function_privilege('academy_app', 'companion_erase(uuid)', 'execute') as ok`;
    expect(row!.ok).toBe(true);
  });
});
