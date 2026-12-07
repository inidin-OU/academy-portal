import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { NotificationsList, SubmissionView } from "@academy/contracts";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PUT", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const mails = () => (ctx.services.mailer as MemoryMailer).sent;
/** The grading emails to a person (the invitation they got first left out). */
const mailsTo = (email: string) => mails().filter((m) => m.to === email.toLowerCase() && m.text.includes("/learn/"));

async function handedIn() {
  const owner = await signup(ctx.app);
  const learner = await addUser(ctx.app, owner, "student");
  const { course, module } = await draftCourse(ctx.app, owner.token, "Fire safety");
  const created = await call("POST", `/v1/modules/${module.id}/learning-objects`, owner.token, {
    type: "assignment",
    title: "Escape routes",
    durationSeconds: 600,
    skillTags: [],
    content: { instructions: "Name them.", allowText: true, allowFile: false },
  });
  const item = created.json().learningObject;
  await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
  const handIn = async () =>
    (await call("POST", `/v1/learning-objects/${item.id}/submissions`, learner.token, { text: "Stairs A." })).json()
      .submission as SubmissionView;
  return { owner, learner, course, item, handIn };
}

describe("personal notifications of a grade (ADR 0425)", () => {
  it("puts the grade in the learner's own notifications and emails them, without the feedback", async () => {
    const { owner, learner, course, item, handIn } = await handedIn();
    expect(((await call("GET", "/v1/notifications", learner.token)).json() as NotificationsList).unread).toBe(0);

    const first = await handIn();
    await call("POST", `/v1/submissions/${first.id}/grade`, owner.token, {
      decision: "fail",
      feedback: "Name the assembly point too.",
    });
    const list = (await call("GET", "/v1/notifications", learner.token)).json() as NotificationsList;
    expect(list.unread).toBe(1);
    expect(list.notifications).toMatchObject([
      {
        kind: "submission_graded",
        verdict: "failed",
        title: "Escape routes",
        courseTitle: "Fire safety",
        path: `/learn/${course.id}/${item.id}`,
        readAt: null,
      },
    ]);
    await vi.waitFor(() => expect(mailsTo(learner.user.email)).toHaveLength(1));
    const mail = mailsTo(learner.user.email)[0]!;
    expect(mail.subject).toBe("Your submission “Escape routes” did not pass");
    expect(mail.text).toContain(`/learn/${course.id}/${item.id}`);
    expect(mail.text).not.toContain("assembly point");

    // The trainer, and other people, get nothing of it.
    expect(((await call("GET", "/v1/notifications", owner.token)).json() as NotificationsList).notifications).toEqual(
      [],
    );
    const colleague = await addUser(ctx.app, owner, "student");
    const id = list.notifications[0]!.id;
    expect((await call("POST", "/v1/notifications/read", colleague.token, { ids: [id] })).json()).toEqual({
      unread: 0,
    });
    expect(((await call("GET", "/v1/notifications", learner.token)).json() as NotificationsList).unread).toBe(1);
    expect((await call("POST", "/v1/notifications/read", learner.token, { ids: [id] })).json()).toEqual({ unread: 0 });
    expect(
      ((await call("GET", "/v1/notifications", learner.token)).json() as NotificationsList).notifications[0]!.readAt,
    ).not.toBeNull();
  });

  it("respects the person's email setting and language; returned and passed grades count too", async () => {
    const { owner, learner, handIn } = await handedIn();
    expect((await call("GET", "/v1/notifications/settings", learner.token)).json()).toEqual({
      email: { submission_graded: true },
    });
    await ctx.services.sql`update users set locale = 'de' where id = ${learner.user.id}`;

    const first = await handIn();
    await call("POST", `/v1/submissions/${first.id}/grade`, owner.token, { decision: "return" });
    await vi.waitFor(() => expect(mailsTo(learner.user.email)).toHaveLength(1));
    expect(mailsTo(learner.user.email)[0]!.subject).toBe("Ihre Abgabe „Escape routes“ wurde zurückgegeben");

    expect(
      (await call("PUT", "/v1/notifications/settings", learner.token, { email: { submission_graded: false } })).json(),
    ).toEqual({ email: { submission_graded: false } });
    const second = await handIn();
    await call("POST", `/v1/submissions/${second.id}/grade`, owner.token, { decision: "pass" });
    const list = (await call("GET", "/v1/notifications", learner.token)).json() as NotificationsList;
    expect(list.notifications.map((n) => n.verdict)).toEqual(["passed", "returned"]);
    expect(list.unread).toBe(2);
    // Give a late email the time it would take; none comes.
    await new Promise((r) => setTimeout(r, 300));
    expect(mailsTo(learner.user.email)).toHaveLength(1);

    expect((await call("POST", "/v1/notifications/read", learner.token, {})).json()).toEqual({ unread: 0 });
    expect(
      (await call("PUT", "/v1/notifications/settings", learner.token, { email: { nonsense: true } })).statusCode,
    ).toBe(400);
  });

  it("keeps the person's notifications in their own data export and erases them with the person", async () => {
    const { owner, learner, handIn } = await handedIn();
    const sub = await handIn();
    await call("POST", `/v1/submissions/${sub.id}/grade`, owner.token, { decision: "pass" });
    const { eraseUser, exportUserData } = await import("../src/compliance/privacy.js");
    const { withTenant } = await import("../src/db/client.js");
    const data = await withTenant(ctx.services.sql, { tenantId: learner.user.tenantId }, (tx) =>
      exportUserData(tx, learner.user.tenantId, learner.user.id, ctx.services.keyring),
    );
    expect((data.learning as { ownNotifications: { kind: string }[] }).ownNotifications).toMatchObject([
      { kind: "submission_graded" },
    ]);
    await withTenant(ctx.services.sql, { tenantId: learner.user.tenantId }, (tx) => eraseUser(tx, learner.user.id));
    const [left] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from notifications where user_id = ${learner.user.id}`;
    expect(left!.n).toBe(0);
  });
});
