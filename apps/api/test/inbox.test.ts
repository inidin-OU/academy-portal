import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ConversationDetail, InboxList } from "@academy/contracts";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
let mailer: MemoryMailer;
beforeAll(async () => {
  ctx = await createTestApp();
  mailer = ctx.services.mailer as MemoryMailer;
}, 60_000);
afterAll(() => ctx.close());

const call = (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload && { payload }) });

/** Email goes out after the response; wait for it. */
async function until(check: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}
/** Inbox emails to someone (inviting them sent another kind). */
const mailsTo = (email: string) =>
  mailer.sent.filter((m) => m.to === email.toLowerCase() && m.text.includes("/inbox?c="));

describe("inbox", () => {
  it("learners write to trainers and colleagues; replies are read and emailed once per unread stretch", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");

    // The organisation's own people find every colleague (Contacts).
    const people = (await call("GET", "/v1/inbox/people", ana.token)).json().people as { id: string }[];
    expect(people.map((p) => p.id)).toEqual(expect.arrayContaining([trainer.user.id, owner.user.id, ben.user.id]));
    expect(
      (await call("GET", "/v1/inbox/people", trainer.token)).json().people.map((p: { id: string }) => p.id),
    ).toContain(ben.user.id);

    const started = await call("POST", "/v1/inbox", ana.token, {
      recipientIds: [trainer.user.id],
      subject: "Exam",
      body: "When is the exam?",
    });
    expect(started.statusCode).toBe(201);
    const id = started.json().id as string;
    await until(() => mailsTo(trainer.user.email).length === 1);
    expect(mailsTo(trainer.user.email)[0]!.text).toContain(`/inbox?c=${id}`);
    expect(mailsTo(trainer.user.email)[0]!.text).not.toContain("When is the exam?");

    const list = (await call("GET", "/v1/inbox", trainer.token)).json() as InboxList;
    expect(list.unread).toBe(1);
    expect(list.conversations[0]).toMatchObject({
      id,
      kind: "direct",
      subject: "Exam",
      unread: 1,
      canReply: true,
      lastMessage: { preview: "When is the exam?" },
    });
    expect(list.conversations[0]!.members.map((m) => m.id)).toEqual([ana.user.id]);

    // A second message before reading it: no second email.
    await call("POST", `/v1/inbox/${id}/messages`, ana.token, { body: "And where?" });
    expect((await call("GET", "/v1/inbox/unread", trainer.token)).json().unread).toBe(2);
    await new Promise((r) => setTimeout(r, 200));
    expect(mailsTo(trainer.user.email)).toHaveLength(1);

    const thread = (await call("GET", `/v1/inbox/${id}`, trainer.token)).json() as ConversationDetail;
    expect(thread.messages.map((m) => m.body)).toEqual(["When is the exam?", "And where?"]);
    expect(thread.messages[0]!.author).toMatchObject({ id: ana.user.id, roles: ["student"] });
    expect((await call("GET", "/v1/inbox/unread", trainer.token)).json().unread).toBe(0);

    await call("POST", `/v1/inbox/${id}/messages`, trainer.token, { body: "Friday, room 2." });
    await until(() => mailsTo(ana.user.email).length === 1);
    expect((await call("GET", "/v1/inbox/unread", ana.token)).json().unread).toBe(1);
    expect((await call("GET", "/v1/inbox/unread", trainer.token)).json().unread).toBe(0);

    // Others can't read or write in it.
    expect((await call("GET", `/v1/inbox/${id}`, ben.token)).statusCode).toBe(404);
    expect((await call("POST", `/v1/inbox/${id}/messages`, ben.token, { body: "Me too" })).statusCode).toBe(404);
    expect((await call("GET", "/v1/inbox", ben.token)).json()).toEqual({ conversations: [], unread: 0 });

    // The trainer, having read, gets an email again for the next unread stretch.
    await call("POST", `/v1/inbox/${id}/messages`, ana.token, { body: "Thanks!" });
    await until(() => mailsTo(trainer.user.email).length === 2);
  });

  it("questions from a lesson go to the course's trainers with where in the course", async () => {
    const owner = await signup(ctx.app);
    const author = await addUser(ctx.app, owner, "trainer");
    const otherTrainer = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    const { course, lo } = await draftCourse(ctx.app, author.token);
    await call("POST", `/v1/courses/${course.id}/publish`, author.token, {});

    const ask = await call("POST", `/v1/learning-objects/${lo.id}/questions`, learner.token, {
      text: "Why NodePort?",
      positionMs: 61_000,
    });
    expect(ask.statusCode).toBe(201);
    const id = ask.json().id as string;
    const seen = (await call("GET", `/v1/inbox/${id}`, author.token)).json() as ConversationDetail;
    expect(seen).toMatchObject({
      kind: "question",
      subject: lo.title,
      context: {
        courseId: course.id,
        courseTitle: course.title,
        learningObjectId: lo.id,
        learningObjectTitle: lo.title,
        positionMs: 61_000,
      },
      messages: [{ body: "Why NodePort?" }],
    });
    expect((await call("GET", `/v1/inbox/${id}`, otherTrainer.token)).statusCode).toBe(404);

    // Teachers of the learner's class in the course get it too.
    const klass = (await call("POST", "/v1/classes", owner.token, { name: "7b" })).json().class;
    await call("POST", `/v1/classes/${klass.id}/members`, owner.token, { userIds: [learner.user.id] });
    await call("POST", `/v1/classes/${klass.id}/members`, owner.token, {
      userIds: [otherTrainer.user.id],
      role: "teacher",
    });
    await call("POST", `/v1/courses/${course.id}/assign`, owner.token, { classId: klass.id });
    const second = (
      await call("POST", `/v1/learning-objects/${lo.id}/questions`, learner.token, { text: "Slide 3?", slide: 2 })
    ).json().id;
    expect((await call("GET", `/v1/inbox/${second}`, otherTrainer.token)).json().context.slide).toBe(2);

    // Not for lessons the learner can't open.
    const { lo: draftLo } = await draftCourse(ctx.app, author.token, "Draft");
    expect(
      (await call("POST", `/v1/learning-objects/${draftLo.id}/questions`, learner.token, { text: "?" })).statusCode,
    ).toBe(404);
  });
});
