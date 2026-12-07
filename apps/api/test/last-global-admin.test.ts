import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addUser, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

describe("an organisation's last global administrator", () => {
  it("stays when two of them give up the role at the same moment", async () => {
    const owner = await signup(ctx.app);
    const other = await addUser(ctx.app, owner, "global_admin");
    const sql = ctx.services.sql;
    // Both transactions change their row before either commits; the check runs at commit.
    let open!: () => void;
    const bothChanged = new Promise<void>((r) => (open = r));
    let changed = 0;
    const giveUp = (id: string) =>
      sql
        .begin(async (tx) => {
          await tx`update users set roles = '{student}' where id = ${id}`;
          if (++changed === 2) open();
          await bothChanged;
        })
        .then(
          () => "committed",
          (e: Error) => e.message,
        );
    const outcomes = await Promise.all([giveUp(owner.user.id), giveUp(other.user.id)]);
    expect(outcomes.filter((o) => o === "committed")).toHaveLength(1);
    expect(outcomes.find((o) => o !== "committed")).toMatch(/at least one global administrator/);
    const [left] = await sql<
      { n: number }[]
    >`select count(*)::int as n from users where tenant_id = ${owner.user.tenantId} and 'global_admin' = any(roles) and erased_at is null`;
    expect(left!.n).toBe(1);
  });
});
