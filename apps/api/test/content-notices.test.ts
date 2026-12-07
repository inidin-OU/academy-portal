// Reporting content (DSA Art. 16), the community's statements for today's interventions and the organisation's page
// by its address. One part of the notice tests; deciding and the statements of reasons are in
// content-notices-decisions.test.ts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CommunityTopic, OrganisationNoticeView } from "@academy/contracts";
import type { MemoryMailer } from "../src/mail/mailer.js";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  operatorSession,
  publishOrganisation,
  signup,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";

let ctx: TestContext,
  owner: AuthResponse & { slug: string },
  trainer: AuthResponse,
  learner: AuthResponse,
  other: AuthResponse & { slug: string },
  otherLearner: AuthResponse;
/* oxlint-disable eslint/no-unused-vars -- the hook signs them all in; this part does not use each of them. */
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

describe("reporting content (Art. 16)", () => {
  it("reports a course, lesson and handout of the organisation; the organisation decides first; a receipt goes out", async () => {
    const { course, lo } = await draftCourse(ctx.app, trainer.token, "Meldbarer Kurs");
    await ctx.services.sql`update courses set status = 'published', access = 'organisation' where id = ${course.id}`;
    const [file] = await ctx.services.sql<
      { id: string }[]
    >`insert into course_files (tenant_id, course_id, name, size_bytes, storage_key, uploaded_by)
      values (${owner.user.tenantId}, ${course.id}, 'handout.pdf', 10, 'x', ${trainer.user.id}) returning id`;
    for (const [kind, id] of [
      ["course", course.id],
      ["lesson", lo.id],
      ["course_file", file!.id],
    ] as const) {
      const r = await report(learner, kind, id);
      expect(r.statusCode, r.body).toBe(201);
      const n = await notice(r.json().id);
      expect(n).toMatchObject({ handler: "organisation", status: "open", tenantId: owner.user.tenantId });
      expect(n.affectedAccountId).toBe(await accountOf(trainer));
      expect(n.receiptSentAt).not.toBeNull();
    }
    const receipt = lastMail(learner.user.email);
    expect(receipt.subject).toMatch(/^Your report #\d+: received$/);
    expect(receipt.text).toContain("handout.pdf");
    expect(receipt.text).toContain("inappropriate content (terms of use)");
    // The same report again updates the open one: no second receipt.
    const sent = mailer().sent.length;
    expect(
      (await report(learner, "course", course.id, { explanation: "Still not fit, and now with more detail." }))
        .statusCode,
    ).toBe(200);
    expect(mailer().sent.length).toBe(sent);
    // The other organisation sees none of it, and can't report it.
    expect((await report(otherLearner, "course", course.id)).statusCode).toBe(404);
    const otherAdmin = (await call(other, "GET", "/v1/organisation/content-notices")).json()
      .notices as OrganisationNoticeView[];
    expect(otherAdmin.some((x) => x.itemId === course.id)).toBe(false);
    // Learners don't see the organisation's queue; its administrators do, without the reporter's name.
    expect((await call(learner, "GET", "/v1/organisation/content-notices")).statusCode).toBe(403);
    const mine = (await call(owner, "GET", "/v1/organisation/content-notices")).json() as {
      notices: OrganisationNoticeView[];
      days: number;
    };
    expect(mine.days).toBe(7);
    const c = mine.notices.find((x) => x.itemId === course.id)!;
    expect(c).toMatchObject({
      kind: "course",
      source: "portal",
      status: "open",
      allowed: ["removed", "restricted", "no_action"],
    });
    expect(JSON.stringify(c)).not.toContain(learner.user.email);
  });

  it("refuses your own content, an unknown id, a category of the wrong ground and a missing good faith", async () => {
    const { course } = await draftCourse(ctx.app, trainer.token, "Eigener Kurs");
    await ctx.services.sql`update courses set status = 'published', access = 'organisation' where id = ${course.id}`;
    expect((await report(trainer, "course", course.id)).json().error).toBe("own_content");
    expect((await report(learner, "course", "00000000-0000-4000-8000-000000000000")).statusCode).toBe(404);
    expect((await report(learner, "course", course.id, { ground: "illegal" })).statusCode).toBe(400);
    expect((await report(learner, "course", course.id, { goodFaith: false })).statusCode).toBe(400);
    // A draft course a learner can't open doesn't exist for them.
    const { course: draft } = await draftCourse(ctx.app, trainer.token, "Entwurf");
    expect((await report(learner, "course", draft.id)).statusCode).toBe(404);
  });

  it("reports videos, presentations, mentoring files, profiles, messages and the organisation's page", async () => {
    const { course, lo } = await draftCourse(ctx.app, trainer.token, "Medienkurs");
    await ctx.services.sql`update courses set status = 'published', access = 'organisation' where id = ${course.id}`;
    const tenant = owner.user.tenantId;
    const [video] = await ctx.services.sql<
      { id: string }[]
    >`insert into video_assets (tenant_id, learning_object_id, status, original_filename, content_type, size_bytes, created_by, title)
      values (${tenant}, ${lo.id}, 'ready', 'clip.mp4', 'video/mp4', 10, ${trainer.user.id}, 'KI-Video') returning id`;
    const [deck] = await ctx.services.sql<
      { id: string }[]
    >`insert into presentations (tenant_id, kind, title, created_by) values (${tenant}, 'canvas', 'Folien', ${trainer.user.id}) returning id`;
    await ctx.services.sql`insert into learning_objects (tenant_id, module_id, type, title, position, content)
      select ${tenant}, module_id, 'presentation', 'Folien', 9, ${ctx.services.sql.json({ presentationId: deck!.id })} from learning_objects where id = ${lo.id}`;
    const [ws] = await ctx.services.sql<
      { id: string }[]
    >`insert into mentoring_workspaces (tenant_id, mentor_id, mentee_id) values (${tenant}, ${trainer.user.id}, ${learner.user.id}) returning id`;
    const [mf] = await ctx.services.sql<
      { id: string }[]
    >`insert into mentoring_files (tenant_id, workspace_id, uploaded_by, name, size_bytes, storage_key)
      values (${tenant}, ${ws!.id}, ${trainer.user.id}, 'notizen.txt', 5, 'y') returning id`;
    await ctx.services
      .sql`insert into mentor_profiles (user_id, tenant_id, headline, bio, active) values (${trainer.user.id}, ${tenant}, 'Mentor', '', true) on conflict (user_id) do update set active = true`;
    await ctx.services
      .sql`insert into trainer_profiles (user_id, tenant_id, listed, featured_position) values (${trainer.user.id}, ${tenant}, true, 1) on conflict (user_id) do update set listed = true, featured_position = 1`;
    for (const [kind, id] of [
      ["video", video!.id],
      ["presentation", deck!.id],
      ["mentoring_file", mf!.id],
      ["mentor_profile", trainer.user.id],
      ["trainer_profile", trainer.user.id],
    ] as const) {
      const r = await report(learner, kind, id);
      expect(r.statusCode, `${kind}: ${r.body}`).toBe(201);
      expect((await report(otherLearner, kind, id)).statusCode, kind).toBe(404);
    }
    // A message: only its conversation's members report it, and the text goes with the report.
    const started = await call(owner, "POST", "/v1/inbox", {
      recipientIds: [learner.user.id],
      subject: "Hallo",
      body: "Eine unfreundliche Nachricht",
    });
    expect(started.statusCode, started.body).toBe(201);
    const [msg] = await ctx.services.sql<
      { id: string }[]
    >`select id from messages where author_id = ${owner.user.id} order by created_at desc limit 1`;
    expect((await report(trainer, "message", msg!.id)).statusCode).toBe(404);
    const m = await report(learner, "message", msg!.id, { ground: "illegal", category: "illegal_hate_violence" });
    expect(m.statusCode, m.body).toBe(201);
    expect((await notice(m.json().id)).itemExcerpt).toBe("Eine unfreundliche Nachricht");
    // A published organisation's page and its listed trainers: anyone signed in, also a free learner.
    expect((await report(free1, "organisation", tenant)).statusCode).toBe(404);
    await publishOrganisation(ctx.app, owner);
    expect((await report(free1, "organisation", tenant)).statusCode).toBe(201);
    expect((await report(free1, "trainer_profile", trainer.user.id)).statusCode).toBe(201);
  });
});

describe("statements for today's interventions in the community", () => {
  it("tells the author of a hidden post, a muted person and the author of a removed post why", async () => {
    const created = await call(owner, "POST", "/v1/community/areas", { kind: "organisation", title: "Moderiert" });
    const areaId = created.json().area.id as string;
    const topic = (
      await call(learner, "POST", "/v1/community/topics", { areaId, title: "Ärger", body: "Ein grober Beitrag" })
    ).json() as CommunityTopic;
    const postId = topic.posts[0]!.id;
    // The community's own report, now with the dialog's fields: a notice of the organisation.
    const rep = await call(trainer, "POST", `/v1/community/posts/${postId}/report`, {
      reason: "Rude to other learners here.",
      ground: "terms",
      category: "terms_harassment",
      goodFaith: true,
    });
    expect(rep.statusCode, rep.body).toBe(201);
    const [n] = await ctx.services.sql<
      { id: string; handler: string }[]
    >`select id, handler from content_notices where item_id = ${postId}`;
    expect(n!.handler).toBe("organisation");
    const reports = (await call(owner, "GET", "/v1/community/reports")).json().reports as {
      id: string;
      postId: string;
    }[];
    const r = reports.find((x) => x.postId === postId)!;
    expect(
      (await call(owner, "POST", `/v1/community/reports/${r.id}/resolve`, { outcome: "hidden" })).json().error,
    ).toBe("reason_required");
    expect(
      (
        await call(owner, "POST", `/v1/community/reports/${r.id}/resolve`, {
          outcome: "hidden",
          facts: "Insults other learners.",
          rule: "Community rules § 2",
        })
      ).statusCode,
    ).toBe(200);
    const hidden = lastMail(learner.user.email);
    expect(hidden.text).toContain("hidden your post");
    expect(hidden.text).toContain("Insults other learners.");
    expect(await notice(n!.id)).toMatchObject({ status: "decided", decision: "restricted" });
    expect(lastMail(trainer.user.email).text).toContain("Who can see the content was restricted.");
    // Muting: the reason stored with it now reaches the person, with its end.
    expect(
      (
        await call(owner, "POST", `/v1/community/areas/${areaId}/mutes`, {
          accountId: await accountOf(learner),
          days: 3,
          reason: "Cool-off after insults.",
        })
      ).statusCode,
    ).toBe(201);
    const muted = lastMail(learner.user.email);
    expect(muted.text).toContain("stopped you posting in an area");
    expect(muted.text).toContain("Cool-off after insults.");
    expect(muted.text).toMatch(/until /);
    await call(owner, "DELETE", `/v1/community/areas/${areaId}/mutes/${await accountOf(learner)}`);
    // A moderator removing someone else's post says why.
    const t2 = (
      await call(learner, "POST", "/v1/community/topics", { areaId, title: "Zweiter", body: "Noch einer" })
    ).json() as CommunityTopic;
    expect((await call(owner, "DELETE", `/v1/community/posts/${t2.posts[0]!.id}`)).json().error).toBe(
      "reason_required",
    );
    expect(
      (
        await call(owner, "DELETE", `/v1/community/posts/${t2.posts[0]!.id}`, {
          reason: "Duplicate of a removed post.",
        })
      ).statusCode,
    ).toBe(200);
    expect(lastMail(learner.user.email).text).toContain("removed your content");
    // Deleting one's own post is no measure: no statement.
    const before = mailer().sent.length;
    const t3 = (
      await call(learner, "POST", "/v1/community/topics", { areaId, title: "Dritter", body: "Mein eigener" })
    ).json() as CommunityTopic;
    expect((await call(learner, "DELETE", `/v1/community/posts/${t3.posts[0]!.id}`)).statusCode).toBe(200);
    expect(
      mailer()
        .sent.slice(before)
        .some((m) => m.subject.includes("a decision about")),
    ).toBe(false);
  });

  it("lists the person's own reports, never someone else's", async () => {
    const mine = (await call(learner, "GET", "/v1/content-notices/mine")).json().notices as {
      kind: string;
      status: string;
    }[];
    expect(mine.length).toBeGreaterThan(3);
    expect((await call(otherLearner, "GET", "/v1/content-notices/mine")).json().notices).toHaveLength(0);
    expect((await call(platform, "GET", "/v1/content-notices/mine")).statusCode).toBe(200);
  });
});

describe("the organisation's page by its address, and who sees the organisation's reports", () => {
  it("reports a public page by its slug; another organisation sees none of the reports; the administrators get a to-do", async () => {
    await publishOrganisation(ctx.app, owner);
    const free3 = await freeLearner("free3");
    const bySlug = await call(free3, "POST", "/v1/content-notices", {
      kind: "organisation",
      slug: owner.slug,
      ground: "terms",
      category: "terms_misleading",
      explanation: "The page promises a certificate it doesn't give.",
      goodFaith: true,
    });
    expect(bySlug.statusCode, bySlug.body).toBe(201);
    const n = await notice(bySlug.json().id);
    expect(n.tenantId).toBe(owner.user.tenantId);
    expect(n.handler).toBe("organisation");
    // An unknown address answers as an unknown id; only an organisation's page goes by its address.
    expect(
      (
        await call(free3, "POST", "/v1/content-notices", {
          kind: "organisation",
          slug: "no-such-organisation-here",
          ground: "terms",
          category: "terms_other",
          explanation: "Something is wrong here.",
          goodFaith: true,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await call(free3, "POST", "/v1/content-notices", {
          kind: "course",
          slug: owner.slug,
          ground: "terms",
          category: "terms_other",
          explanation: "Something is wrong here.",
          goodFaith: true,
        })
      ).statusCode,
    ).toBe(400);
    // The organisation's administrators see their reports and a to-do; another organisation sees none of them.
    const mine = (await call(owner, "GET", "/v1/organisation/content-notices")).json()
      .notices as OrganisationNoticeView[];
    expect(mine.some((x) => x.id === bySlug.json().id)).toBe(true);
    expect((await call(owner, "GET", "/v1/admin/todos")).json().todos).toContainEqual({ kind: "content_notices_open" });
    const theirs = (await call(other, "GET", "/v1/organisation/content-notices")).json()
      .notices as OrganisationNoticeView[];
    expect(theirs.some((x) => x.id === bySlug.json().id)).toBe(false);
    expect(
      (
        await call(other, "POST", `/v1/organisation/content-notices/${bySlug.json().id}/decide`, {
          decision: "no_action",
          facts: "Looked at it, all fine here.",
        })
      ).statusCode,
    ).toBe(404);
    // Members who don't run the organisation see no reports.
    expect((await call(learner, "GET", "/v1/organisation/content-notices")).statusCode).toBe(403);
  });
});
