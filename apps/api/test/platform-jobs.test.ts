// The platform jobs' kinds, failures and wake-up; signing out, unlocking and resetting the second step, telling the
// person (ADR 0305); making a member the owner and acting on a member only on the organisation's instruction
// (ADR 0433). Access links, erasure, content and services are in platform-jobs-content.test.ts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { PLATFORM_JOB_KINDS, type PlatformJobRunner } from "../src/ops/platform-jobs.js";
import { addUser, bearer, createTestApp, platformJobRunner, signup, type TestContext } from "./helpers.js";

/** Platform jobs (ADR 0262): the admin console writes a row, the portal's worker does it and writes the outcome back. */

let ctx: TestContext;
let runner: PlatformJobRunner;
const OPERATOR = "support@console.test";
/** The organisation's instruction (ADR 0433) when no administrator can be reached: the note says how support checked it. */
const NO_ADMIN = {
  exception: "no_reachable_admin",
  verification: "Called the managing director at the number in the commercial register.",
};

beforeAll(async () => {
  ctx = await createTestApp({ labs: { ...loadConfig().labs, workers: 0 } }, { nodes: true });
  runner = platformJobRunner(ctx);
}, 60_000);
afterAll(() => ctx.close());

interface JobRow {
  status: string;
  result: Record<string, unknown> | null;
  error: string | null;
  errorDetail: string | null;
  blob: Buffer | null;
  finishedAt: Date | null;
}

/** As the console does it: a row, nothing else. */
async function ask(kind: string, payload: object, blob?: Buffer): Promise<string> {
  const [job] = await ctx.services.sql<{ id: string }[]>`
    insert into platform_jobs (kind, payload, blob, requested_by) values (${kind}, ${ctx.services.sql.json(payload as never)}, ${blob ?? null}, ${OPERATOR}) returning id`;
  return job!.id;
}
const outcome = async (id: string) =>
  (
    await ctx.services.sql<
      JobRow[]
    >`select status, result, error, error_detail, blob, finished_at from platform_jobs where id = ${id}`
  )[0]!;
/** Asks, lets the worker take every waiting job, and returns this one's outcome. */
async function run(kind: string, payload: object, blob?: Buffer): Promise<JobRow> {
  const id = await ask(kind, payload, blob);
  while (await runner.processNext());
  return outcome(id);
}

const mailer = () => ctx.services.mailer as MemoryMailer;
const auditOf = async (tenantId: string, action: string) =>
  ctx.services.sql<
    { actorId: string | null; details: Record<string, unknown> }[]
  >`select actor_id, details from audit_log where tenant_id = ${tenantId} and action = ${action}`;

describe("platform jobs", () => {
  it("know the kinds the console asks for", () => {
    expect(PLATFORM_JOB_KINDS.sort()).toEqual(
      [
        "access_link",
        "account_moderation",
        "account_moderation_lift",
        "community_mute",
        "community_post_remove",
        "community_report_resolve",
        "community_unmute",
        "content_notice_decide",
        "content_notice_enter",
        "erase_organisation",
        "erase_person",
        "kit_order_cancel",
        "kit_source_file",
        "knowledge_provider_test",
        "lab_courses_behind",
        "lab_courses_move",
        "lab_image_findings",
        "lab_own_projects_delete",
        "lti_tool_key_rotate",
        "material_from_link",
        "material_picture_upload",
        "organisation_create",
        "organisation_restriction_notice",
        "organisation_signup_activate",
        "organisation_signup_extend",
        "organisation_signup_reject",
        "organisation_signup_resend",
        "payout_run_release",
        "person_restriction_exception",
        "person_restriction_exception_end",
        "person_restriction_lift",
        "person_restriction_lift_cancel",
        "playthrough_start",
        "remind_sellers",
        "reset_two_factor",
        "retry_video",
        "set_owner",
        "sign_out",
        "unlock",
      ].sort(),
    );
  });

  it("fail what they can't do with a code and a sentence, and never leave a job running", async () => {
    expect(await run("make_coffee", {})).toMatchObject({ status: "failed", error: "unknown_kind" });
    const bad = await run("sign_out", { userId: "not-a-uuid" });
    expect(bad).toMatchObject({ status: "failed", error: "validation_failed" });
    expect(bad.errorDetail).toContain("userId");
    expect(await run("sign_out", { userId: "00000000-0000-4000-8000-000000000000" })).toMatchObject({
      status: "failed",
      error: "not_found",
    });
    // Both a membership and an account at once is refused too.
    expect(
      await run("unlock", {
        userId: "00000000-0000-4000-8000-000000000000",
        accountId: "00000000-0000-4000-8000-000000000000",
      }),
    ).toMatchObject({ error: "validation_failed" });

    // A run cut off by a restart fails rather than happen twice.
    const id = await ask("sign_out", { userId: "00000000-0000-4000-8000-000000000000" });
    await ctx.services
      .sql`update platform_jobs set status = 'running', locked_until = now() - interval '1 minute' where id = ${id}`;
    await platformJobRunner(ctx, { pollMs: 10 }).processNext();
    expect(await outcome(id)).toMatchObject({ status: "failed", error: "interrupted" });
    // The database keeps the console's rows honest.
    await expect(
      ctx.services.sql`insert into platform_jobs (kind, requested_by) values ('Sign Out', ${OPERATOR})`,
    ).rejects.toThrow();
    await expect(
      ctx.services.sql`insert into platform_jobs (kind, payload, requested_by) values ('sign_out', '[]', ${OPERATOR})`,
    ).rejects.toThrow();
  });

  it("wake up for a new job without waiting for the next look", async () => {
    const eager = platformJobRunner(ctx, { pollMs: 60_000 });
    eager.start();
    try {
      await eager.whenListening;
      const id = await ask("make_coffee", {});
      for (let i = 0; i < 50 && (await outcome(id)).status !== "failed"; i++)
        await new Promise((r) => setTimeout(r, 100));
      expect((await outcome(id)).status).toBe("failed");
    } finally {
      await eager.stop();
    }
  });

  it("sign someone out everywhere and lift their sign-in lockout", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    await new Promise((r) => setTimeout(r, 1100));
    const done = await run("sign_out", { userId: learner.user.id, instruction: NO_ADMIN });
    expect(done).toMatchObject({ status: "done", result: { signedOut: true }, error: null });
    expect((await ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer(learner.token) })).statusCode).toBe(
      401,
    );
    const [entry] = await auditOf(owner.user.tenantId, "operator.signed_out_everywhere");
    expect(entry).toMatchObject({ actorId: null, details: { operator: OPERATOR } });

    const key = `rl:login:${ctx.services.identities.hash(learner.user.email)}`;
    await ctx.services.redis.set(key, "99", "EX", 900);
    expect(await run("unlock", { userId: learner.user.id, instruction: NO_ADMIN })).toMatchObject({ status: "done" });
    expect(await ctx.services.redis.get(key)).toBeNull();
  });

  it("reset the second step of an account and sign it out", async () => {
    const owner = await signup(ctx.app);
    const [u] = await ctx.services.sql<
      { accountId: string }[]
    >`select account_id from users where id = ${owner.user.id}`;
    await ctx.services
      .sql`update accounts set totp_secret = ${Buffer.from("secret")}, totp_enabled_at = now() where id = ${u!.accountId}`;
    await ctx.services
      .sql`insert into recovery_codes (account_id, code_hash) values (${u!.accountId}, ${"x".repeat(64)})`;
    await new Promise((r) => setTimeout(r, 1100));
    expect(await run("reset_two_factor", { accountId: u!.accountId })).toMatchObject({ status: "done" });
    const [a] = await ctx.services.sql<
      { totpEnabledAt: Date | null }[]
    >`select totp_enabled_at from accounts where id = ${u!.accountId}`;
    expect(a!.totpEnabledAt).toBeNull();
    expect(await ctx.services.sql`select 1 from recovery_codes where account_id = ${u!.accountId}`).toHaveLength(0);
    expect((await ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer(owner.token) })).statusCode).toBe(401);
    const [logged] = await ctx.services.sql<
      { details: Record<string, unknown> }[]
    >`select details from platform_audit_log where action = 'platform.two_factor_reset' and target = ${`account:${u!.accountId}`}`;
    expect(logged!.details).toMatchObject({ operator: OPERATOR });
  });

  it("tell the person what support did; no email, no reset and no unlocking (ADR 0305)", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const [u] = await ctx.services.sql<
      { accountId: string }[]
    >`select account_id from users where id = ${learner.user.id}`;
    const twoFactorOn = () =>
      ctx.services
        .sql`update accounts set totp_secret = ${Buffer.from("secret")}, totp_enabled_at = now() where id = ${u!.accountId}`;
    const twoFactor = async () =>
      (
        await ctx.services.sql<
          { on: boolean }[]
        >`select totp_enabled_at is not null as on from accounts where id = ${u!.accountId}`
      )[0]!.on;
    const key = `rl:login:${ctx.services.identities.hash(learner.user.email)}`;

    // The second step: the email names what was done, the ticket and the way to report it.
    await twoFactorOn();
    const sent = mailer().sent.length;
    expect(
      await run("reset_two_factor", { userId: learner.user.id, ticket: 4711, instruction: NO_ADMIN }),
    ).toMatchObject({ status: "done", result: { reset: true, told: true } });
    expect(await twoFactor()).toBe(false);
    const notice = mailer().last(learner.user.email)!;
    // The person, and the organisation's global administrator (ADR 0433).
    expect(mailer().sent.length).toBe(sent + 2);
    expect(notice.subject).toContain("reset your second sign-in step");
    expect(notice.text).toContain("Reference: support ticket #4711.");
    expect(notice.text).toContain("/help/tickets/new?category=complaint");
    // The unlocking and signing out are told too; no ticket, no reference.
    await ctx.services.redis.set(key, "99", "EX", 900);
    expect(await run("unlock", { userId: learner.user.id, instruction: NO_ADMIN })).toMatchObject({
      status: "done",
      result: { unlocked: true, told: true },
    });
    expect(mailer().last(learner.user.email)!.subject).toContain("lifted your sign-in lockout");
    expect(mailer().last(learner.user.email)!.text).not.toContain("Reference:");
    expect(await run("sign_out", { userId: learner.user.id, instruction: NO_ADMIN })).toMatchObject({
      status: "done",
      result: { signedOut: true, told: true },
    });
    expect(mailer().last(learner.user.email)!.subject).toContain("signed you out everywhere");
    // A ticket that isn't a number is refused.
    expect(await run("unlock", { userId: learner.user.id, ticket: "4711", instruction: NO_ADMIN })).toMatchObject({
      status: "failed",
      error: "validation_failed",
    });

    // The mail server refuses: the reset and the unlocking don't happen; signing out still does.
    const m = mailer();
    const send = m.send.bind(m);
    m.send = async () => {
      throw new Error("mail server down");
    };
    try {
      await twoFactorOn();
      expect(await run("reset_two_factor", { accountId: u!.accountId })).toMatchObject({
        status: "failed",
        error: "notice_failed",
      });
      expect(await twoFactor()).toBe(true);
      await ctx.services.redis.set(key, "99", "EX", 900);
      expect(await run("unlock", { accountId: u!.accountId })).toMatchObject({
        status: "failed",
        error: "notice_failed",
      });
      expect(await ctx.services.redis.get(key)).toBe("99");
      expect(await run("sign_out", { accountId: u!.accountId })).toMatchObject({
        status: "done",
        result: { signedOut: true, told: false },
      });
    } finally {
      m.send = send;
      await ctx.services.redis.del(key);
    }
    const [failed] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from platform_audit_log where action = 'platform.two_factor_reset' and target = ${`account:${u!.accountId}`}`;
    expect(failed!.n).toBe(1);
  });

  it("act on a member of an organisation only on its instruction, and tell its global administrators (ADR 0433)", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const outsider = await signup(ctx.app);
    // Without an instruction: refused, nothing done.
    expect(await run("sign_out", { userId: learner.user.id })).toMatchObject({
      status: "failed",
      error: "instruction_required",
    });
    expect(await run("set_owner", { tenantId: owner.user.tenantId, userId: learner.user.id })).toMatchObject({
      status: "failed",
      error: "instruction_required",
    });
    // A ticket counts only from a global administrator of this organisation, open, in the platform's queue.
    const ticket = async (reporter: AuthResponse, tenantId: string, status = "open") => {
      const [t] = await ctx.services.sql<{ number: number }[]>`
        insert into support_tickets (tenant_id, reporter_account_id, reporter_user_id, queue, subject, category, status)
        values (${tenantId}, (select account_id from users where id = ${reporter.user.id}), ${reporter.user.id}, 'platform', 'Please make Lena our owner', 'access', ${status})
        returning number`;
      return Number(t!.number);
    };
    expect(
      await run("set_owner", {
        tenantId: owner.user.tenantId,
        userId: learner.user.id,
        instruction: { ticket: await ticket(learner, owner.user.tenantId) },
      }),
    ).toMatchObject({ status: "failed", error: "instruction_invalid" });
    expect(
      await run("set_owner", {
        tenantId: owner.user.tenantId,
        userId: learner.user.id,
        instruction: { ticket: await ticket(outsider, outsider.user.tenantId) },
      }),
    ).toMatchObject({ status: "failed", error: "instruction_invalid" });
    expect(
      await run("set_owner", {
        tenantId: owner.user.tenantId,
        userId: learner.user.id,
        instruction: { ticket: await ticket(owner, owner.user.tenantId, "closed") },
      }),
    ).toMatchObject({ status: "failed", error: "instruction_invalid" });
    const good = await ticket(owner, owner.user.tenantId);
    const done = await run("set_owner", {
      tenantId: owner.user.tenantId,
      userId: learner.user.id,
      instruction: { ticket: good },
    });
    expect(done).toMatchObject({ status: "done", result: { ok: true, told: 1 } });
    const [roles] = await ctx.services.sql<
      { roles: string[] }[]
    >`select roles from users where id = ${learner.user.id}`;
    expect(roles!.roles).toContain("global_admin");
    // The organisation's audit keeps the instruction; its other global administrators get an email naming the ticket.
    const [entry] = await auditOf(owner.user.tenantId, "operator.owner_set");
    expect(entry!.details).toMatchObject({ operator: OPERATOR, instruction: { ticket: good } });
    const told = mailer().last(owner.user.email)!;
    expect(told.subject).toContain("the platform's support acted on a member's account");
    expect(told.text).toContain(`Reference: support ticket #${good}.`);
    // Without an administrator to reach, the note says how support checked it.
    expect(
      await run("unlock", {
        userId: learner.user.id,
        instruction: { exception: "no_reachable_admin", verification: "short" },
      }),
    ).toMatchObject({ status: "failed", error: "validation_failed" });
    expect(await run("unlock", { userId: learner.user.id, instruction: NO_ADMIN })).toMatchObject({ status: "done" });
    expect(mailer().last(owner.user.email)!.text).toContain(NO_ADMIN.verification);
  });

  // Signing out and resetting the second step, as set_owner above, only on the organisation's instruction.
  it("sign a member out or reset their second step only on the organisation's instruction, telling its other global administrators (ADR 0433)", async () => {
    const sql = ctx.services.sql;
    const owner = await signup(ctx.app);
    const second = await addUser(ctx.app, owner, "global_admin");
    const outsider = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const ticket = async (reporter: AuthResponse, tenant: string, { status = "open", queue = "platform" } = {}) => {
      const [t] = await sql<{ number: number }[]>`
        insert into support_tickets (tenant_id, reporter_account_id, reporter_user_id, queue, subject, category, status)
        values (${tenant}, (select account_id from users where id = ${reporter.user.id}), ${reporter.user.id}, ${queue}, 'Please act on Lena', 'access', ${status})
        returning number`;
      return Number(t!.number);
    };
    const totpOn = (who: AuthResponse) =>
      sql`update accounts set totp_secret = ${Buffer.from("secret")}, totp_enabled_at = now() where id = (select account_id from users where id = ${who.user.id})`;
    const totp = async (who: AuthResponse) =>
      (
        await sql<{ on: boolean }[]>`
      select totp_enabled_at is not null as on from accounts where id = (select account_id from users where id = ${who.user.id})`
      )[0]!.on;
    const me = async (who: AuthResponse) =>
      (await ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer(who.token) })).statusCode;
    const actedOn = "the platform's support acted on a member's account";
    /** Mails to these people (the test mailer keeps only the newest 200 of all). */
    const mailsTo = (...who: AuthResponse[]) =>
      mailer().sent.filter((m) => who.some((w) => w.user.email.toLowerCase() === m.to)).length;

    for (const kind of ["sign_out", "reset_two_factor"] as const) {
      const learner = await addUser(ctx.app, owner, "student");
      await totpOn(learner);
      // Sessions count in whole seconds: the learner's is older than the signing out below.
      await new Promise((r) => setTimeout(r, 1100));
      const mailsBefore = mailsTo(owner, second, learner);
      const unchanged = async () => {
        expect(await me(learner), kind).toBe(200);
        expect(await totp(learner), kind).toBe(true);
      };
      // 1. Without an instruction: refused, nothing done.
      expect(await run(kind, { userId: learner.user.id }), kind).toMatchObject({
        status: "failed",
        error: "instruction_required",
      });
      await unchanged();
      // 2. A ticket of a learner, of another organisation, a closed one, one in the organisation's own queue.
      const invalid = [
        await ticket(learner, tenantId),
        await ticket(outsider, outsider.user.tenantId),
        await ticket(owner, tenantId, { status: "closed" }),
        await ticket(owner, tenantId, { queue: "organisation" }),
      ];
      for (const t of invalid) {
        expect(await run(kind, { userId: learner.user.id, instruction: { ticket: t } }), `${kind} #${t}`).toMatchObject(
          { status: "failed", error: "instruction_invalid" },
        );
      }
      // 3. A note too short to say how support checked it.
      expect(
        await run(kind, {
          userId: learner.user.id,
          instruction: { exception: "no_reachable_admin", verification: "short" },
        }),
        kind,
      ).toMatchObject({ status: "failed", error: "validation_failed" });
      await unchanged();
      expect(mailsTo(owner, second, learner), kind).toBe(mailsBefore);

      // 4. A valid ticket: done, both global administrators told, the audit names the ticket.
      const good = await ticket(owner, tenantId);
      const done = await run(kind, { userId: learner.user.id, instruction: { ticket: good } });
      expect(done.status, `${kind}: ${done.errorDetail ?? ""}`).toBe("done");
      if (kind === "sign_out") expect(await me(learner)).toBe(401);
      else expect(await totp(learner)).toBe(false);
      const entries = await auditOf(
        tenantId,
        kind === "sign_out" ? "operator.signed_out_everywhere" : "operator.two_factor_reset",
      );
      expect(
        entries.map((e) => e.details),
        kind,
      ).toContainEqual(expect.objectContaining({ operator: OPERATOR, instruction: { ticket: good } }));
      for (const admin of [owner, second]) {
        const told = mailer().last(admin.user.email)!;
        expect(told.subject, kind).toContain(actedOn);
        expect(told.text, kind).toContain(`Reference: support ticket #${good}.`);
      }
    }

    // 5. On a global administrator: the others are told, not the person acted on.
    await totpOn(second);
    const onAdmin = await run("reset_two_factor", {
      userId: second.user.id,
      instruction: { ticket: await ticket(owner, tenantId) },
    });
    expect(onAdmin).toMatchObject({ status: "done" });
    const toSecond = mailer().sent.filter((m) => m.to === second.user.email && m.subject.includes(actedOn)).length;
    expect(toSecond).toBe(2); // the two from the learners above, none about themself
    expect(mailer().last(owner.user.email)!.subject).toContain(actedOn);

    // 6. No administrator to reach: a note of 30 characters or more, quoted in the administrators' mail.
    const learner = await addUser(ctx.app, owner, "student");
    expect(await run("sign_out", { userId: learner.user.id, instruction: NO_ADMIN })).toMatchObject({
      status: "done",
      result: { signedOut: true },
    });
    expect(mailer().last(owner.user.email)!.text).toContain(NO_ADMIN.verification);
  });

  // Never a suspended or erased membership, whoever instructs it.
  it("make no suspended or erased member the owner, even on a valid instruction", async () => {
    const sql = ctx.services.sql;
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const suspended = await addUser(ctx.app, owner, "student");
    const paused = await ctx.app.inject({
      method: "PUT",
      url: `/v1/admin/users/${suspended.user.id}/suspension`,
      headers: bearer(owner.token),
      payload: { suspended: true },
    });
    expect(paused.statusCode, paused.body).toBe(200);
    const erased = await addUser(ctx.app, owner, "student");
    await sql`update users set erased_at = now() where id = ${erased.user.id}`;
    const [t] = await sql<{ number: number }[]>`
      insert into support_tickets (tenant_id, reporter_account_id, reporter_user_id, queue, subject, category, status)
      values (${tenantId}, (select account_id from users where id = ${owner.user.id}), ${owner.user.id}, 'platform', 'Make them owner', 'access', 'open')
      returning number`;
    const instruction = { ticket: Number(t!.number) };
    const mailsTo = () =>
      mailer().sent.filter((m) => [owner, suspended, erased].some((w) => w.user.email.toLowerCase() === m.to)).length;
    const mails = mailsTo();
    expect(await run("set_owner", { tenantId, userId: suspended.user.id, instruction })).toMatchObject({
      status: "failed",
      error: "suspended",
    });
    expect(await run("set_owner", { tenantId, userId: erased.user.id, instruction })).toMatchObject({
      status: "failed",
      error: "not_found",
    });
    const rows = await sql<
      { roles: string[] }[]
    >`select roles from users where id in (${suspended.user.id}, ${erased.user.id})`;
    expect(rows.every((r) => !r.roles.includes("global_admin"))).toBe(true);
    expect(mailsTo()).toBe(mails);
    expect(await auditOf(tenantId, "operator.owner_set")).toEqual([]);
  });
});
