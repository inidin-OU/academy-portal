import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import type { AuthResponse, PersonView } from "@academy/contracts";
import { bearer, createTestApp, uniqueSlug, type TestContext, signupWith as signupAndConfirm } from "./helpers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";

let ctx: TestContext;
let mailer: MemoryMailer;
beforeAll(async () => {
  ctx = await createTestApp({ webUrl: "https://web.example" });
  mailer = ctx.services.mailer as MemoryMailer;
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, token?: string, payload?: object) =>
  ctx.app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });

async function organisation() {
  const slug = uniqueSlug("people");
  const res = await signupAndConfirm(ctx.app, {
    tenantName: `Org ${slug}`,
    tenantSlug: slug,
    ownerName: "Olga Owner",
    ownerEmail: `owner@${slug}.test`,
    ownerPassword: "Owner pass phrase 7!",
  });
  expect(res.statusCode).toBe(201);
  return { ...(res.json() as AuthResponse), slug };
}

async function invite(owner: AuthResponse, email: string, name = "Lena Local") {
  const res = await call("POST", "/v1/users", owner.token, { email, name, roles: ["student"] });
  expect(res.statusCode).toBe(201);
  return res.json().user.id as string;
}

const people = async (owner: AuthResponse) =>
  (await call("GET", "/v1/users", owner.token)).json().users as PersonView[];
const email = (slug: string) => `p-${randomBytes(3).toString("hex")}@${slug}.test`;

describe("managing people", () => {
  it("shows where people come from and lets admins edit local ones", async () => {
    const owner = await organisation();
    const lenaEmail = email(owner.slug);
    const lena = await invite(owner, lenaEmail);
    const list = await people(owner);
    expect(list.find((p) => p.id === owner.user.id)).toMatchObject({ source: "local", hasPassword: true });
    expect(list.find((p) => p.id === lena)).toMatchObject({ source: "local", hasPassword: false, sourceName: null });

    const moved = `moved-${randomBytes(3).toString("hex")}@${owner.slug}.test`;
    const res = await call("PATCH", `/v1/users/${lena}/profile`, owner.token, {
      firstName: "Lena",
      lastName: "Neu",
      email: moved,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ name: "Lena Neu", firstName: "Lena", lastName: "Neu", email: moved });
    const [account] = await ctx.services.sql<
      { email: string; name: string }[]
    >`select a.email, a.name from accounts a join users u on u.account_id = a.id where u.id = ${lena}`;
    expect(account).toEqual({ email: moved, name: "Lena Neu" });
    // Both addresses hear of the change.
    for (const to of [lenaEmail, moved]) expect(mailer.last(to)!.text).toContain(moved);
    // Someone else's address can't be taken over.
    expect(
      (
        await call("PATCH", `/v1/users/${lena}/profile`, owner.token, {
          firstName: "Lena",
          lastName: "Neu",
          email: owner.user.email,
        })
      ).json().error,
    ).toBe("user_exists");
    // Admins change their own details on their account page.
    expect(
      (
        await call("PATCH", `/v1/users/${owner.user.id}/profile`, owner.token, { firstName: "Olga", lastName: "X" })
      ).json().error,
    ).toBe("own_account");

    expect((await call("POST", `/v1/users/${lena}/password-reset`, owner.token)).statusCode).toBe(200);
    expect(mailer.last(moved)!.text).toContain("/auth/reset#token=");
  });

  it("makes a start password lead to choosing an own one", async () => {
    const owner = await organisation();
    const address = email(owner.slug);
    const id = await invite(owner, address);
    expect((await call("PUT", `/v1/users/${id}/password`, owner.token, { password: "weak" })).statusCode).toBe(400);
    expect(
      (await call("PUT", `/v1/users/${id}/password`, owner.token, { password: "Start pass phrase 7!" })).statusCode,
    ).toBe(200);
    expect((await people(owner)).find((p) => p.id === id)).toMatchObject({
      hasPassword: true,
      passwordChangeRequired: true,
    });

    // The start password opens no session, only the page to choose an own password.
    const start = await call("POST", "/v1/auth/login", undefined, { email: address, password: "Start pass phrase 7!" });
    expect(start.statusCode).toBe(409);
    expect(start.json().error).toBe("password_change_required");
    const link = start.json().link as string;
    expect(link).toMatch(/^\/auth\/reset#token=/);
    const token = decodeURIComponent(link.slice(link.indexOf("=") + 1));
    const chosen = await call("POST", "/v1/auth/password-reset/confirm", undefined, {
      token,
      password: "Own pass phrase 8!",
    });
    expect(chosen.statusCode).toBe(200);
    expect(
      (await call("POST", "/v1/auth/login", undefined, { email: address, password: "Start pass phrase 7!" }))
        .statusCode,
    ).toBe(401);
    expect(
      (await call("POST", "/v1/auth/login", undefined, { email: address, password: "Own pass phrase 8!" })).statusCode,
    ).toBe(200);
    expect((await people(owner)).find((p) => p.id === id)?.passwordChangeRequired).toBe(false);
  });

  it("creates a local account with a start password and no email, beside the company sign-in", async () => {
    const owner = await organisation();
    const c = (
      await call("POST", "/v1/admin/sso/connections", owner.token, {
        provider: "microsoft",
        name: "Contoso",
        directoryId: randomUUID(),
        clientId: "c",
        clientSecret: "secret-1234",
      })
    ).json().connection;
    await ctx.services
      .sql`update sso_connections set active = true, enforce = true, tested_at = now() where id = ${c.id}`;
    await ctx.services
      .sql`insert into sso_domains (tenant_id, connection_id, domain, token, verified_at) values (${owner.user.tenantId}, ${c.id}, ${`${owner.slug}.test`}, 'proof', now())`;

    // An external trainer: another domain, so a local account, handed over with a start password.
    const trainer = `trainer-${randomBytes(3).toString("hex")}@external-${owner.slug}.test`;
    expect(
      (
        await call("POST", "/v1/users", owner.token, {
          email: trainer,
          name: "Tara Trainer",
          roles: ["trainer"],
          startPassword: "weak",
        })
      ).statusCode,
    ).toBe(400);
    const res = await call("POST", "/v1/users", owner.token, {
      email: trainer,
      name: "Tara Trainer",
      roles: ["trainer"],
      startPassword: "Start pass phrase 7!",
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().invitation).toBe("none");
    expect(mailer.last(trainer)).toBeUndefined();
    const id = res.json().user.id as string;
    expect((await people(owner)).find((p) => p.id === id)).toMatchObject({
      source: "local",
      hasPassword: true,
      passwordChangeRequired: true,
    });
    const [entry] = await ctx.services.sql<
      { action: string }[]
    >`select action from audit_log where target = ${`user:${id}`} order by seq`;
    expect(entry?.action).toBe("user.created");
    const start = await call("POST", "/v1/auth/login", undefined, { email: trainer, password: "Start pass phrase 7!" });
    expect(start.json().error).toBe("password_change_required");

    // Person and start password together or not at all: a refused age group leaves nobody behind,
    // and the second try makes the person with the password.
    const second = `second-${randomBytes(3).toString("hex")}@external-${owner.slug}.test`;
    const tooYoung = await call("POST", "/v1/users", owner.token, {
      email: second,
      name: "Sina Second",
      roles: ["trainer"],
      startPassword: "Start pass phrase 7!",
      ageGroup: "10_13",
    });
    expect(tooYoung.json().error).toBe("age_group_not_allowed");
    expect((await people(owner)).some((p) => p.email === second)).toBe(false);
    const again = await call("POST", "/v1/users", owner.token, {
      email: second,
      name: "Sina Second",
      roles: ["trainer"],
      startPassword: "Start pass phrase 7!",
      ageGroup: "18_plus",
    });
    expect(again.statusCode, again.body).toBe(201);
    expect((await people(owner)).find((p) => p.email === second)).toMatchObject({
      hasPassword: true,
      passwordChangeRequired: true,
    });

    // Staff in the proven domain under "company sign-in only" come through the company sign-in: no start password.
    const staff = email(owner.slug);
    const refused = await call("POST", "/v1/users", owner.token, {
      email: staff,
      name: "Sam Staff",
      roles: ["student"],
      startPassword: "Start pass phrase 7!",
    });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toBe("company_sign_in_only");
    expect((await people(owner)).some((p) => p.email === staff)).toBe(false);
    // Administrators keep the password way in, so a broken connection locks nobody out.
    expect(
      (
        await call("POST", "/v1/users", owner.token, {
          email: email(owner.slug),
          name: "Ada Admin",
          roles: ["org_admin"],
          startPassword: "Start pass phrase 7!",
        })
      ).statusCode,
    ).toBe(201);
    // An invitation for the same staff address still works.
    expect(
      (await call("POST", "/v1/users", owner.token, { email: staff, name: "Sam Staff", roles: ["student"] })).json()
        .invitation,
    ).toBe("sent");
  });

  it("keeps people from the company sign-in read-only, roles aside", async () => {
    const owner = await organisation();
    const id = await invite(owner, email(owner.slug), "Erik Entra");
    const c = (
      await call("POST", "/v1/admin/sso/connections", owner.token, {
        provider: "microsoft",
        name: "Contoso",
        directoryId: randomUUID(),
        clientId: "c",
        clientSecret: "secret-1234",
      })
    ).json().connection;
    const [u] = await ctx.services.sql<{ accountId: string }[]>`select account_id from users where id = ${id}`;
    await ctx.services
      .sql`insert into user_identities (account_id, provider, connection_id, subject, email) values (${u!.accountId}, 'sso', ${c.id}, ${randomUUID()}, 'erik@contoso.test')`;

    expect((await people(owner)).find((p) => p.id === id)).toMatchObject({
      source: "microsoft",
      sourceName: "Contoso",
    });
    expect(
      (await call("PATCH", `/v1/users/${id}/profile`, owner.token, { firstName: "E", lastName: "X" })).json().error,
    ).toBe("company_managed");
    expect(
      (await call("PUT", `/v1/users/${id}/password`, owner.token, { password: "Start pass phrase 7!" })).json().error,
    ).toBe("company_managed");
    expect((await call("POST", `/v1/users/${id}/password-reset`, owner.token)).json().error).toBe("company_managed");
    expect((await call("PATCH", `/v1/users/${id}`, owner.token, { roles: ["trainer"] })).statusCode).toBe(200);
  });

  it("only shows learners from the public catalog", async () => {
    const owner = await organisation();
    const id = await invite(owner, email(owner.slug), "Kim Kunde");
    await ctx.services.sql`update users set external = true where id = ${id}`;
    expect(
      (await call("PATCH", `/v1/users/${id}/profile`, owner.token, { firstName: "K", lastName: "X" })).json().error,
    ).toBe("external_learner");
    expect(
      (await call("PUT", `/v1/users/${id}/password`, owner.token, { password: "Start pass phrase 7!" })).json().error,
    ).toBe("external_learner");
    expect((await call("POST", `/v1/users/${id}/password-reset`, owner.token)).json().error).toBe("external_learner");
  });

  it("keeps someone who signed in from being moved to another address or invited anew", async () => {
    const owner = await organisation();
    const address = email(owner.slug);
    const id = await invite(owner, address);
    expect(
      (await call("PUT", `/v1/users/${id}/password`, owner.token, { password: "Start pass phrase 7!" })).statusCode,
    ).toBe(200);
    const start = await call("POST", "/v1/auth/login", undefined, { email: address, password: "Start pass phrase 7!" });
    const link = start.json().link as string;
    const token = decodeURIComponent(link.slice(link.indexOf("=") + 1));
    expect(
      (await call("POST", "/v1/auth/password-reset/confirm", undefined, { token, password: "Own pass phrase 8!" }))
        .statusCode,
    ).toBe(200);

    // The administrator can't send the person's links to an address of their own.
    const mine = `admin-${randomBytes(3).toString("hex")}@${owner.slug}.test`;
    const moved = await call("PATCH", `/v1/users/${id}/profile`, owner.token, {
      firstName: "Lena",
      lastName: "Local",
      email: mine,
    });
    expect(moved.statusCode).toBe(409);
    expect(moved.json().error).toBe("person_signed_in");
    const [account] = await ctx.services.sql<
      { email: string }[]
    >`select a.email from accounts a join users u on u.account_id = a.id where u.id = ${id}`;
    expect(account!.email).toBe(address);
    // The name still changes.
    expect(
      (await call("PATCH", `/v1/users/${id}/profile`, owner.token, { firstName: "Lena", lastName: "Neu" })).statusCode,
    ).toBe(200);
    // No second invitation for someone who joined; the reset link goes to their own address.
    const again = await call("POST", `/v1/users/${id}/invite`, owner.token);
    expect(again.statusCode).toBe(409);
    expect(again.json().error).toBe("already_joined");
    expect((await call("POST", `/v1/users/${id}/password-reset`, owner.token)).statusCode).toBe(200);
    expect(mailer.last(address)!.text).toContain("/auth/reset#token=");

    // A fresh invitation for someone who hasn't joined is on the record, with who sent it.
    const pending = await invite(owner, email(owner.slug), "Pia Pending");
    expect((await call("POST", `/v1/users/${pending}/invite`, owner.token)).statusCode).toBe(200);
    const [resent] = await ctx.services.sql<{ actorId: string }[]>`
      select actor_id from audit_log where tenant_id = ${owner.user.tenantId} and action = 'user.invite_resent' and target = ${`user:${pending}`}`;
    expect(resent?.actorId).toBe(owner.user.id);
  });

  it("puts every session on the record: who, which roles, which sign-in", async () => {
    const owner = await organisation();
    const signedIn = async () => ctx.services.sql<
      { actorId: string; details: { session: string; roles: string[]; sso: boolean } }[]
    >`
      select actor_id, details from audit_log where tenant_id = ${owner.user.tenantId} and action = 'user.signed_in' order by seq`;
    const before = (await signedIn()).length;
    expect(before).toBeGreaterThan(0);
    const again = await call("POST", "/v1/auth/login", undefined, {
      email: owner.user.email,
      password: "Owner pass phrase 7!",
    });
    expect(again.statusCode).toBe(200);
    const rows = await signedIn();
    expect(rows).toHaveLength(before + 1);
    const last = rows.at(-1)!;
    expect(last.actorId).toBe(owner.user.id);
    expect(last.details).toMatchObject({ roles: owner.user.roles, sso: false });
    // The record names the session, so signing out of it can be told apart from the others.
    const sid = JSON.parse(Buffer.from((again.json().token as string).split(".")[1]!, "base64url").toString()).sid;
    expect(last.details.session).toBe(sid);
  });

  it("gives the same address in two organisations two accounts, each the organisation's own (ADR 0023)", async () => {
    const owner = await organisation();
    const other = await organisation();
    const address = email(owner.slug);
    const id = await invite(owner, address);
    await invite(other, address);
    expect(
      (await call("PUT", `/v1/users/${id}/password`, owner.token, { password: "Start pass phrase 7!" })).statusCode,
    ).toBe(200);
  });

  it("drops an unused start password when the person stops being an administrator", async () => {
    const owner = await organisation();
    const admin = `admin-${randomBytes(3).toString("hex")}@${owner.slug}.test`;
    const res = await call("POST", "/v1/users", owner.token, {
      email: admin,
      name: "Ada Admin",
      roles: ["org_admin"],
      startPassword: "Start pass phrase 7!",
    });
    expect(res.statusCode, res.body).toBe(201);
    const id = res.json().user.id as string;
    expect((await call("PATCH", `/v1/users/${id}`, owner.token, { roles: ["trainer"] })).statusCode).toBe(200);
    const [account] = await ctx.services.sql<{ passwordHash: string | null; passwordChangeRequired: boolean }[]>`
      select a.password_hash, a.password_change_required from accounts a join users u on u.account_id = a.id where u.id = ${id}`;
    expect(account).toEqual({ passwordHash: null, passwordChangeRequired: false });
    const [entry] = await ctx.services.sql<
      { action: string }[]
    >`select action from audit_log where target = ${`user:${id}`} and action = 'user.start_password_dropped'`;
    expect(entry?.action).toBe("user.start_password_dropped");
  });
});
