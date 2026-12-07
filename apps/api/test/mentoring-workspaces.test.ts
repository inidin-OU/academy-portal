import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, Booking, MentoringWorkspace, MentoringWorkspaceSummary } from "@academy/contracts";
import { withTenant } from "../src/db/client.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { atInstant } from "./time.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = (user: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });

const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

/** An organisation with a mentor (six free slots), two mentees, another trainer and its owner. */
async function org() {
  const owner = await signup(ctx.app);
  const admin = await addUser(ctx.app, owner, "org_admin");
  const mentor = await addUser(ctx.app, owner, ["trainer", "mentor"]);
  const trainer = await addUser(ctx.app, owner, ["trainer", "mentor"]);
  const mentee = await addUser(ctx.app, owner, "student");
  const otherMentee = await addUser(ctx.app, owner, "student");
  await call(mentor, "PUT", "/v1/mentors/me", { headline: "Leadership coach", expertise: ["leading.feedback"] });
  await call(trainer, "PUT", "/v1/mentors/me", { headline: "Other coach" });
  const slots = (
    await call(mentor, "POST", "/v1/mentors/me/slots", { startsAt: inHours(24), durationMinutes: 60, count: 6 })
  ).json().slots as { id: string }[];
  const trainerSlots = (
    await call(trainer, "POST", "/v1/mentors/me/slots", { startsAt: inHours(30), durationMinutes: 60 })
  ).json().slots as { id: string }[];
  return { owner, admin, mentor, trainer, mentee, otherMentee, slots, trainerSlots };
}

const book = async (u: AuthResponse, slotId: string, topic = "Feedback conversations") => {
  const res = await call(u, "POST", "/v1/bookings", { slotId, topic });
  expect(res.statusCode).toBe(201);
  return res.json().booking as Booking;
};

describe("mentoring workspaces", () => {
  it("opens one workspace per pair on the first booking and continues it on the next", async () => {
    const { mentor, mentee, otherMentee, slots } = await org();
    const first = await book(mentee, slots[0]!.id);
    const second = await book(mentee, slots[1]!.id, "Delegation");
    const other = await book(otherMentee, slots[2]!.id);
    expect(second.workspaceId).toBe(first.workspaceId);
    expect(other.workspaceId).not.toBe(first.workspaceId);

    const mine = (await call(mentee, "GET", "/v1/mentoring/workspaces")).json()
      .workspaces as MentoringWorkspaceSummary[];
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      id: first.workspaceId,
      role: "mentee",
      status: "active",
      mentor: { id: mentor.user.id },
      mentee: { id: mentee.user.id },
      sessionsPlanned: 2,
      sessionsHeld: 0,
    });
    expect(mine[0]!.nextSession).toMatchObject({ bookingId: first.id, liveSessionId: first.liveSessionId });

    const theirs = (await call(mentor, "GET", "/v1/mentoring/workspaces")).json()
      .workspaces as MentoringWorkspaceSummary[];
    expect(theirs.map((w) => w.id).sort()).toEqual([first.workspaceId, other.workspaceId].sort());
    expect(theirs.every((w) => w.role === "mentor")).toBe(true);

    const ws = (await call(mentee, "GET", `/v1/mentoring/workspaces/${first.workspaceId}`)).json()
      .workspace as MentoringWorkspace;
    expect(ws.bookings.map((b) => b.id).sort()).toEqual([first.id, second.id].sort());
    // The mentor's remaining free times, to book the next appointment here.
    expect(ws.freeSlots.map((s) => s.id)).toEqual(slots.slice(3).map((s) => s.id));
  });

  it("keeps a workspace from everyone but the two: other learners, trainers and admins get 404", async () => {
    const { owner, admin, trainer, mentee, otherMentee, slots } = await org();
    const b = await book(mentee, slots[0]!.id);
    for (const outsider of [otherMentee, trainer, admin, owner]) {
      expect((await call(outsider, "GET", "/v1/mentoring/workspaces")).json().workspaces).toEqual([]);
      expect((await call(outsider, "GET", `/v1/mentoring/workspaces/${b.workspaceId}`)).statusCode).toBe(404);
      expect(
        (await call(outsider, "PATCH", `/v1/mentoring/workspaces/${b.workspaceId}`, { goal: "peek" })).statusCode,
      ).toBe(404);
      expect(
        (
          await call(outsider, "POST", `/v1/mentoring/workspaces/${b.workspaceId}/bookings`, {
            slotId: slots[1]!.id,
            topic: "x",
          })
        ).statusCode,
      ).toBe(404);
      expect((await call(outsider, "GET", `/v1/bookings/${b.id}/ics`)).statusCode).toBe(404);
    }
    // Others still see that the slot is taken, nothing more.
    const listed = (await call(otherMentee, "GET", "/v1/mentors"))
      .json()
      .mentors.find((m: { headline: string }) => m.headline === "Leadership coach");
    expect(listed.freeSlots.map((s: { id: string }) => s.id)).not.toContain(slots[0]!.id);
  });

  it("enforces membership in the database itself, not only in the routes", async () => {
    const { owner, admin, mentor, mentee, otherMentee, slots } = await org();
    const b = await book(mentee, slots[0]!.id);
    const tenantId = owner.user.tenantId;
    const seen = (userId?: string) =>
      withTenant(ctx.services.sql, { tenantId, ...(userId ? { userId } : {}) }, async (tx) => {
        const [w] = await tx<
          { n: number }[]
        >`select count(*)::int as n from mentoring_workspaces where id = ${b.workspaceId}`;
        const [k] = await tx<{ n: number }[]>`select count(*)::int as n from bookings where id = ${b.id}`;
        return [w!.n, k!.n];
      });
    expect(await seen(mentor.user.id)).toEqual([1, 1]);
    expect(await seen(mentee.user.id)).toEqual([1, 1]);
    expect(await seen(admin.user.id)).toEqual([0, 0]);
    expect(await seen()).toEqual([0, 0]);
    // Nor can anyone open one for other people.
    await expect(
      withTenant(
        ctx.services.sql,
        { tenantId, userId: admin.user.id },
        (tx) => tx`
        insert into mentoring_workspaces (tenant_id, mentor_id, mentee_id) values (${tenantId}, ${mentor.user.id}, ${otherMentee.user.id})
      `,
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("lets both edit title and goal (encrypted), and the mentor archive; a new booking then starts afresh", async () => {
    const { mentor, mentee, slots } = await org();
    const b = await book(mentee, slots[0]!.id);
    const url = `/v1/mentoring/workspaces/${b.workspaceId}`;
    const edited = await call(mentee, "PATCH", url, {
      title: "Leading in year one",
      goal: "Lead feedback talks with confidence",
    });
    expect(edited.json().workspace).toMatchObject({
      title: "Leading in year one",
      goal: "Lead feedback talks with confidence",
    });
    const [raw] = await ctx.services.sql<
      { goal: unknown }[]
    >`select goal from mentoring_workspaces where id = ${b.workspaceId}`;
    expect(JSON.stringify(raw!.goal)).not.toContain("confidence");
    expect((await call(mentor, "GET", url)).json().workspace.goal).toBe("Lead feedback talks with confidence");

    expect((await call(mentee, "PATCH", url, { status: "archived" })).statusCode).toBe(403);
    expect((await call(mentor, "PATCH", url, { status: "archived" })).json().workspace.status).toBe("archived");
    expect((await call(mentee, "PATCH", url, { goal: "more" })).statusCode).toBe(409);
    expect((await call(mentee, "POST", `${url}/bookings`, { slotId: slots[1]!.id, topic: "x" })).statusCode).toBe(409);
    expect((await call(mentor, "GET", url)).json().workspace.freeSlots).toEqual([]);

    const next = await book(mentee, slots[1]!.id);
    expect(next.workspaceId).not.toBe(b.workspaceId);
    // Two active workspaces for the same pair are not possible.
    expect((await call(mentor, "PATCH", url, { status: "active" })).json().error).toBe("active_exists");
  });

  it("books the next appointment inside the workspace, by the mentee or by the mentor for the mentee", async () => {
    const { mentor, mentee, trainerSlots, slots } = await org();
    const b = await book(mentee, slots[0]!.id);
    const url = `/v1/mentoring/workspaces/${b.workspaceId}/bookings`;
    const byMentee = await call(mentee, "POST", url, { slotId: slots[1]!.id, topic: "Delegation" });
    expect(byMentee.statusCode).toBe(201);
    expect(byMentee.json().booking).toMatchObject({
      workspaceId: b.workspaceId,
      learner: { id: mentee.user.id },
      mentor: { id: mentor.user.id },
    });
    const byMentor = await call(mentor, "POST", url, { slotId: slots[2]!.id, topic: "Priorities" });
    expect(byMentor.json().booking).toMatchObject({ workspaceId: b.workspaceId, learner: { id: mentee.user.id } });
    // Only the mentor's own slots, and each slot once.
    expect((await call(mentee, "POST", url, { slotId: trainerSlots[0]!.id, topic: "x" })).statusCode).toBe(404);
    expect((await call(mentee, "POST", url, { slotId: slots[1]!.id, topic: "again" })).statusCode).toBe(409);
    expect(
      (await call(mentee, "GET", `/v1/mentoring/workspaces/${b.workspaceId}`)).json().workspace.sessionsPlanned,
    ).toBe(3);
  });

  it("includes workspaces in the data export and removes them on erasure", async () => {
    const { owner, mentor, mentee, slots } = await org();
    const b = await book(mentee, slots[0]!.id);
    await call(mentee, "PATCH", `/v1/mentoring/workspaces/${b.workspaceId}`, { goal: "Lead with clarity" });
    const exported = (await call(mentee, "GET", "/v1/me/export")).json();
    expect(exported.mentoring.workspaces).toMatchObject([
      { goal: "Lead with clarity", asMentor: false, partner: mentor.user.name },
    ]);

    const erased = await call(owner, "DELETE", `/v1/admin/users/${mentee.user.id}`);
    expect(erased.statusCode).toBe(200);
    expect(erased.json().erasure.deleted.mentoringWorkspaces).toBe(1);
    expect((await call(mentor, "GET", "/v1/mentoring/workspaces")).json().workspaces).toEqual([]);
  });
});

describe("mentoring chat and files", () => {
  const upload = (u: AuthResponse, workspaceId: string, name: string, body: string | Buffer) =>
    ctx.app.inject({
      method: "POST",
      url: `/v1/mentoring/workspaces/${workspaceId}/files`,
      headers: {
        ...bearer(u.token),
        "content-type": "application/octet-stream",
        "x-file-name": encodeURIComponent(name),
      },
      payload: body,
    });
  const mailsTo = (email: string) =>
    // Chat mails only: booking mails carry the calendar entry (ADR 0091).
    (ctx.services.mailer as unknown as { sent: { to: string; text: string; attachments?: unknown[] }[] }).sent.filter(
      (m) => m.to === email.toLowerCase() && m.text.includes("/mentoring/") && !m.attachments?.length,
    );

  it("chats between the two, encrypted, with unread counts, one email per unread stretch and deleting", async () => {
    const { mentor, mentee, slots } = await org();
    const { workspaceId } = await book(mentee, slots[0]!.id);
    const url = `/v1/mentoring/workspaces/${workspaceId}`;
    const sent = await call(mentee, "POST", `${url}/messages`, { body: "How did the talk with Tom go? SECRET-CHAT" });
    expect(sent.statusCode).toBe(201);
    await call(mentee, "POST", `${url}/messages`, { body: "And one more thing" });
    expect((await call(mentee, "POST", `${url}/messages`, { body: "   " })).statusCode).toBe(400);

    const [raw] = await ctx.services.sql<
      { body: string }[]
    >`select body from mentoring_messages where id = ${sent.json().message.id}`;
    expect(raw!.body).not.toContain("SECRET-CHAT");
    // The mentor has two unread; one email went out for both (the email names the writer, not the text).
    expect((await call(mentor, "GET", "/v1/mentoring/workspaces")).json().workspaces[0].unread).toBe(2);
    const mails = mailsTo(mentor.user.email);
    expect(mails).toHaveLength(1);
    expect(mails[0]!.text).not.toContain("SECRET-CHAT");

    const page = (await call(mentor, "GET", `${url}/messages`)).json();
    expect(page.messages.map((m: { body: string }) => m.body)).toEqual([
      "How did the talk with Tom go? SECRET-CHAT",
      "And one more thing",
    ]);
    expect((await call(mentor, "GET", `${url}/messages?limit=1`)).json()).toMatchObject({
      hasMore: true,
      messages: [{ body: "And one more thing" }],
    });
    expect((await call(mentor, "POST", `${url}/read`)).statusCode).toBe(204);
    expect((await call(mentor, "GET", "/v1/mentoring/workspaces")).json().workspaces[0].unread).toBe(0);
    // Read since the last email: the next message emails again.
    await call(mentee, "POST", `${url}/messages`, { body: "Next one" });
    expect(mailsTo(mentor.user.email)).toHaveLength(2);

    // Only authors take back their messages.
    const id = sent.json().message.id;
    expect((await call(mentor, "DELETE", `${url}/messages/${id}`)).statusCode).toBe(403);
    expect((await call(mentee, "DELETE", `${url}/messages/${id}`)).statusCode).toBe(204);
    const after = (await call(mentor, "GET", `${url}/messages`)).json().messages[0];
    expect(after).toMatchObject({ id, deleted: true, body: "" });
  });

  it("shares files between the two only, and attaches them to messages", async () => {
    const { owner, admin, trainer, mentor, mentee, otherMentee, slots } = await org();
    const { workspaceId } = await book(mentee, slots[0]!.id);
    const url = `/v1/mentoring/workspaces/${workspaceId}`;
    const up = await upload(mentee, workspaceId, "Notes on Tom.pdf", "%PDF-1.4 notes");
    expect(up.statusCode).toBe(201);
    const file = up.json().file;
    expect(file).toMatchObject({ name: "Notes on Tom.pdf", sizeBytes: 14, uploadedBy: mentee.user.id });
    expect((await upload(mentee, workspaceId, "run.exe", "MZ")).statusCode).toBe(415);

    const msg = await call(mentee, "POST", `${url}/messages`, { fileId: file.id });
    expect(msg.json().message).toMatchObject({ body: "", file: { id: file.id } });

    const got = await call(mentor, "GET", `${url}/files/${file.id}`);
    expect(got.statusCode).toBe(200);
    expect(got.body).toBe("%PDF-1.4 notes");
    expect(got.headers["content-disposition"]).toContain("Notes%20on%20Tom.pdf");
    expect((await call(mentor, "GET", `${url}/files`)).json().files.map((f: { id: string }) => f.id)).toEqual([
      file.id,
    ]);

    for (const outsider of [otherMentee, trainer, admin, owner]) {
      expect((await call(outsider, "GET", `${url}/files`)).statusCode).toBe(404);
      expect((await call(outsider, "GET", `${url}/files/${file.id}`)).statusCode).toBe(404);
      expect((await call(outsider, "GET", `${url}/messages`)).statusCode).toBe(404);
      expect((await call(outsider, "POST", `${url}/messages`, { body: "hi" })).statusCode).toBe(404);
      expect((await upload(outsider, workspaceId, "x.pdf", "x")).statusCode).toBe(404);
      expect((await call(outsider, "DELETE", `${url}/files/${file.id}`)).statusCode).toBe(404);
    }
    // Nor at the database level.
    const rows = await withTenant(
      ctx.services.sql,
      { tenantId: owner.user.tenantId, userId: admin.user.id },
      async (tx) => {
        const [m] = await tx<
          { n: number }[]
        >`select count(*)::int as n from mentoring_messages where workspace_id = ${workspaceId}`;
        const [f] = await tx<
          { n: number }[]
        >`select count(*)::int as n from mentoring_files where workspace_id = ${workspaceId}`;
        return [m!.n, f!.n];
      },
    );
    expect(rows).toEqual([0, 0]);

    // The mentor may remove it; the message then says the file is gone.
    expect((await call(mentor, "DELETE", `${url}/files/${file.id}`)).statusCode).toBe(204);
    expect((await call(mentee, "GET", `${url}/files/${file.id}`)).statusCode).toBe(404);
    expect((await call(mentee, "GET", `${url}/messages`)).json().messages.at(-1)).toMatchObject({
      file: null,
      fileRemoved: true,
    });

    // Archived: readable, nothing new.
    await call(mentor, "PATCH", url, { status: "archived" });
    expect((await call(mentee, "POST", `${url}/messages`, { body: "late" })).statusCode).toBe(409);
    expect((await upload(mentee, workspaceId, "late.pdf", "x")).statusCode).toBe(409);
    expect((await call(mentee, "GET", `${url}/messages`)).statusCode).toBe(200);
  });
});

describe("mentoring tasks and milestones", () => {
  it("lets the mentor set milestones and both keep tasks; progress follows the tasks", async () => {
    const { owner, admin, trainer, mentor, mentee, otherMentee, slots } = await org();
    const { workspaceId } = await book(mentee, slots[0]!.id);
    const url = `/v1/mentoring/workspaces/${workspaceId}`;

    expect((await call(mentee, "POST", `${url}/milestones`, { title: "Lead feedback talks" })).statusCode).toBe(403);
    const m1 = (
      await call(mentor, "POST", `${url}/milestones`, { title: "Arrive in the role", dueOn: "2026-11-15" })
    ).json().milestones[0];
    expect(m1).toMatchObject({ title: "Arrive in the role", dueOn: "2026-11-15", position: 0, progress: 0 });
    let p = (await call(mentor, "POST", `${url}/milestones`, { title: "Feedback talks" })).json();
    const m2 = p.milestones[1];

    // Tasks for either of the two, from either of the two; only for those two.
    p = (
      await call(mentee, "POST", `${url}/tasks`, {
        title: "Strengths self-assessment",
        assigneeId: mentee.user.id,
        milestoneId: m1.id,
      })
    ).json();
    p = (
      await call(mentor, "POST", `${url}/tasks`, {
        title: "Share the team agreement",
        assigneeId: mentor.user.id,
        milestoneId: m1.id,
        dueOn: "2026-10-30",
      })
    ).json();
    expect(
      (await call(mentor, "POST", `${url}/tasks`, { title: "x", assigneeId: otherMentee.user.id })).statusCode,
    ).toBe(400);
    expect(p.tasks).toHaveLength(2);
    // Overdue once the day has passed for the person the task is for, in their zone, whoever looks (ADR 0535 Z6):
    // 23:30Z on 30 October is the 31st in Paris, still the 30th in New York.
    const overdue = async (who: AuthResponse) =>
      (await call(who, "GET", `${url}/plan`))
        .json()
        .tasks.find((t: { title: string }) => t.title === "Share the team agreement").overdue as boolean;
    const [{ accountId: mentorAccount } = { accountId: "" }] = await ctx.services.sql<
      { accountId: string }[]
    >`select account_id from users where id = ${mentor.user.id}`;
    await ctx.services.sql`update accounts set time_zone = 'Europe/Paris' where id = ${mentorAccount}`;
    expect(await atInstant("2026-10-30T22:30:00Z", () => overdue(mentee))).toBe(false);
    expect(await atInstant("2026-10-30T23:30:00Z", () => overdue(mentee))).toBe(true);
    await ctx.services.sql`update accounts set time_zone = 'America/New_York' where id = ${mentorAccount}`;
    expect(await atInstant("2026-10-30T23:30:00Z", () => overdue(mentor))).toBe(false);
    expect((await call(mentee, "GET", "/v1/mentoring/workspaces")).json().workspaces[0]).toMatchObject({
      openTasks: 1,
      progress: 0,
    });

    // Ticking off one of two tasks: the milestone is half way; the workspace average a quarter.
    const own = p.tasks.find((t: { title: string }) => t.title === "Strengths self-assessment");
    p = (await call(mentee, "PATCH", `${url}/tasks/${own.id}`, { done: true })).json();
    expect(p.milestones.find((m: { id: string }) => m.id === m1.id).progress).toBe(50);
    expect((await call(mentee, "GET", "/v1/mentoring/workspaces")).json().workspaces[0]).toMatchObject({
      openTasks: 0,
      progress: 25,
    });

    // The mentor marks a milestone reached by hand, and reorders.
    p = (await call(mentor, "PATCH", `${url}/milestones/${m2.id}`, { done: true, move: -1 })).json();
    expect(p.milestones.map((m: { id: string; progress: number }) => [m.id, m.progress])).toEqual([
      [m2.id, 100],
      [m1.id, 50],
    ]);
    expect((await call(mentee, "PATCH", `${url}/milestones/${m2.id}`, { done: false })).statusCode).toBe(403);

    // Only whoever added a task, or the mentor, removes it.
    const mentorTask = p.tasks.find((t: { title: string }) => t.title === "Share the team agreement");
    expect((await call(mentee, "DELETE", `${url}/tasks/${mentorTask.id}`)).statusCode).toBe(403);
    expect((await call(mentor, "DELETE", `${url}/tasks/${own.id}`)).statusCode).toBe(200);
    // Deleting a milestone keeps its tasks.
    p = (await call(mentor, "DELETE", `${url}/milestones/${m1.id}`)).json();
    expect(p.tasks.map((t: { milestoneId: string | null }) => t.milestoneId)).toEqual([null]);

    for (const outsider of [otherMentee, trainer, admin, owner]) {
      expect((await call(outsider, "GET", `${url}/plan`)).statusCode).toBe(404);
      expect(
        (await call(outsider, "POST", `${url}/tasks`, { title: "peek", assigneeId: outsider.user.id })).statusCode,
      ).toBe(404);
      expect((await call(outsider, "PATCH", `${url}/tasks/${mentorTask.id}`, { done: true })).statusCode).toBe(404);
      expect((await call(outsider, "POST", `${url}/milestones`, { title: "peek" })).statusCode).toBe(404);
    }
    const seen = await withTenant(
      ctx.services.sql,
      { tenantId: owner.user.tenantId, userId: admin.user.id },
      async (tx) => {
        const [t] = await tx<
          { n: number }[]
        >`select count(*)::int as n from mentoring_tasks where workspace_id = ${workspaceId}`;
        const [m] = await tx<
          { n: number }[]
        >`select count(*)::int as n from mentoring_milestones where workspace_id = ${workspaceId}`;
        return [t!.n, m!.n];
      },
    );
    expect(seen).toEqual([0, 0]);

    // Archived: the plan stays readable, changes are refused.
    await call(mentor, "PATCH", url, { status: "archived" });
    expect((await call(mentee, "GET", `${url}/plan`)).json().tasks).toHaveLength(1);
    expect((await call(mentee, "PATCH", `${url}/tasks/${mentorTask.id}`, { done: true })).statusCode).toBe(409);
  });
});

describe("mentoring courses", () => {
  /** A published course, open only to those assigned, with two items. */
  async function restrictedCourse(trainer: AuthResponse, title: string) {
    const { course, module, lo } = await draftCourse(ctx.app, trainer.token, title);
    const reading = (
      await call(trainer, "POST", `/v1/modules/${module.id}/learning-objects`, {
        type: "reading",
        title: "Notes",
        content: { body: "Read me." },
      })
    ).json().learningObject;
    expect((await call(trainer, "POST", `/v1/courses/${course.id}/publish`)).statusCode).toBe(200);
    expect(
      (await call(trainer, "PATCH", `/v1/courses/${course.id}/settings`, { access: "restricted" })).statusCode,
    ).toBe(200);
    return { course, items: [lo.id as string, reading.id as string] };
  }

  it("lets the mentor assign courses (enrolling the mentee) and both see that progress, nothing more", async () => {
    const { owner, admin, trainer, mentor, mentee, otherMentee, slots } = await org();
    const { workspaceId } = await book(mentee, slots[0]!.id);
    const url = `/v1/mentoring/workspaces/${workspaceId}`;
    const { course, items } = await restrictedCourse(trainer, "Hard conversations");
    const second = await restrictedCourse(trainer, "Delegation");

    expect(
      (await call(mentor, "GET", `${url}/course-options?q=hard`)).json().courses.map((c: { id: string }) => c.id),
    ).toEqual([course.id]);
    expect((await call(mentee, "GET", `/v1/courses/${course.id}`)).statusCode).toBe(404);

    const ms = (await call(mentor, "POST", `${url}/milestones`, { title: "Feedback talks" })).json().milestones[0];
    const assigned = await call(mentor, "POST", `${url}/courses`, {
      courseId: course.id,
      assigneeId: mentee.user.id,
      milestoneId: ms.id,
      dueOn: "2026-12-01",
    });
    expect(assigned.statusCode).toBe(201);
    expect(assigned.json().assignments[0]).toMatchObject({
      status: "assigned",
      progress: 0,
      course: { id: course.id, title: "Hard conversations" },
      dueOn: "2026-12-01",
    });
    expect(
      (await call(mentor, "POST", `${url}/courses`, { courseId: course.id, assigneeId: mentee.user.id })).statusCode,
    ).toBe(409);
    // Assigning gave the mentee the course.
    expect((await call(mentee, "GET", `/v1/courses/${course.id}`)).statusCode).toBe(200);

    // Learning moves the course, and with it the milestone.
    expect(
      (await call(mentee, "PUT", `/v1/learning-objects/${items[1]}/progress`, { completed: true })).statusCode,
    ).toBe(200);
    const seen = (await call(mentor, "GET", `${url}/courses`)).json().assignments[0];
    expect(seen.progress).toBe(50);
    expect(seen.lastActivityAt).not.toBeNull();
    expect((await call(mentor, "GET", `${url}/plan`)).json().milestones[0].progress).toBe(50);

    // The mentee suggests; it counts (and enrols) once the mentor assigns it.
    const suggested = (
      await call(mentee, "POST", `${url}/courses`, { courseId: second.course.id, assigneeId: mentee.user.id })
    ).json().assignments;
    const s = suggested.find((a: { course: { id: string } }) => a.course.id === second.course.id);
    expect(s.status).toBe("suggested");
    expect((await call(mentee, "GET", `/v1/courses/${second.course.id}`)).statusCode).toBe(404);
    expect((await call(mentee, "PATCH", `${url}/courses/${s.id}`, { assign: true })).statusCode).toBe(403);
    expect(
      (await call(mentor, "PATCH", `${url}/courses/${s.id}`, { assign: true }))
        .json()
        .assignments.find((a: { id: string }) => a.id === s.id).status,
    ).toBe("assigned");
    expect((await call(mentee, "GET", `/v1/courses/${second.course.id}`)).statusCode).toBe(200);
    // Only the mentor takes courses out; the person keeps access.
    expect((await call(mentee, "DELETE", `${url}/courses/${s.id}`)).statusCode).toBe(403);
    expect((await call(mentor, "DELETE", `${url}/courses/${s.id}`)).statusCode).toBe(200);
    expect((await call(mentee, "GET", `/v1/courses/${second.course.id}`)).statusCode).toBe(200);

    for (const outsider of [otherMentee, trainer, admin, owner]) {
      expect((await call(outsider, "GET", `${url}/courses`)).statusCode).toBe(404);
      expect((await call(outsider, "GET", `${url}/course-options`)).statusCode).toBe(404);
      expect(
        (await call(outsider, "POST", `${url}/courses`, { courseId: course.id, assigneeId: outsider.user.id }))
          .statusCode,
      ).toBe(404);
    }
    const rows = await withTenant(
      ctx.services.sql,
      { tenantId: owner.user.tenantId, userId: admin.user.id },
      (tx) =>
        tx<
          { n: number }[]
        >`select count(*)::int as n from mentoring_course_assignments where workspace_id = ${workspaceId}`,
    );
    expect(rows[0]!.n).toBe(0);
  });
});
