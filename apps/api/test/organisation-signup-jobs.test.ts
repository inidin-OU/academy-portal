import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Mailer, MemoryMailer } from "../src/mail/mailer.js";
import type { PlatformJobRunner } from "../src/ops/platform-jobs.js";
import { createTestApp, platformJobRunner, signupToken, uniqueSlug, type TestContext } from "./helpers.js";

/*
 * Sign-ups whose email didn't arrive (ADR 0453): the console reads them through
 * console_organisation_signups() and asks the portal to send the link again, extend, activate or
 * reject them as platform jobs.
 */

let ctx: TestContext;
let runner: PlatformJobRunner;
const OPERATOR = "operations@console.test";
const PASSWORD = "Correct horse battery 7!";

beforeAll(async () => {
  ctx = await createTestApp();
  runner = platformJobRunner(ctx);
}, 60_000);
afterAll(() => ctx.close());

const sql = () => ctx.services.sql;
const mailer = () => ctx.services.mailer as MemoryMailer;

interface JobRow {
  status: string;
  result: Record<string, unknown> | null;
  error: string | null;
  errorDetail: string | null;
}
async function run(kind: string, payload: object, using = runner): Promise<JobRow> {
  const [job] = await sql()<{ id: string }[]>`
    insert into platform_jobs (kind, payload, requested_by) values (${kind}, ${sql().json(payload as never)}, ${OPERATOR}) returning id`;
  while (await using.processNext());
  return (
    await sql()<JobRow[]>`select status, result, error, error_detail from platform_jobs where id = ${job!.id}`
  )[0]!;
}

/** A sign-up as the form sends it; its request's id. */
async function signUp(extra: Record<string, unknown> = {}): Promise<{ id: string; email: string; slug: string }> {
  const slug = uniqueSlug("wait");
  const email = `owner@${slug}.test`;
  const res = await ctx.app.inject({
    method: "POST",
    url: "/v1/tenants",
    payload: {
      tenantName: `Org ${slug}`,
      tenantSlug: slug,
      ownerName: "Owner",
      ownerEmail: email,
      acceptTerms: true,
      ...extra,
    },
  });
  expect(res.statusCode, res.body).toBe(202);
  const [row] = await sql()<{ id: string }[]>`select id from organisation_signups where email = ${email}`;
  return { id: row!.id, email, slug };
}
const confirm = (token: string) => ctx.app.inject({ method: "POST", url: "/v1/tenants/confirm", payload: { token } });

describe("the console's view of waiting sign-ups", () => {
  it("shows the request without its token, hashes or beta code", async () => {
    const s = await signUp({ ownerPassword: PASSWORD });
    const rows = await sql()<
      Record<string, unknown>[]
    >`select * from console_organisation_signups() where id = ${s.id}`;
    expect(Object.keys(rows[0]!).sort()).toEqual(
      [
        "betaCodeUsed",
        "claimedAt",
        "createdAt",
        "email",
        "expiresAt",
        "id",
        "kind",
        "locale",
        "organisationName",
        "region",
        "slug",
      ].sort(),
    );
    expect(rows[0]).toMatchObject({
      email: s.email,
      slug: s.slug,
      organisationName: `Org ${s.slug}`,
      betaCodeUsed: false,
      claimedAt: null,
    });
    const [open] = await sql()<
      { ok: boolean }[]
    >`select has_function_privilege('public', 'console_organisation_signups()', 'execute') as ok`;
    expect(open!.ok).toBe(false);
  });
});

describe("sign-up jobs", () => {
  it("send the link again: a new token, the old link stops working, 24 hours from now", async () => {
    const s = await signUp();
    const old = signupToken(ctx.app, s.email);
    await sql()`update organisation_signups set expires_at = now() + interval '1 hour' where id = ${s.id}`;
    const job = await run("organisation_signup_resend", { signupId: s.id });
    expect(job, job.errorDetail ?? "").toMatchObject({ status: "done", result: { signupId: s.id } });
    const fresh = signupToken(ctx.app, s.email);
    expect(fresh).not.toBe(old);
    const [row] = await sql()<
      { hours: number }[]
    >`select extract(epoch from expires_at - now()) / 3600 as hours from organisation_signups where id = ${s.id}`;
    expect(Number(row!.hours)).toBeGreaterThan(23);
    expect((await confirm(old)).json().error).toBe("invalid_link");
    expect((await confirm(fresh)).statusCode).toBe(201);
    const [audit] = await sql()<{ details: Record<string, unknown> }[]>`
      select details from platform_audit_log where action = 'platform.organisation_signup_resent' and target = ${`organisation_signup:${s.id}`}`;
    expect(audit!.details).toMatchObject({ operator: OPERATOR, slug: s.slug });
  });

  it("change nothing when the mail can't go out", async () => {
    const s = await signUp();
    const old = signupToken(ctx.app, s.email);
    const down = platformJobRunner(ctx, {
      mailer: {
        send: async () => {
          throw new Error("relay down");
        },
      } as unknown as Mailer,
    });
    expect(await run("organisation_signup_resend", { signupId: s.id }, down)).toMatchObject({
      status: "failed",
      error: "mail_failed",
    });
    expect((await confirm(old)).statusCode).toBe(201);
  });

  it("extend a request to seven days, also twice, and bring back one whose time just ran out", async () => {
    const s = await signUp();
    await sql()`update organisation_signups set expires_at = now() - interval '1 minute' where id = ${s.id}`;
    const first = await run("organisation_signup_extend", { signupId: s.id });
    expect(first.status).toBe("done");
    const again = await run("organisation_signup_extend", { signupId: s.id });
    const days = (j: JobRow) => (new Date(String(j.result!.expiresAt)).getTime() - Date.now()) / 86_400_000;
    expect(days(first)).toBeGreaterThan(6.9);
    expect(Math.abs(days(again) - days(first))).toBeLessThan(0.01);
    expect((await confirm(signupToken(ctx.app, s.email))).statusCode).toBe(201);
  });

  it("activate by the link's path: once, with a reason in the organisation's audit trail", async () => {
    const s = await signUp({ ownerPassword: PASSWORD });
    expect(await run("organisation_signup_activate", { signupId: s.id, reason: "short" })).toMatchObject({
      status: "failed",
      error: "validation_failed",
    });
    // Never a token, hash or password in the payload.
    expect(
      await run("organisation_signup_activate", {
        signupId: s.id,
        reason: "Called the customer back, ticket 4711",
        token: "x",
      }),
    ).toMatchObject({ error: "validation_failed" });
    const toOwner = () => mailer().sent.filter((m) => m.to === s.email).length;
    const sent = toOwner();
    const done = await run("organisation_signup_activate", {
      signupId: s.id,
      reason: "Called the customer back, ticket 4711",
    });
    expect(done, done.errorDetail ?? "").toMatchObject({
      status: "done",
      result: { slug: s.slug, password: true, invited: false },
    });
    const tenantId = String(done.result!.tenantId);
    expect(toOwner()).toBe(sent);
    expect(await sql()`select 1 from organisation_signups where id = ${s.id}`).toHaveLength(0);
    const [account] = await sql()<
      { at: Date | null }[]
    >`select email_verified_at as at from accounts where email = ${s.email} and tenant_id = ${tenantId}`;
    expect(account!.at).not.toBeNull();
    const [entry] = await sql()<{ actorId: string | null; details: Record<string, unknown> }[]>`
      select actor_id, details from audit_log where tenant_id = ${tenantId} and action = 'operator.organisation_signup_activated'`;
    expect(entry).toMatchObject({
      actorId: null,
      details: {
        operator: OPERATOR,
        reason: "Called the customer back, ticket 4711",
        emailConfirmedBy: "platform_team",
      },
    });
    // The contracts as the form accepted them.
    expect(await sql()`select 1 from organisation_contracts where tenant_id = ${tenantId}`).not.toHaveLength(0);
    // The owner signs in with the form's password.
    const login = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/login",
      payload: { email: s.email, password: PASSWORD },
    });
    expect(login.statusCode, login.body).toBe(200);
    // Twice: the request is gone.
    expect(
      await run("organisation_signup_activate", { signupId: s.id, reason: "Called the customer back, ticket 4711" }),
    ).toMatchObject({ status: "failed", error: "signup_gone" });
  });

  it("invite an owner without a password to set one, and refuse requests claimed or expired", async () => {
    const s = await signUp();
    const done = await run("organisation_signup_activate", {
      signupId: s.id,
      reason: "The customer wrote from this address",
    });
    expect(done).toMatchObject({ status: "done", result: { password: false, invited: true } });
    expect(mailer().last(s.email)?.text).toMatch(/password|invit/i);

    const claimed = await signUp();
    await sql()`update organisation_signups set claimed_at = now() where id = ${claimed.id}`;
    expect(
      await run("organisation_signup_activate", {
        signupId: claimed.id,
        reason: "The customer wrote from this address",
      }),
    ).toMatchObject({ error: "signup_in_progress" });
    expect(await run("organisation_signup_reject", { signupId: claimed.id })).toMatchObject({
      error: "signup_in_progress",
    });
    expect(await run("organisation_signup_resend", { signupId: claimed.id })).toMatchObject({
      error: "signup_in_progress",
    });
    // Left behind long ago: stuck, and may be rejected.
    await sql()`update organisation_signups set claimed_at = now() - interval '1 hour' where id = ${claimed.id}`;
    expect(await run("organisation_signup_extend", { signupId: claimed.id })).toMatchObject({ error: "signup_stuck" });
    expect(await run("organisation_signup_reject", { signupId: claimed.id })).toMatchObject({ status: "done" });

    const late = await signUp();
    // Kept from deletion for the test: the job's own clean-up would otherwise take it first.
    await sql()`update organisation_signups set expires_at = now() - interval '1 second' where id = ${late.id}`;
    expect(
      await run("organisation_signup_activate", { signupId: late.id, reason: "The customer wrote from this address" }),
    ).toMatchObject({ error: "signup_gone" });
    expect(await sql()`select 1 from tenants where slug = ${late.slug}`).toHaveLength(0);
  });

  it("activate a request from before the closed beta, without a code, and say so in the audit trail", async () => {
    const s = await signUp({ ownerPassword: PASSWORD });
    await sql()`insert into platform_settings (key, value) values ('betaMode', 'true'::jsonb) on conflict (key) do update set value = excluded.value`;
    try {
      const done = await run("organisation_signup_activate", {
        signupId: s.id,
        reason: "Checked the person by phone, ticket 4712",
      });
      expect(done, done.errorDetail ?? "").toMatchObject({ status: "done", result: { slug: s.slug } });
      const [entry] = await sql()<{ details: Record<string, unknown> }[]>`
        select details from audit_log where tenant_id = ${String(done.result!.tenantId)} and action = 'operator.organisation_signup_activated'`;
      expect(entry!.details).toMatchObject({ withoutBetaCode: true, emailConfirmedBy: "platform_team" });
    } finally {
      await sql()`delete from platform_settings where key = 'betaMode'`;
    }
  });

  it("reject a request and give its beta code back", async () => {
    const code = Array.from(randomBytes(12), (b) => "23456789ABCDEFGHJKMNPQRSTVWXYZ"[b % 30]).join("");
    await sql()`insert into beta_codes (code, note) values (${code}, 'test')`;
    await sql()`insert into platform_settings (key, value) values ('betaMode', 'true'::jsonb) on conflict (key) do update set value = excluded.value`;
    try {
      const s = await signUp({ betaCode: code });
      const [shown] = await sql()<
        { betaCodeUsed: boolean }[]
      >`select beta_code_used from console_organisation_signups() where id = ${s.id}`;
      expect(shown!.betaCodeUsed).toBe(true);
      expect(await run("organisation_signup_reject", { signupId: s.id })).toMatchObject({
        status: "done",
        result: { deleted: true },
      });
      expect(await sql()`select 1 from organisation_signups where id = ${s.id}`).toHaveLength(0);
      const [c] = await sql()<{ usedAt: Date | null }[]>`select used_at from beta_codes where code = ${code}`;
      expect(c!.usedAt).toBeNull();
      expect(await run("organisation_signup_reject", { signupId: s.id })).toMatchObject({
        status: "failed",
        error: "signup_gone",
      });
    } finally {
      await sql()`delete from platform_settings where key = 'betaMode'`;
    }
  });
});
