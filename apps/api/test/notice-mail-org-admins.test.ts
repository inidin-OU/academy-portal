import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CommunityBoard, CommunityTopic, OrganisationNoticeView } from "@academy/contracts";
import type { Mail, Mailer } from "../src/mail/mailer.js";
import { mailOrganisationAdmins, sweepNotices } from "../src/notices/notices.js";
import { forgetTwoFactor } from "../src/auth/two-factor.js";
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

/*
 * The mail to an organisation's administrators for each new notice about its content (ADR 0351):
 * one per notice and administrator, in their language, with the kind and the time only; nothing to
 * an organisation for the platform's own areas; emailed notices entered in the console too; a
 * second run sends nothing; a refused mail is tried again by the sweep. Notices of child sexual abuse
 * material are the platform's alone: no mail, not in the organisation's list.
 */

/** Keeps every mail (the test mailer keeps the last 200 only). */
class UnboundedMailer implements Mailer {
  readonly sent: Mail[] = [];
  fail = false;
  async send(mail: Mail) {
    if (this.fail) throw new Error("mail server refused");
    this.sent.push(mail);
  }
}

let ctx: TestContext,
  owner: AuthResponse & { slug: string },
  admin2: AuthResponse,
  trainer: AuthResponse,
  learner: AuthResponse;
const IP = "198.51.100.78";
const REPORTER = "Rosa Reporterin";
const EXPLANATION = "Diese Erklärung bleibt hinter der Anmeldung.";
const COURSE = "Kurs mit geheimem Titel";
/** Every mail the portal sends in this file, through the app's own mailer as well. */
const tap: Mail[] = [];
const call = (u: AuthResponse, method: "GET" | "POST", url: string, payload?: Record<string, unknown>) =>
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
    explanation: EXPLANATION,
    goodFaith: true,
    ...more,
  });
const adminMails = (mails: Mail[], email: string) =>
  mails.filter((m) => m.to === email.toLowerCase() && m.text.includes("/admin/reported-content"));
const deps = (mailer: Mailer) => ({ sql: ctx.services.sql, redis: ctx.services.redis, mailer, config: ctx.config });
let courseId: string;

beforeAll(async () => {
  ctx = await createTestApp();
  const m = ctx.services.mailer;
  const send = m.send.bind(m);
  m.send = async (mail) => {
    tap.push(mail);
    await send(mail);
  };
  owner = await signup(ctx.app);
  admin2 = await addUser(ctx.app, owner, "org_admin", IP);
  trainer = await addUser(ctx.app, owner, "trainer", IP);
  learner = await addUser(ctx.app, owner, "student", IP);
  await ctx.services.sql`update users set locale = 'de' where id = ${admin2.user.id}`;
  await ctx.services
    .sql`update accounts set name = ${REPORTER} where id = (select account_id from users where id = ${learner.user.id})`;
  const { course } = await draftCourse(ctx.app, trainer.token, COURSE);
  await ctx.services.sql`update courses set status = 'published', access = 'organisation' where id = ${course.id}`;
  courseId = course.id;
}, 180000);
afterAll(async () => {
  await ctx?.close();
});

describe("the mail to an organisation's administrators for each notice (ADR 0351)", () => {
  it("mails each administrator once, in their language, with the kind and the time and nothing of the reporter or the content", async () => {
    // The time is the administrator's, in their zone with its name (ADR 0535 addendum Z6).
    await ctx.services.sql`update accounts set time_zone = 'Asia/Tokyo'
      where id = (select account_id from users where id = ${owner.user.id})`;
    const before = tap.length;
    const r = await report(learner, "course", courseId);
    expect(r.statusCode, r.body).toBe(201);
    const mails = tap.slice(before);
    const en = adminMails(mails, owner.user.email),
      de = adminMails(mails, admin2.user.email);
    expect(en).toHaveLength(1);
    expect(de).toHaveLength(1);
    expect(en[0]!.subject).toMatch(/: new report about content$/);
    expect(en[0]!.text).toContain("Content type: Course");
    expect(en[0]!.text).toMatch(/ \(Asia\/Tokyo\)\./);
    expect(en[0]!.text).toContain(`${ctx.config.webUrl}/admin/reported-content`);
    expect(de[0]!.subject).toMatch(/: neue Meldung zu einem Inhalt$/);
    expect(de[0]!.text).toContain("Art des Inhalts: Kurs");
    expect(de[0]!.html).toContain('<html lang="de"');
    for (const mail of [...en, ...de]) {
      for (const secret of [REPORTER, learner.user.email, EXPLANATION, COURSE, "inappropriate", "unangemessen"]) {
        expect(mail.text.toLowerCase()).not.toContain(secret.toLowerCase());
        expect(mail.html.toLowerCase()).not.toContain(secret.toLowerCase());
      }
      expect(mail.text).not.toMatch(/token=|[?&]t=/);
    }
    // Trainers and learners get no such mail; the reporter gets only the receipt.
    expect(adminMails(mails, trainer.user.email)).toHaveLength(0);
    expect(adminMails(mails, learner.user.email)).toHaveLength(0);
    const [n] = await ctx.services.sql<
      { adminsMailedAt: Date | null }[]
    >`select admins_mailed_at from content_notices where id = ${r.json().id}`;
    expect(n!.adminsMailedAt).not.toBeNull();
  });

  it("doesn't mail twice when the notice is processed again or reported again", async () => {
    const own = new UnboundedMailer();
    const { course } = await draftCourse(ctx.app, trainer.token, "Zweimal");
    await ctx.services.sql`update courses set status = 'published', access = 'organisation' where id = ${course.id}`;
    const before = tap.length;
    const id = (await report(learner, "course", course.id)).json().id as string;
    expect(adminMails(tap.slice(before), owner.user.email)).toHaveLength(1);
    // The same person's report again updates the open notice: no second mail.
    expect(
      (await report(learner, "course", course.id, { explanation: "Noch einmal, mit mehr Einzelheiten dazu." }))
        .statusCode,
    ).toBe(200);
    expect(await mailOrganisationAdmins(deps(own), id)).toBe(true);
    await sweepNotices(deps(own), 7);
    expect(adminMails(tap.slice(before), owner.user.email)).toHaveLength(1);
    expect(adminMails(own.sent, owner.user.email)).toHaveLength(0);
    expect(adminMails(own.sent, admin2.user.email)).toHaveLength(0);
  });

  it("tries a refused mail again in the sweep, and then only once", async () => {
    const own = new UnboundedMailer();
    const { course } = await draftCourse(ctx.app, trainer.token, "Abgelehnt");
    await ctx.services.sql`update courses set status = 'published', access = 'organisation' where id = ${course.id}`;
    // A notice whose first mail the mail server refused.
    const id = (await report(learner, "course", course.id)).json().id as string;
    await ctx.services.sql`update content_notices set admins_mailed_at = null where id = ${id}`;
    own.fail = true;
    expect(await mailOrganisationAdmins(deps(own), id)).toBe(false);
    const [n] = await ctx.services.sql<
      { adminsMailedAt: Date | null; adminsMailAttempts: number }[]
    >`select admins_mailed_at, admins_mail_attempts from content_notices where id = ${id}`;
    expect(n).toMatchObject({ adminsMailedAt: null, adminsMailAttempts: 1 });
    own.fail = false;
    await sweepNotices(deps(own), 7);
    await sweepNotices(deps(own), 7);
    expect(adminMails(own.sent, owner.user.email)).toHaveLength(1);
    expect(adminMails(own.sent, admin2.user.email)).toHaveLength(1);
  });

  it("mails the administrators for a notice entered in the console about the organisation's content", async () => {
    const own = new UnboundedMailer();
    const runner = platformJobRunner(ctx, { mailer: own });
    const entered = await runPlatformJob(ctx, runner, "content_notice_enter", {
      reporterName: "Erika Extern",
      reporterEmail: "erika@extern.example",
      kind: "course",
      itemId: courseId,
      ground: "illegal",
      category: "illegal_privacy",
      explanation: "Eine gemailte Meldung mit Einzelheiten.",
      goodFaith: true,
      receivedAt: new Date(Date.now() - 600_000).toISOString(),
    });
    expect(entered.status, entered.errorDetail ?? "").toBe("done");
    expect(entered.result).toMatchObject({ handler: "organisation" });
    const en = adminMails(own.sent, owner.user.email);
    expect(en).toHaveLength(1);
    expect(adminMails(own.sent, admin2.user.email)).toHaveLength(1);
    for (const secret of ["Erika", "erika@extern.example", "gemailte Meldung", COURSE, "breach of privacy"])
      expect(en[0]!.text).not.toContain(secret);
  });

  it("mails no organisation for a notice the platform handles (its public community areas)", async () => {
    const email = (n: string) => `${uniqueSlug(n)}@notices-admins.test`;
    const free1 = await operatorSession(ctx, email("free1"), IP),
      free2 = await operatorSession(ctx, email("free2"), IP);
    const area = ((await (await call(free1, "GET", "/v1/community")).json()) as CommunityBoard).areas.find(
      (a) => a.kind === "general" && !a.moderatorsPost,
    )!;
    const topic = (
      await call(free2, "POST", "/v1/community/topics", {
        areaId: area.id,
        title: "Öffentlich",
        body: "Ein Beitrag im öffentlichen Bereich",
      })
    ).json() as CommunityTopic;
    const before = tap.length;
    const r = await report(free1, "community_post", topic.posts[0]!.id, { category: "terms_spam" });
    expect(r.statusCode, r.body).toBe(201);
    const [n] = await ctx.services.sql<
      { handler: string; adminsMailedAt: Date | null }[]
    >`select handler, admins_mailed_at from content_notices where id = ${r.json().id}`;
    expect(n).toMatchObject({ handler: "platform", adminsMailedAt: null });
    const own = new UnboundedMailer();
    expect(await mailOrganisationAdmins(deps(own), r.json().id)).toBe(true);
    await sweepNotices(deps(own), 7);
    expect([...tap.slice(before), ...own.sent].filter((m) => m.text.includes("/admin/reported-content"))).toHaveLength(
      0,
    );
  });
});

describe("notices of child sexual abuse material are the platform's alone (ADR 0351)", () => {
  const childSafety = { ground: "illegal", category: "illegal_child_safety" };
  const orgList = async () =>
    (await call(owner, "GET", "/v1/organisation/content-notices")).json().notices as OrganisationNoticeView[];

  it("routes a report about the organisation's content to the platform: no mail to the organisation, not in its list, not its to decide", async () => {
    const { course } = await draftCourse(ctx.app, trainer.token, "Nur Plattform");
    await ctx.services.sql`update courses set status = 'published', access = 'organisation' where id = ${course.id}`;
    const before = tap.length;
    const r = await report(learner, "course", course.id, childSafety);
    expect(r.statusCode, r.body).toBe(201);
    const id = r.json().id as string;
    const [n] = await ctx.services.sql<
      { handler: string; tenantId: string | null; receiptSentAt: Date | null }[]
    >`select handler, tenant_id, receipt_sent_at from content_notices where id = ${id}`;
    expect(n).toMatchObject({ handler: "platform", tenantId: owner.user.tenantId });
    expect(n!.receiptSentAt).not.toBeNull();
    const mails = tap.slice(before);
    expect(mails.filter((m) => m.text.includes("/admin/reported-content"))).toHaveLength(0);
    expect(mails.filter((m) => m.to !== learner.user.email.toLowerCase())).toHaveLength(0);
    expect((await orgList()).some((x) => x.id === id || x.itemId === course.id)).toBe(false);
    expect(
      (
        await call(owner, "POST", `/v1/organisation/content-notices/${id}/decide`, {
          decision: "no_action",
          facts: "We looked at it and kept it.",
        })
      ).statusCode,
    ).toBe(404);
    // A second run and the sweep don't mail the organisation either.
    const own = new UnboundedMailer();
    expect(await mailOrganisationAdmins(deps(own), id)).toBe(true);
    await sweepNotices(deps(own), 7);
    expect(own.sent.filter((m) => m.text.includes("/admin/reported-content"))).toHaveLength(0);
  });

  it("moves an open notice to the platform when its reporter changes it to this category", async () => {
    const { course } = await draftCourse(ctx.app, trainer.token, "Später geändert");
    await ctx.services.sql`update courses set status = 'published', access = 'organisation' where id = ${course.id}`;
    const id = (await report(learner, "course", course.id)).json().id as string;
    expect((await orgList()).some((x) => x.id === id)).toBe(true);
    expect(
      (
        await report(learner, "course", course.id, {
          ...childSafety,
          explanation: "Es ist schlimmer als zuerst gemeldet.",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await ctx.services.sql<{ handler: string }[]>`select handler from content_notices where id = ${id}`)[0]!.handler,
    ).toBe("platform");
    expect((await orgList()).some((x) => x.id === id)).toBe(false);
  });

  it("routes a notice entered in the console to the platform too, with no mail to the organisation", async () => {
    const own = new UnboundedMailer();
    const runner = platformJobRunner(ctx, { mailer: own });
    const entered = await runPlatformJob(ctx, runner, "content_notice_enter", {
      reporterName: "Erika Extern",
      reporterEmail: "erika2@extern.example",
      kind: "course",
      itemId: courseId,
      ...childSafety,
      explanation: "Eine gemailte Meldung mit Einzelheiten.",
      goodFaith: true,
      receivedAt: new Date(Date.now() - 600_000).toISOString(),
    });
    expect(entered.status, entered.errorDetail ?? "").toBe("done");
    expect(entered.result).toMatchObject({ handler: "platform", receiptSent: true });
    expect(own.sent.map((m) => m.to)).toEqual(["erika2@extern.example"]);
    expect((await orgList()).some((x) => x.id === entered.result!.noticeId)).toBe(false);
  });

  it("keeps a report of a post in the organisation's area out of its moderators' view", async () => {
    const area = (
      await call(owner, "POST", "/v1/community/areas", { kind: "organisation", title: "Intern Meldungen" })
    ).json().area.id as string;
    const t = (
      await call(learner, "POST", "/v1/community/topics", {
        areaId: area,
        title: "Ein Thema",
        body: "Ein Beitrag im Bereich",
      })
    ).json() as CommunityTopic;
    const t2 = (
      await call(learner, "POST", "/v1/community/topics", {
        areaId: area,
        title: "Noch ein Thema",
        body: "Ein anderer Beitrag",
      })
    ).json() as CommunityTopic;
    const before = tap.length;
    // Through the community's own report route and through the shared dialog.
    const a = await call(trainer, "POST", `/v1/community/posts/${t.posts[0]!.id}/report`, {
      reason: "Diese Meldung bleibt bei der Plattform.",
      goodFaith: true,
      ...childSafety,
    });
    expect(a.statusCode, a.body).toBe(201);
    expect((await report(trainer, "community_post", t2.posts[0]!.id, childSafety)).statusCode).toBe(201);
    const handlers = await ctx.services.sql<
      { handler: string }[]
    >`select handler from content_notices where item_id in ${ctx.services.sql([t.posts[0]!.id, t2.posts[0]!.id])}`;
    expect(handlers.map((h) => h.handler)).toEqual(["platform", "platform"]);
    expect(tap.slice(before).filter((m) => m.text.includes("/admin/reported-content"))).toHaveLength(0);
    const seen = (await call(owner, "GET", "/v1/community/reports")).json().reports as { postId: string }[];
    expect(seen.some((r) => r.postId === t.posts[0]!.id || r.postId === t2.posts[0]!.id)).toBe(false);
    // Another person's report of another kind stays the moderators'.
    expect((await report(admin2, "community_post", t2.posts[0]!.id)).statusCode).toBe(201);
    expect(
      ((await call(owner, "GET", "/v1/community/reports")).json().reports as { postId: string }[]).some(
        (r) => r.postId === t2.posts[0]!.id,
      ),
    ).toBe(true);
  });

  it("migration 0398 moves the open ones an organisation holds to the platform and keeps their status and history", async () => {
    const sql = ctx.services.sql;
    const add = (status: "open" | "decided", category = "illegal_child_safety", ground = "illegal") =>
      sql<{ id: string }[]>`
      insert into content_notices (source, reporter_name, reporter_email, item_kind, item_id, tenant_id, ground, category, explanation, good_faith, handler, status, decided_at, decision, admins_mailed_at)
      values ('email', 'Alt', 'alt@extern.example', 'course', ${courseId}, ${owner.user.tenantId}, ${ground}, ${category}, 'Eine alte Meldung von früher.', true, 'organisation',
        ${status}, ${status === "decided" ? new Date() : null}, ${status === "decided" ? "no_action" : null}, now())
      returning id`.then((r) => r[0]!.id);
    const open = await add("open"),
      decided = await add("decided"),
      other = await add("open", "terms_spam", "terms");
    await sql`insert into content_notice_decisions (notice_id, decided_by, decision, facts) values (${decided}, 'organisation', 'no_action', 'Kept after looking at it.')`;
    const migration = readFileSync(new URL("../migrations/0398_notice_admins_mailed.sql", import.meta.url), "utf8");
    const block = migration.slice(
      migration.indexOf("-- <child-safety-to-platform>"),
      migration.indexOf("-- </child-safety-to-platform>"),
    );
    expect(block).toContain("update content_notices");
    await sql.unsafe(block);
    const rows = await sql<{ id: string; handler: string; status: string; decision: string | null }[]>`
      select id, handler, status, decision from content_notices where id in ${sql([open, decided, other])}`;
    const by = (id: string) => rows.find((r) => r.id === id)!;
    expect(by(open)).toMatchObject({ handler: "platform", status: "open", decision: null });
    expect(by(decided)).toMatchObject({ handler: "organisation", status: "decided", decision: "no_action" });
    expect(by(other)).toMatchObject({ handler: "organisation", status: "open" });
    expect((await sql`select 1 from content_notice_decisions where notice_id = ${decided}`).length).toBe(1);
    const listed = await orgList();
    expect(listed.some((x) => x.id === open)).toBe(false);
    expect(listed.some((x) => x.id === other)).toBe(true);
  });
});

describe("administrators paused for want of a second step (ADR 0076, 0332)", () => {
  /** An organisation with its owner (a global administrator), a second administrator, and a course a learner reports. */
  async function organisation() {
    const own = await signup(ctx.app);
    const second = await addUser(ctx.app, own, "org_admin", IP);
    const teacher = await addUser(ctx.app, own, "trainer", IP);
    const reporter = await addUser(ctx.app, own, "student", IP);
    const { course } = await draftCourse(ctx.app, teacher.token, "A course to report");
    await ctx.services.sql`update courses set status = 'published', access = 'organisation' where id = ${course.id}`;
    return { own, second, reporter, courseId: course.id };
  }
  /** A global administrator needs a second step 14 days after becoming one, whatever the platform says. */
  const pause = async (u: AuthResponse) => {
    await ctx.services.sql`update users set global_admin_since = now() - interval '20 days' where id = ${u.user.id}`;
    forgetTwoFactor();
  };

  it("mails only the administrators whose rights are in force, and the paused one neither lists nor decides", async () => {
    const o = await organisation();
    await pause(o.own);
    const before = tap.length;
    const r = await report(o.reporter, "course", o.courseId);
    expect(r.statusCode, r.body).toBe(201);
    const mails = tap.slice(before);
    expect(adminMails(mails, o.own.user.email)).toHaveLength(0);
    expect(adminMails(mails, o.second.user.email)).toHaveLength(1);
    const list = await call(o.own, "GET", "/v1/organisation/content-notices");
    expect(list.statusCode).toBe(403);
    expect(list.json().error).toBe("two_factor_required");
    const decide = await call(o.own, "POST", `/v1/organisation/content-notices/${r.json().id}/decide`, {
      decision: "no_action",
      facts: "Looked at it, nothing wrong.",
      ground: null,
      rule: "",
      automated: false,
    });
    expect(decide.json().error).toBe("two_factor_required");
    const theirs = await call(o.second, "GET", "/v1/organisation/content-notices");
    expect(theirs.statusCode).toBe(200);
  });

  it("still mails every administrator when all of them are paused, so the deadline doesn't pass unseen", async () => {
    const o = await organisation();
    await ctx.services.sql`update users set roles = array['student']::text[] where id = ${o.second.user.id}`;
    await pause(o.own);
    const before = tap.length;
    expect((await report(o.reporter, "course", o.courseId)).statusCode).toBe(201);
    expect(adminMails(tap.slice(before), o.own.user.email)).toHaveLength(1);
  });
});
