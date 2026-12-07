import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { createTestApp, signupToken, uniqueSlug, type TestContext, signupWith as signupAndConfirm } from "./helpers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { normaliseBetaCode } from "../src/auth/beta-codes.js";

// The closed beta (ADR 0401): with betaMode on, students and organisations sign up only with an
// unused beta code, which the signup spends.
let ctx: TestContext;
let mailer: MemoryMailer;
beforeAll(async () => {
  ctx = await createTestApp();
  mailer = ctx.services.mailer as MemoryMailer;
});
afterEach(async () => {
  await ctx.services
    .sql`delete from platform_settings where key in ('betaMode', 'signupStudents', 'signupOrganisations')`;
});
afterAll(async () => {
  await ctx.close();
});

const sql = () => ctx.services.sql;
const setting = (key: string, value: boolean) => sql()`
  insert into platform_settings (key, value) values (${key}, ${sql().json(value)})
  on conflict (key) do update set value = excluded.value`;
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
/** A fresh code as the admin console makes one. */
async function newCode(): Promise<string> {
  const code = Array.from(randomBytes(12), (b) => ALPHABET[b % ALPHABET.length]).join("");
  await sql()`insert into beta_codes (code, note) values (${code}, 'test')`;
  return code;
}
const shown = (code: string) => `beta-${code.slice(0, 4)}-${code.slice(4, 8)} ${code.slice(8)}`.toLowerCase();
const register = (email: string, betaCode?: string) =>
  ctx.app.inject({
    method: "POST",
    url: "/v1/accounts",
    payload: { name: "Beta Tester", email, locale: "en", ...(betaCode !== undefined ? { betaCode } : {}) },
  });
const organisation = (betaCode?: string, slug = uniqueSlug()) =>
  signupAndConfirm(ctx.app, {
    tenantName: `Org ${slug}`,
    tenantSlug: slug,
    ownerName: "Owner",
    ownerEmail: `owner@${slug}.test`,
    acceptTerms: true,
    ...(betaCode !== undefined ? { betaCode } : {}),
  });
const email = () => `beta-${randomBytes(4).toString("hex")}@example.com`;
const methods = async () => (await ctx.app.inject({ method: "GET", url: "/v1/auth/methods" })).json();

describe("beta codes", () => {
  it("are read in the forms people type them", () => {
    expect(normaliseBetaCode("BETA-K7M2-PQRS-TV23")).toBe("K7M2PQRSTV23");
    expect(normaliseBetaCode(" beta k7m2 pqrs tv23 ")).toBe("K7M2PQRSTV23");
    expect(normaliseBetaCode("k7m2pqrstv23")).toBe("K7M2PQRSTV23");
    // Look-alikes are not part of the alphabet, nor are other lengths.
    expect(normaliseBetaCode("K7M2PQRSTV2O")).toBeNull();
    expect(normaliseBetaCode("K7M2PQRSTV2")).toBeNull();
    expect(normaliseBetaCode("")).toBeNull();
  });

  it("open both signups during the beta, whatever the two switches say, and the sign-in page knows it", async () => {
    await setting("signupStudents", false);
    await setting("signupOrganisations", false);
    expect(await methods()).toMatchObject({ signup: false, studentSignup: false, betaCode: false });
    await setting("betaMode", true);
    expect(await methods()).toMatchObject({ signup: true, studentSignup: true, betaCode: true });
  });

  it("let a student register once, and the code opens nothing after that", async () => {
    await setting("betaMode", true);
    const code = await newCode();
    const first = email();
    // None, a made-up or a malformed one: no account, and no mail.
    expect((await register(first)).json().error).toBe("beta_code_required");
    expect((await register(first, "BETA-2222-2222-2222")).json().error).toBe("beta_code_invalid");
    expect((await register(first, "nonsense")).json().error).toBe("beta_code_invalid");
    expect(mailer.last(first)).toBeUndefined();
    expect(await sql()`select 1 from accounts where email = ${first}`).toHaveLength(0);

    expect((await register(first, shown(code))).statusCode).toBe(202);
    expect(mailer.last(first)!.text).toContain("/auth/welcome#token=");
    const [row] = await sql()<
      { usedFor: string; accountId: string; usedAt: Date }[]
    >`select used_for, account_id, used_at from beta_codes where code = ${code}`;
    const [account] = await sql()<
      { id: string }[]
    >`select id from accounts where email = ${first} and tenant_id is null`;
    expect(row).toMatchObject({ usedFor: "student", accountId: account!.id });
    expect(row!.usedAt).toBeInstanceOf(Date);

    // Spent: nobody else registers with it.
    const second = email();
    const again = await register(second, code);
    expect(again.statusCode).toBe(400);
    expect(again.json().error).toBe("beta_code_invalid");
    expect(await sql()`select 1 from accounts where email = ${second}`).toHaveLength(0);
  });

  it("stay open when the email has an account already: that person gets a sign-in link", async () => {
    await setting("betaMode", true);
    const used = await newCode();
    const person = email();
    expect((await register(person, used)).statusCode).toBe(202);
    const code = await newCode();
    expect((await register(person, code)).statusCode).toBe(202);
    expect(mailer.last(person)!.text).toContain("/auth/magic#token=");
    expect((await sql()`select used_at from beta_codes where code = ${code}`)[0]!.usedAt).toBeNull();
  });

  it("let an organisation sign up once; a failed signup gives the code back", async () => {
    await setting("betaMode", true);
    expect((await organisation()).json().error).toBe("beta_code_required");
    expect((await organisation("BETA-2222-2222-2222")).json().error).toBe("beta_code_invalid");

    const code = await newCode();
    const slug = uniqueSlug();
    const made = await organisation(code, slug);
    expect(made.statusCode).toBe(201);
    const [tenant] = await sql()<{ id: string }[]>`select id from tenants where slug = ${slug}`;
    const [row] = await sql()<
      { usedFor: string; tenantId: string; accountId: string | null }[]
    >`select used_for, tenant_id, account_id from beta_codes where code = ${code}`;
    expect(row).toMatchObject({ usedFor: "organisation", tenantId: tenant!.id });
    expect(row!.accountId).toBeTruthy();
    expect((await organisation(code)).json().error).toBe("beta_code_invalid");
    // The code's plan (ADR 0408): Enterprise unless the team chose another, marked as a beta plan.
    expect(
      (await sql()`select plan, until, beta from organisation_plans where tenant_id = ${tenant!.id}`)[0],
    ).toMatchObject({ plan: "enterprise", until: null, beta: true });
    const business = await newCode();
    await sql()`update beta_codes set plan = 'business', plan_until = '2030-06-30' where code = ${business}`;
    const slug2 = uniqueSlug();
    expect((await organisation(business, slug2)).statusCode).toBe(201);
    const [plan2] = await sql()<{ plan: string; until: Date; beta: boolean }[]>`
      select p.plan, p.until, p.beta from organisation_plans p join tenants t on t.id = p.tenant_id where t.slug = ${slug2}`;
    expect(plan2).toMatchObject({ plan: "business", beta: true });
    // fixed clock: a date the test set itself
    expect(plan2!.until.toISOString().slice(0, 10)).toBe("2030-06-30");

    // The slug is taken: no organisation, and the code is still open for the next try.
    const other = await newCode();
    const taken = await organisation(other, slug);
    expect(taken.json().error).toBe("slug_taken");
    expect((await sql()`select used_at from beta_codes where code = ${other}`)[0]!.usedAt).toBeNull();
    expect((await organisation(other)).statusCode).toBe(201);

    // The plan can't be given: neither the organisation nor a spent code stays behind.
    await sql()`create or replace function test_refuse_beta_plan() returns trigger language plpgsql as $$
      begin if new.until = '2031-12-31' then raise exception 'plan refused for the test'; end if; return new; end $$`;
    await sql()`create trigger test_refuse_beta_plan before insert on organisation_plans for each row execute function test_refuse_beta_plan()`;
    try {
      const refused = await newCode();
      await sql()`update beta_codes set plan_until = '2031-12-31' where code = ${refused}`;
      const slug3 = uniqueSlug();
      expect((await organisation(refused, slug3)).statusCode).toBe(500);
      expect(await sql()`select id from tenants where slug = ${slug3}`).toHaveLength(0);
      expect((await sql()`select used_at, tenant_id from beta_codes where code = ${refused}`)[0]).toMatchObject({
        usedAt: null,
        tenantId: null,
      });
    } finally {
      await sql()`drop trigger test_refuse_beta_plan on organisation_plans`;
      await sql()`drop function test_refuse_beta_plan()`;
    }
  });

  it("are not asked for outside the beta: the switches decide as before", async () => {
    const code = await newCode();
    expect((await register(email())).statusCode).toBe(202);
    expect((await organisation()).statusCode).toBe(201);
    // A code sent along anyway stays unused.
    expect((await register(email(), code)).statusCode).toBe(202);
    expect((await sql()`select used_at from beta_codes where code = ${code}`)[0]!.usedAt).toBeNull();
    await setting("signupStudents", false);
    expect((await register(email(), code)).json().error).toBe("signup_disabled");
  });

  it("open one account only when several signups send the same code at once", async () => {
    await setting("betaMode", true);
    const code = await newCode();
    const people = Array.from({ length: 5 }, () => email());
    // Each from its own address, so the per-address limits don't decide the race.
    const answers = await Promise.all(
      people.map((who, i) =>
        ctx.app.inject({
          method: "POST",
          url: "/v1/accounts",
          remoteAddress: `10.77.0.${i + 1}`,
          payload: { name: "Beta Tester", email: who, locale: "en", betaCode: code },
        }),
      ),
    );
    expect(answers.filter((a) => a.statusCode === 202)).toHaveLength(1);
    for (const a of answers.filter((x) => x.statusCode !== 202)) expect(a.json().error).toBe("beta_code_invalid");
    const made = await sql()<{ id: string }[]>`select id from accounts where email in ${sql()(people)}`;
    expect(made).toHaveLength(1);
    expect((await sql()`select account_id from beta_codes where code = ${code}`)[0]).toMatchObject({
      accountId: made[0]!.id,
    });
  });

  it("hold one organisation's request only when several send the same code at once", async () => {
    await setting("betaMode", true);
    const code = await newCode();
    const slugs = Array.from({ length: 5 }, () => uniqueSlug());
    const answers = await Promise.all(
      slugs.map((slug, i) =>
        ctx.app.inject({
          method: "POST",
          url: "/v1/tenants",
          remoteAddress: `10.78.0.${i + 1}`,
          payload: {
            tenantName: `Org ${slug}`,
            tenantSlug: slug,
            ownerName: "Owner",
            ownerEmail: `owner@${slug}.test`,
            acceptTerms: true,
            betaCode: code,
          },
        }),
      ),
    );
    expect(answers.filter((a) => a.statusCode === 202)).toHaveLength(1);
    for (const a of answers.filter((x) => x.statusCode !== 202)) expect(a.json().error).toBe("beta_code_invalid");
    const emails = slugs.map((slug) => `owner@${slug}.test`);
    expect(await sql()`select 1 from organisation_signups where email in ${sql()(emails)}`).toHaveLength(1);
  });

  it("let no request from before the beta become an organisation by its link once the beta is on", async () => {
    const slug = uniqueSlug();
    const owner = `owner@${slug}.test`;
    const asked = await ctx.app.inject({
      method: "POST",
      url: "/v1/tenants",
      payload: {
        tenantName: `Org ${slug}`,
        tenantSlug: slug,
        ownerName: "Owner",
        ownerEmail: owner,
        acceptTerms: true,
      },
    });
    expect(asked.statusCode).toBe(202);
    const token = signupToken(ctx.app, owner);
    await setting("betaMode", true);
    const confirmed = await ctx.app.inject({ method: "POST", url: "/v1/tenants/confirm", payload: { token } });
    expect(confirmed.json().error).toBe("beta_code_required");
    expect(await sql()`select 1 from tenants where slug = ${slug}`).toHaveLength(0);
    expect(await sql()`select 1 from accounts where email = ${owner}`).toHaveLength(0);
    // The request is gone: the person signs up again, with a code.
    expect(await sql()`select 1 from organisation_signups where email = ${owner}`).toHaveLength(0);
  });

  it("hold with the console's tables in its schema platform, as on a server after the move (ADR 0449)", async () => {
    // As the console's database setup moves them: the same tables, by ALTER TABLE … SET SCHEMA.
    await sql()`alter table platform_settings set schema platform`;
    await sql()`alter table beta_codes set schema platform`;
    try {
      expect(
        (
          await sql()`select to_regclass('public.platform_settings') is null as gone, to_regclass('platform.platform_settings') is not null as moved`
        )[0],
      ).toEqual({ gone: true, moved: true });
      // The console's switch, written where the console writes it.
      await sql()`insert into platform.platform_settings (key, value) values ('betaMode', 'true'::jsonb)
        on conflict (key) do update set value = excluded.value`;
      expect(await methods()).toMatchObject({ studentSignup: true, betaCode: true });
      const who = email();
      expect((await register(who)).json().error).toBe("beta_code_required");
      expect(await sql()`select 1 from accounts where email = ${who}`).toHaveLength(0);
      const code = Array.from(randomBytes(12), (b) => ALPHABET[b % ALPHABET.length]).join("");
      await sql()`insert into platform.beta_codes (code, note) values (${code}, 'test')`;
      expect((await register(who, code)).statusCode).toBe(202);
      expect((await sql()`select used_for from platform.beta_codes where code = ${code}`)[0]).toMatchObject({
        usedFor: "student",
      });
      expect((await organisation()).json().error).toBe("beta_code_required");
    } finally {
      await sql()`delete from platform.platform_settings where key = 'betaMode'`;
      await sql()`alter table platform.beta_codes set schema public`;
      await sql()`alter table platform.platform_settings set schema public`;
    }
  });

  it("run out: an expired code opens nothing", async () => {
    await setting("betaMode", true);
    const code = await newCode();
    const [row] = await sql()<{ validUntil: Date }[]>`select valid_until from beta_codes where code = ${code}`;
    // 30 days from making it, unless the console sets another date.
    expect(row!.validUntil.getTime() - Date.now()).toBeGreaterThan(29 * 86_400_000);
    await sql()`update beta_codes set valid_until = now() - interval '1 minute' where code = ${code}`;
    const who = email();
    expect((await register(who, code)).json().error).toBe("beta_code_invalid");
    expect(await sql()`select 1 from accounts where email = ${who}`).toHaveLength(0);
  });
});
