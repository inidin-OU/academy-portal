import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { bearer, createTestApp, signup, uniqueSlug, type TestContext } from "./helpers.js";
import { MemoryMailer } from "../src/mail/mailer.js";
import { deliverPrivacyRequestMail } from "../src/modules/privacy-requests/delivery.js";
import { loadConfig, type Config } from "../src/config.js";

let ctx: TestContext;
let mailer: MemoryMailer;
let config: Config;
const log = { warn: vi.fn() };
const inbox = "contact-inbox@example.test";
let ip = 1;
const address = (prefix: string) => `${uniqueSlug(prefix)}@example.test`;
const post = (url: string, payload: object, headers: Record<string, string> = {}, remoteAddress = `192.0.2.${ip++}`) =>
  ctx.app.inject({ method: "POST", url, remoteAddress, payload, headers });
const deliver = () => deliverPrivacyRequestMail({ sql: ctx.services.sql, config, mailer, log });

beforeAll(async () => {
  config = { ...loadConfig(), logLevel: "silent", contact: { email: inbox } };
  ctx = await createTestApp(config);
});
afterAll(async () => {
  await ctx.close();
});
beforeEach(async () => {
  await ctx.services.sql`delete from data_requests`;
  mailer = new MemoryMailer();
  log.warn.mockClear();
});

describe("data requests", () => {
  it("has no public form: a data request is made signed in (ADR 0282)", async () => {
    expect(
      (await post("/v1/public/data-request", { name: "Ada", email: address("public"), kind: "access" })).statusCode,
    ).toBe(404);
    expect((await post("/v1/public/data-request/confirm", { token: "x".repeat(43) })).statusCode).toBe(404);
  });

  it("made signed in, counts at once: no confirmation link, the team learns the account", async () => {
    const owner = await signup(ctx.app);
    const email = `owner@${owner.slug}.test`;
    const ask = (payload: object, headers: Record<string, string> = {}) =>
      ctx.app.inject({
        method: "POST",
        url: "/v1/me/data-request",
        headers: { ...bearer(owner.token), ...headers },
        payload,
      });
    const made = await ask({ kind: "portability", details: "Everything, please." }, { "sec-gpc": "1" });
    expect(made.statusCode).toBe(201);
    const { id } = made.json() as { id: string };
    const [saved] = await ctx.services.sql`select * from data_requests where id=${id}`;
    expect(saved).toMatchObject({ email, kind: "portability", gpc: true, accounts: 1, tokenHash: null });
    expect(saved?.confirmedAt).toBeInstanceOf(Date);
    expect(saved?.accountId).toBeTruthy();
    await deliver();
    // No confirmation link: straight to the team, and a receipt to the account's address.
    expect(mailer.sent.map((m) => m.to).sort()).toEqual([email, inbox].sort());
    expect(mailer.last(email)?.text).not.toContain("confirm=");
    expect(mailer.last(email)?.text).toContain("Thank you for your request.");
    expect(mailer.last(inbox)?.text).toContain(`signed in to their account (${saved?.accountId})`);
    expect(mailer.last(inbox)?.text).toContain("Their browser sent Global Privacy Control.");
    // The account's own name and address count, not what a body might claim.
    expect((await ask({ kind: "access", email: "someone@else.test" })).statusCode).toBe(201);
    expect(await ctx.services.sql`select email from data_requests where email='someone@else.test'`).toHaveLength(0);
    expect((await ask({ kind: "kidnapping" })).statusCode).toBe(400);
    expect(
      (await ctx.app.inject({ method: "POST", url: "/v1/me/data-request", payload: { kind: "access" } })).statusCode,
    ).toBe(401);
  });

  it("keeps the rows from the tenant role", async () => {
    const owner = await signup(ctx.app);
    await ctx.app.inject({
      method: "POST",
      url: "/v1/me/data-request",
      headers: bearer(owner.token),
      payload: { kind: "access" },
    });
    await expect(
      ctx.services.sql.begin(async (tx) => {
        await tx`set local role academy_app`;
        await tx`select * from data_requests`;
      }),
    ).rejects.toMatchObject({ code: "42501" });
  });
});
