import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import type { AuthResponse } from "@academy/contracts";
import { bearer, createTestApp, type TestContext } from "./helpers.js";
import { hashPassword } from "../src/auth/passwords.js";
import { createAccountToken } from "../src/auth/tokens.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ webUrl: "https://web.example" });
});
afterAll(async () => {
  await ctx.close();
});

const inject = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object, token?: string) =>
  ctx.app.inject({ method, url, ...(payload ? { payload } : {}), ...(token ? { headers: bearer(token) } : {}) });

/**
 * A new member of the platform team as the admin console adds them: a platform account without a
 * password (invited) or with a start password to replace.
 */
async function added(email: string, roles: string[], startPassword?: string) {
  const hash = startPassword ? await hashPassword(startPassword) : null;
  const [a] = await ctx.services.sql<{ id: string }[]>`
    insert into accounts (email, name, password_hash, password_changed_at, password_change_required)
    values (${email}, 'Nele Neu', ${hash}, ${hash ? ctx.services.sql`now()` : null}, ${!!hash})
    returning id`;
  return a!.id;
}

describe("platform accounts made by the console", () => {
  it("sign in after the invitation, or after replacing their start password", async () => {
    const invited = `new-${randomBytes(4).toString("hex")}@platform.test`;
    const id = await added(invited, ["support"]);
    const token = await createAccountToken(ctx.services.sql, ctx.config.cell.id, { accountId: id, purpose: "welcome" });
    const welcomed = await inject("POST", "/v1/accounts/confirm", { token, password: "Own pass phrase 8!" });
    expect(welcomed.statusCode).toBe(200);
    expect((welcomed.json() as AuthResponse).user).toMatchObject({ tenantId: "", roles: [] });

    const started = `start-${randomBytes(4).toString("hex")}@platform.test`;
    await added(started, ["auditor"], "Start pass phrase 7!");
    const first = await inject("POST", "/v1/auth/login", { email: started, password: "Start pass phrase 7!" });
    expect(first.statusCode).toBe(409);
    expect(first.json().link).toMatch(/^\/auth\/reset#token=/);
    const reset = decodeURIComponent((first.json().link as string).split("#token=")[1]!);
    expect(
      (await inject("POST", "/v1/auth/password-reset/confirm", { token: reset, password: "Own pass phrase 8!" }))
        .statusCode,
    ).toBe(200);
    expect(
      (await inject("POST", "/v1/auth/login", { email: started, password: "Own pass phrase 8!" })).statusCode,
    ).toBe(200);
  });
});
