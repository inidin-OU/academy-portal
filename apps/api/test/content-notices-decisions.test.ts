// Deciding notices and the statements of reasons (DSA Art. 16(5), 17): the organisation first, the platform after the
// deadline, the console's emailed notices and account measures. One part of the notice tests (see
// content-notices.test.ts).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CommunityBoard, CommunityTopic, OrganisationNoticeView } from "@academy/contracts";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { sweepNotices } from "../src/notices/notices.js";
import { NOTICE_DAYS_KEY, noticeOrganisationDays } from "../src/notices/deadline.js";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  operatorSession,
  platformJobRunner,
  runPlatformJob,
  signup,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";

/* oxlint-disable eslint/no-unused-vars -- the hook signs them all in; this part does not use each of them. */
let ctx: TestContext,
  owner: AuthResponse & { slug: string },
  trainer: AuthResponse,
  learner: AuthResponse,
  other: AuthResponse & { slug: string },
  otherLearner: AuthResponse;
let free1: AuthResponse & { accountId: string },
  free2: AuthResponse & { accountId: string },
  platform: AuthResponse & { accountId: string };
/* oxlint-enable eslint/no-unused-vars */
const IP = "198.51.100.77";
const mailer = () => ctx.services.mailer as MemoryMailer;
const call = (
  u: AuthResponse,
  method: "GET" | "POST" | "DELETE" | "PATCH",
  url: string,
  payload?: Record<string, unknown>,
) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(u.token),
    remoteAddress: IP,
    ...(payload === undefined ? {} : { payload }),
  });
const report = (u: AuthResponse, kind: string, id: string, more: Record<string, unknown> = {}) =>
  call(u, "POST", "/v1/content-notices", {
    kind,
    id,
    ground: "terms",
    category: "terms_inappropriate",
    explanation: "This is not fit for the course at all.",
    goodFaith: true,
    ...more,
  });
const notice = async (id: string) =>
  (
    await ctx.services.sql<
      {
        handler: string;
        status: string;
        tenantId: string | null;
        affectedAccountId: string | null;
        itemExcerpt: string | null;
        ref: string;
        receiptSentAt: Date | null;
        decision: string | null;
      }[]
    >`
  select handler, status, tenant_id, affected_account_id, item_excerpt, ref, receipt_sent_at, decision from content_notices where id = ${id}`
  )[0]!;
const accountOf = async (u: AuthResponse) =>
  (await ctx.services.sql<{ accountId: string }[]>`select account_id from users where id = ${u.user.id}`)[0]!.accountId;
const lastMail = (email: string) => mailer().last(email)!;

async function freeLearner(name: string) {
  const email = `${uniqueSlug(name)}@notices.test`;
  const s = await operatorSession(ctx, email, IP);
  return {
    ...s,
    accountId: (await ctx.services.sql<{ id: string }[]>`select id from accounts where email = ${email}`)[0]!.id,
  };
}

beforeAll(async () => {
  ctx = await createTestApp();
  owner = await signup(ctx.app);
  trainer = await addUser(ctx.app, owner, "trainer", IP);
  learner = await addUser(ctx.app, owner, "student", IP);
  other = await signup(ctx.app);
  otherLearner = await addUser(ctx.app, other, "student", IP);
  free1 = await freeLearner("free1");
  free2 = await freeLearner("free2");
  platform = await freeLearner("free3");
}, 180000);
afterAll(async () => {
  await ctx?.close();
});

describe("deciding and the statements of reasons (Art. 16(5), 17)", () => {
  it("lets the organisation's administrators decide: the reporter is told, the author gets every part of the statement", async () => {
    const { course } = await draftCourse(ctx.app, trainer.token, "Zu entscheiden");
    await ctx.services
      .sql`update courses set status = 'published', access = 'organisation', listed_publicly = true where id = ${course.id}`;
    const id = (await report(learner, "course", course.id)).json().id as string;
    expect(
      (
        await call(learner, "POST", `/v1/organisation/content-notices/${id}/decide`, {
          decision: "removed",
          facts: "Off-topic advertising in the course.",
          ground: "terms",
          rule: "Terms § 5",
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call(owner, "POST", `/v1/organisation/content-notices/${id}/decide`, {
          decision: "account_suspended",
          facts: "Off-topic advertising in the course.",
          ground: "terms",
          rule: "Terms § 5",
        })
      ).json().error,
    ).toBe("platform_decision");
    expect(
      (
        await call(owner, "POST", `/v1/organisation/content-notices/${id}/decide`, {
          decision: "restricted",
          facts: "Off-topic advertising in the course.",
        })
      ).json().error,
    ).toBe("ground_required");
    const d = await call(owner, "POST", `/v1/organisation/content-notices/${id}/decide`, {
      decision: "restricted",
      facts: "Off-topic advertising in the course.",
      ground: "terms",
      rule: "Terms of use § 5 (advertising)",
    });
    expect(d.statusCode, d.body).toBe(200);
    expect(
      (
        await ctx.services.sql<
          { listed: boolean }[]
        >`select listed_publicly as listed from courses where id = ${course.id}`
      )[0]!.listed,
    ).toBe(false);
    expect(await notice(id)).toMatchObject({ status: "decided", decision: "restricted" });
    const told = lastMail(learner.user.email);
    expect(told.subject).toMatch(/: decision$/);
    expect(told.text).toContain("Who can see the content was restricted.");
    expect(told.text).toContain("Off-topic advertising in the course.");
    const st = lastMail(trainer.user.email);
    expect(st.subject).toContain("a decision about “Zu entscheiden”");
    expect(st.text).toContain("restricted who can see your content");
    expect(st.text).toContain("Facts and reasons: Off-topic advertising in the course.");
    expect(st.text).toMatch(/This follows a report about the content \(notice #\d+\)\./);
    expect(st.text).toContain("Ground: our terms of use, Terms of use § 5 (advertising).");
    expect(st.text).toContain("Automated means: none; a person decided.");
    expect(st.text).toContain("take the matter to a court");
    expect(st.text).toContain("/help/tickets/new?category=complaint");
    // Decided once: not again by the organisation.
    expect(
      (
        await call(owner, "POST", `/v1/organisation/content-notices/${id}/decide`, {
          decision: "no_action",
          facts: "Changed our mind about it.",
        })
      ).json().error,
    ).toBe("notice_decided");
    const [rec] = await ctx.services.sql<
      { action: string; decidedBy: string; sentAt: Date | null }[]
    >`select action, decided_by, sent_at from statements_of_reasons where notice_id = ${id}`;
    expect(rec).toMatchObject({ action: "visibility_restricted", decidedBy: "organisation" });
    expect(rec!.sentAt).not.toBeNull();
  });

  it("removes into the trash for good: nobody restores what was removed on a decision", async () => {
    const { course, lo } = await draftCourse(ctx.app, trainer.token, "Mit Lektion");
    await ctx.services.sql`update courses set status = 'published', access = 'organisation' where id = ${course.id}`;
    const id = (await report(learner, "lesson", lo.id)).json().id as string;
    expect(
      (
        await call(owner, "POST", `/v1/organisation/content-notices/${id}/decide`, {
          decision: "removed",
          facts: "The lesson copies a book chapter.",
          ground: "law",
          rule: "Copyright Act § 13",
        })
      ).statusCode,
    ).toBe(200);
    const [t] = await ctx.services.sql<
      { id: string; moderated: boolean }[]
    >`select id, moderated from trash_items where item_id = ${lo.id}`;
    expect(t!.moderated).toBe(true);
    const list = await call(owner, "GET", "/v1/admin/trash");
    expect(list.statusCode).toBe(200);
    expect(list.body).not.toContain(t!.id);
    expect((await call(trainer, "POST", `/v1/trash/${t!.id}/restore`)).statusCode).toBe(404);
    expect(lastMail(trainer.user.email).text).toContain("Ground: the law, Copyright Act § 13.");
  });

  it("passes what the organisation leaves open to the platform's team after its days", async () => {
    const { course } = await draftCourse(ctx.app, trainer.token, "Liegt zu lange");
    await ctx.services.sql`update courses set status = 'published', access = 'organisation' where id = ${course.id}`;
    const id = (await report(learner, "course", course.id)).json().id as string;
    await ctx.services.sql`update content_notices set received_at = now() - interval '8 days' where id = ${id}`;
    const r = await sweepNotices(
      { sql: ctx.services.sql, redis: ctx.services.redis, mailer: ctx.services.mailer, config: ctx.config },
      7,
    );
    expect(r.escalated).toBeGreaterThanOrEqual(1);
    expect((await notice(id)).handler).toBe("platform");
    expect(
      (
        await call(owner, "POST", `/v1/organisation/content-notices/${id}/decide`, {
          decision: "no_action",
          facts: "We looked at it and kept it.",
        })
      ).json().error,
    ).toBe("notice_escalated");
    const listed = (
      (await call(owner, "GET", "/v1/organisation/content-notices")).json().notices as OrganisationNoticeView[]
    ).find((n) => n.id === id)!;
    expect(listed).toMatchObject({ handler: "platform", allowed: [] });
    expect(listed.escalatedAt).not.toBeNull();
  });

  it("takes the deadline from the platform's settings, which the console seeds and changes; the configuration is only the fallback", async () => {
    const sql = ctx.services.sql;
    const before = await sql<{ value: unknown }[]>`select value from platform_settings where key = ${NOTICE_DAYS_KEY}`;
    try {
      await sql`delete from platform_settings where key = ${NOTICE_DAYS_KEY}`;
      // Missing (the console has not run yet): the configuration's value counts, and nothing is written.
      expect(await noticeOrganisationDays(sql, 7)).toBe(7);
      expect(await sql`select 1 from platform_settings where key = ${NOTICE_DAYS_KEY}`).toHaveLength(0);
      // The value the console set.
      await sql`insert into platform_settings (key, value) values (${NOTICE_DAYS_KEY}, '12'::jsonb)`;
      expect(await noticeOrganisationDays(sql, 7)).toBe(12);
      // Out of bounds or not a number: the start value.
      await sql`update platform_settings set value = '"x"'::jsonb where key = ${NOTICE_DAYS_KEY}`;
      expect(await noticeOrganisationDays(sql, 7)).toBe(7);
      await sql`update platform_settings set value = '90'::jsonb where key = ${NOTICE_DAYS_KEY}`;
      expect(await noticeOrganisationDays(sql, 7)).toBe(7);
      // The organisation's list shows the stored days and the due date from them.
      await sql`update platform_settings set value = '3'::jsonb where key = ${NOTICE_DAYS_KEY}`;
      const { course } = await draftCourse(ctx.app, trainer.token, "Drei Tage Frist");
      await sql`update courses set status = 'published', access = 'organisation' where id = ${course.id}`;
      const id = (await report(learner, "course", course.id)).json().id as string;
      const list = (await call(owner, "GET", "/v1/organisation/content-notices")).json() as {
        days: number;
        notices: OrganisationNoticeView[];
      };
      expect(list.days).toBe(3);
      const n = list.notices.find((x) => x.id === id)!;
      expect(new Date(n.dueAt!).getTime() - new Date(n.receivedAt).getTime()).toBe(3 * 86_400_000);
    } finally {
      await sql`delete from platform_settings where key = ${NOTICE_DAYS_KEY}`;
      if (before[0])
        await sql`insert into platform_settings (key, value) values (${NOTICE_DAYS_KEY}, ${sql.json(before[0].value as never)})`;
    }
  });

  it("enters an emailed notice in the console and decides it there: receipt, decision, suspension with its statement", async () => {
    const area = ((await (await call(free1, "GET", "/v1/community")).json()) as CommunityBoard).areas.find(
      (a) => a.kind === "general" && !a.moderatorsPost,
    )!;
    const topic = (
      await call(free2, "POST", "/v1/community/topics", {
        areaId: area.id,
        title: "Billige Uhren",
        body: "Kauft hier: spam.example",
      })
    ).json() as CommunityTopic;
    const postId = topic.posts[0]!.id;
    // Reported through the shared dialog: the community's moderators see it too.
    expect((await report(free1, "community_post", postId, { category: "terms_spam" })).statusCode).toBe(201);
    const [cr] = await ctx.services.sql<
      { noticeId: string | null }[]
    >`select notice_id from community_reports where post_id = ${postId}`;
    expect(cr!.noticeId).not.toBeNull();
    const runner = platformJobRunner(ctx);
    const entered = await runPlatformJob(ctx, runner, "content_notice_enter", {
      reporterName: "Rita Rechte",
      reporterEmail: "Rita@Rights.example",
      kind: "community_post",
      itemId: postId,
      ground: "illegal",
      category: "illegal_scam_fraud",
      explanation: "This post sells counterfeit watches.",
      goodFaith: true,
      receivedAt: new Date(Date.now() - 3600_000).toISOString(),
    });
    expect(entered.status, entered.errorDetail ?? "").toBe("done");
    expect(entered.result).toMatchObject({ handler: "platform", receiptSent: true });
    expect(lastMail("rita@rights.example").subject).toMatch(/: received$/);
    // A free learner's public post is the platform's to decide; the community's moderators see it as well.
    const noticeId = entered.result!.noticeId as string;
    expect((await notice(noticeId)).itemExcerpt).toContain("spam.example");
    const bad = await runPlatformJob(ctx, runner, "content_notice_decide", {
      noticeId,
      decision: "account_suspended",
      facts: "Counterfeit goods offered for sale.",
    });
    expect(bad.error).toBe("ground_required");
    const done = await runPlatformJob(ctx, runner, "content_notice_decide", {
      noticeId,
      decision: "account_suspended",
      facts: "Counterfeit goods offered for sale.",
      ground: "law",
      rule: "Trademarks Act § 14",
      until: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    });
    expect(done.status, done.errorDetail ?? "").toBe("done");
    expect(done.result).toMatchObject({ reporterTold: true, statementSent: true });
    expect(lastMail("rita@rights.example").text).toContain("The account was suspended.");
    const st = lastMail(free2.user.email);
    expect(st.text).toContain("suspended your account");
    expect(st.text).toMatch(/It applies on the whole Academy until /);
    // Suspended: the session ends at once, and signing in again is refused.
    expect((await call(free2, "GET", "/v1/community")).statusCode).toBe(401);
    const again = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/login",
      remoteAddress: IP,
      payload: { email: free2.user.email, password: "Operator pass phrase 7!" },
    });
    expect(again.json().error).toBe("account_suspended");
    // Lifted: back in.
    expect(
      (
        await runPlatformJob(ctx, runner, "account_moderation_lift", {
          accountId: free2.accountId,
          note: "Review: the seller was impersonated.",
        })
      ).status,
    ).toBe("done");
    const back = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/login",
      remoteAddress: IP,
      payload: { email: free2.user.email, password: "Operator pass phrase 7!" },
    });
    expect(back.statusCode, back.body).toBe(200);
  });

  it("restricts an account outside a notice: no posting, no messages, with a statement", async () => {
    const runner = platformJobRunner(ctx);
    const accountId = await accountOf(learner);
    const r = await runPlatformJob(ctx, runner, "account_moderation", {
      accountId,
      kind: "restricted",
      facts: "Repeated insults in messages to trainers.",
      ground: "terms",
      rule: "Terms of use § 6",
    });
    expect(r.status, r.errorDetail ?? "").toBe("done");
    expect(lastMail(learner.user.email).text).toContain("restricted your account: you can't post or send messages");
    expect(lastMail(learner.user.email).text).toContain("This follows our own review, not a report.");
    const sent = await call(learner, "POST", "/v1/inbox", {
      recipientIds: [owner.user.id],
      subject: "Noch was",
      body: "Hallo",
    });
    expect(sent.json().error).toBe("account_restricted");
    expect(
      (await runPlatformJob(ctx, runner, "account_moderation_lift", { accountId, note: "Apologised; lifted." })).status,
    ).toBe("done");
    expect(
      (await runPlatformJob(ctx, runner, "account_moderation_lift", { accountId, note: "Apologised; lifted." })).error,
    ).toBe("not_restricted");
  });
});
