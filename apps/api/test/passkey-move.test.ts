import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Passkeys } from "../src/auth/passkeys.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * Passkeys across a move to another domain (ADR 0501): the old relying party's related origins (the
 * old host's /.well-known/webauthn) from the configuration only, the relying party each ceremony asks
 * for, and the notice for people whose passkeys are all old and who have no authenticator app.
 */
const NEW = "portal.new.example";
const OLD = "portal.old.example";
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({
    webUrl: `https://${NEW}`,
    passkeys: { rpId: NEW, origins: [`https://${NEW}`], legacyRpId: OLD },
  });
}, 60_000);
afterAll(() => ctx.close());

const sql = () => ctx.services.sql;
async function person() {
  const org = await signup(ctx.app);
  const [a] = await sql()<{ id: string; email: string }[]>`
    select a.id, a.email from accounts a join users u on u.account_id = a.id where u.id = ${org.user.id}`;
  return { token: org.token, accountId: a!.id, email: a!.email };
}
const addPasskey = (accountId: string, rpId: string | null) =>
  sql()`insert into passkeys (account_id, credential_id, public_key, counter, transports, name, backed_up, rp_id)
    values (${accountId}, ${randomBytes(16).toString("base64url")}, ${Buffer.from("key")}, 0, ${["internal"]}, 'Laptop', false, ${rpId})`;
const notice = async (token: string) =>
  (await ctx.app.inject({ method: "GET", url: "/v1/me/passkeys/move", headers: bearer(token) })).json().notice;
const signInRp = async (payload: object) => {
  const res = await ctx.app.inject({ method: "POST", url: "/v1/auth/passkey/options", payload });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().options.rpId as string;
};

describe("passkeys across a move", () => {
  it("serve the web app's origins for the old relying party, the same to everyone", async () => {
    const res = await ctx.app.inject({
      method: "GET",
      url: "/v1/auth/passkey/related-origins",
      headers: { host: "evil.example", origin: "https://evil.example" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ origins: [`https://${NEW}`] });
    expect(res.headers["cache-control"]).toBe("public, max-age=3600");
    // Nothing of the request widens it.
    const more = await ctx.app.inject({
      method: "GET",
      url: "/v1/auth/passkey/related-origins?origins=https://evil.example",
    });
    expect(more.json()).toEqual({ origins: [`https://${NEW}`] });
  });

  it("tell a person with only old passkeys and no authenticator app, until they add a new one or the app", async () => {
    const p = await person();
    expect(await notice(p.token)).toBe(false);
    await addPasskey(p.accountId, null);
    await addPasskey(p.accountId, OLD);
    expect(await notice(p.token)).toBe(true);
    await sql()`update accounts set totp_secret = ${Buffer.from("secret")}, totp_enabled_at = now() where id = ${p.accountId}`;
    expect(await notice(p.token)).toBe(false);
    await sql()`update accounts set totp_secret = null, totp_enabled_at = null where id = ${p.accountId}`;
    await addPasskey(p.accountId, NEW);
    expect(await notice(p.token)).toBe(false);
    expect((await ctx.app.inject({ method: "GET", url: "/v1/me/passkeys/move" })).statusCode).toBe(401);
  });

  it("ask for the old relying party only where it can work and the person has no new passkey", async () => {
    const old = await person();
    await addPasskey(old.accountId, null);
    const moved = await person();
    await addPasskey(moved.accountId, null);
    await addPasskey(moved.accountId, NEW);

    // A browser without related origins: always the new one.
    expect(await signInRp({})).toBe(NEW);
    expect(await signInRp({ related: false, email: old.email })).toBe(NEW);
    // With them: the old one unless the person is known to have a new one.
    expect(await signInRp({ related: true })).toBe(OLD);
    expect(await signInRp({ related: true, email: old.email })).toBe(OLD);
    expect(await signInRp({ related: true, email: "nobody@nowhere.test" })).toBe(OLD);
    expect(await signInRp({ related: true, email: moved.email })).toBe(NEW);
    // The second step's ticket names the person.
    const ticket = randomBytes(24).toString("base64url");
    await ctx.services.redis.set(
      `mfa:ticket:${ticket}`,
      JSON.stringify({ accountId: moved.accountId, userId: null }),
      "EX",
      60,
    );
    expect(await signInRp({ related: true, ticket })).toBe(NEW);
    expect(await signInRp({ related: true, ticket: "expired" })).toBe(OLD);
  });

  it("confirm with the passkeys of one relying party, the new one where there is one", async () => {
    const passkeys = new Passkeys({ sql: sql(), redis: ctx.services.redis }, `https://${NEW}`, "Academy", {
      legacyRpId: OLD,
    });
    const old = await person();
    await addPasskey(old.accountId, null);
    const first = (await passkeys.confirmOptions(old.accountId)).options as {
      rpId: string;
      allowCredentials: unknown[];
    };
    expect(first.rpId).toBe(OLD);
    expect(first.allowCredentials).toHaveLength(1);
    await addPasskey(old.accountId, NEW);
    const then = (await passkeys.confirmOptions(old.accountId)).options as {
      rpId: string;
      allowCredentials: unknown[];
    };
    expect(then.rpId).toBe(NEW);
    expect(then.allowCredentials).toHaveLength(1);
    // New passkeys are always for the new one, and only the new ones are excluded.
    const reg = (await passkeys.registrationOptions({ id: old.accountId, email: old.email, name: "Owner" }))
      .options as { rp: { id: string }; excludeCredentials: unknown[] };
    expect(reg.rp.id).toBe(NEW);
    expect(reg.excludeCredentials).toHaveLength(1);
  });
});

describe("passkeys without a move", () => {
  it("have no related origins", async () => {
    const plain = await createTestApp({
      webUrl: `https://${NEW}`,
      passkeys: { rpId: undefined, origins: undefined, legacyRpId: undefined },
    });
    try {
      expect((await plain.app.inject({ method: "GET", url: "/v1/auth/passkey/related-origins" })).statusCode).toBe(404);
    } finally {
      await plain.close();
    }
  });
});
