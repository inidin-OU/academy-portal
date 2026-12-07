import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { can, permissions, roles, rolesOf, type Role } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

describe("permissions", () => {
  it("grant the same rights in the database as in the API and the web app", async () => {
    const combinations: Role[][] = [...roles.map((r) => [r]), ["trainer", "mentor"], ["mentee", "student"]];
    for (const held of combinations) {
      for (const permission of permissions) {
        const [row] = await ctx.services.sql<{ ok: boolean }[]>`select roles_can(${held}, ${permission}) as ok`;
        expect(row!.ok, `${held.join("+")} / ${permission}`).toBe(can({ roles: held }, permission));
      }
    }
  });

  it("combine roles", () => {
    expect(can({ roles: ["student"] }, "teach")).toBe(false);
    expect(can({ roles: ["trainer"] }, "mentor")).toBe(false);
    expect(can({ roles: ["trainer", "mentor"] }, "mentor")).toBe(true);
    expect(can({ roles: ["org_admin"] }, "manageKeys")).toBe(true);
    expect(can({ roles: ["org_admin"] }, "mentor")).toBe(false);
    // Administrators run the organisation; teaching takes the trainer role.
    expect(can({ roles: ["org_admin"] }, "teach")).toBe(false);
    expect(can({ roles: ["org_admin", "student"] }, "teach")).toBe(false);
    expect(can({ roles: ["org_admin", "trainer"] }, "teach")).toBe(true);
    // Finances belong to accounting, people development to HR; the global administrator holds everything (ADR 0135).
    expect(can({ roles: ["org_admin"] }, "manageFinance")).toBe(false);
    expect(can({ roles: ["org_admin"] }, "manageHr")).toBe(false);
    expect(can({ roles: ["accounting"] }, "manageFinance")).toBe(true);
    expect(can({ roles: ["accounting"] }, "manageOrg")).toBe(false);
    expect(can({ roles: ["hr"] }, "manageHr")).toBe(true);
    expect(can({ roles: ["hr"] }, "manageFinance")).toBe(false);
    for (const p of ["manageOrg", "manageKeys", "manageFinance", "manageHr", "grantRoles"] as const)
      expect(can({ roles: ["global_admin"] }, p)).toBe(true);
    expect(can({ roles: ["global_admin"] }, "teach")).toBe(false);
    expect(rolesOf({ roles: ["trainer", "mentor"] })).toEqual(["trainer", "mentor"]);
    expect(can({}, "learn")).toBe(false);
    expect(can(null, "learn")).toBe(false);
  });

  it("keeps at least one global administrator in every organisation", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const patch = (who: string, roles: Role[]) =>
      ctx.app.inject({ method: "PATCH", url: `/v1/users/${who}`, headers: bearer(owner.token), payload: { roles } });

    expect((await patch(owner.user.id, ["trainer"])).json().error).toBe("last_admin");
    const erase = await ctx.app.inject({
      method: "DELETE",
      url: `/v1/admin/users/${owner.user.id}`,
      headers: bearer(owner.token),
    });
    expect(erase.statusCode).toBe(400); // nobody erases themselves

    // An administrator isn't enough (ADR 0135): it takes a second global administrator.
    expect((await patch(trainer.user.id, ["org_admin", "trainer"])).statusCode).toBe(200);
    expect((await patch(owner.user.id, ["trainer"])).json().error).toBe("last_admin");
    // With a second global administrator, the first may step down; the rule holds at commit, not per row.
    expect((await patch(trainer.user.id, ["global_admin", "trainer"])).statusCode).toBe(200);
    expect((await patch(owner.user.id, ["trainer", "mentor"])).json()).toMatchObject({ changed: true });
    const [row] = await ctx.services.sql<{ roles: Role[] }[]>`select roles from users where id = ${owner.user.id}`;
    expect(row!.roles).toEqual(["trainer", "mentor"]);
  });
});
