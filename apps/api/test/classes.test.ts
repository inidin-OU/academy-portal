import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

async function publishedCourse(token: string, title = "Fire safety") {
  const c = await draftCourse(ctx.app, token, title);
  expect((await call("POST", `/v1/courses/${c.course.id}/publish`, token)).statusCode).toBe(200);
  return c;
}

const visibleTo = async (token: string) =>
  (await call("GET", "/v1/courses", token)).json().courses as { id: string; dueAt?: string | null }[];

describe("course access", () => {
  it("restricted courses open only to assigned classes and people", async () => {
    const owner = await signup(ctx.app);
    const teacher = await addUser(ctx.app, owner, "trainer");
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    const { course, lo } = await publishedCourse(teacher.token);

    // Organisation-wide by default.
    expect((await visibleTo(ana.token)).map((c) => c.id)).toContain(course.id);

    // Teachers may restrict access, but not sell or publish to the world.
    expect(
      (await call("PATCH", `/v1/courses/${course.id}/settings`, teacher.token, { access: "restricted" })).json().course
        .access,
    ).toBe("restricted");
    expect(
      (await call("PATCH", `/v1/courses/${course.id}/settings`, teacher.token, { priceCents: 4900 })).statusCode,
    ).toBe(403);
    expect(
      (await call("PATCH", `/v1/courses/${course.id}/settings`, teacher.token, { listedPublicly: true })).statusCode,
    ).toBe(403);

    expect(await visibleTo(ana.token)).toEqual([]);
    expect((await call("GET", `/v1/courses/${course.id}`, ana.token)).statusCode).toBe(404);
    expect(
      (await call("PUT", `/v1/learning-objects/${lo.id}/progress`, ana.token, { positionMs: 1000 })).statusCode,
    ).toBe(404);
    expect((await call("GET", `/v1/courses/${course.id}/progress`, ana.token)).statusCode).toBe(404);

    // Through a class, with a due date.
    const klass = (await call("POST", "/v1/classes", teacher.token, { name: "Class 7b" })).json().class;
    expect((await call("POST", "/v1/classes", teacher.token, { name: "Class 7b" })).statusCode).toBe(409);
    expect(
      (await call("POST", `/v1/classes/${klass.id}/members`, teacher.token, { userIds: [ana.user.id] })).json().added,
    ).toBe(1);
    const due = "2030-01-31T12:00:00.000Z";
    expect(
      (await call("POST", `/v1/courses/${course.id}/assign`, teacher.token, { classId: klass.id, dueAt: due }))
        .statusCode,
    ).toBe(200);
    const [seen] = await visibleTo(ana.token);
    expect(seen).toMatchObject({ id: course.id, dueAt: due });
    expect((await call("GET", `/v1/courses/${course.id}`, ana.token)).statusCode).toBe(200);
    expect(await visibleTo(ben.token)).toEqual([]);

    // Individually, then taken away again.
    expect(
      (await call("POST", `/v1/courses/${course.id}/assign`, teacher.token, { userIds: [ben.user.id] })).json().people,
    ).toBe(1);
    expect((await visibleTo(ben.token)).map((c) => c.id)).toEqual([course.id]);
    const view = (await call("GET", `/v1/courses/${course.id}/assignments`, teacher.token)).json();
    expect(view.access).toBe("restricted");
    expect(view.classes).toEqual([{ classId: klass.id, name: "Class 7b", dueAt: due, learners: 1 }]);
    expect(view.people.map((p: { userId: string; source: string }) => [p.userId, p.source])).toEqual([
      [ben.user.id, "assigned"],
    ]);
    expect(
      (await call("DELETE", `/v1/courses/${course.id}/assign/people/${ben.user.id}`, teacher.token)).statusCode,
    ).toBe(200);
    expect(await visibleTo(ben.token)).toEqual([]);

    // Removing a class assignment closes it for the class.
    expect(
      (await call("DELETE", `/v1/courses/${course.id}/assign/classes/${klass.id}`, teacher.token)).statusCode,
    ).toBe(200);
    expect(await visibleTo(ana.token)).toEqual([]);

    // Teachers find people for classes; learners can't list them.
    const people = (await call("GET", "/v1/people", teacher.token)).json().people as { id: string }[];
    expect(people.map((p) => p.id)).toEqual(expect.arrayContaining([ana.user.id, ben.user.id]));
    expect((await call("GET", "/v1/people", ana.token)).statusCode).toBe(403);

    // Learners can't manage classes.
    expect((await call("GET", "/v1/classes", ana.token)).statusCode).toBe(403);
    expect(
      (await call("POST", `/v1/courses/${course.id}/assign`, ana.token, { userIds: [ana.user.id] })).statusCode,
    ).toBe(403);
  });

  it("teachers change and remove a course's description after creating it; learners can't", async () => {
    const owner = await signup(ctx.app);
    const teacher = await addUser(ctx.app, owner, "trainer");
    const ana = await addUser(ctx.app, owner, "student");
    const { course } = await publishedCourse(teacher.token);
    const url = `/v1/courses/${course.id}/settings`;
    const shown = async () => (await call("GET", `/v1/courses/${course.id}`, ana.token)).json().course.summary;

    const set = await call("PATCH", url, teacher.token, { summary: "  What to do when it burns.\nFor everyone.  " });
    expect(set.json().course).toMatchObject({
      title: course.title,
      summary: "What to do when it burns.\nFor everyone.",
    });
    expect(await shown()).toBe("What to do when it burns.\nFor everyone.");

    // Another setting leaves it as it is.
    await call("PATCH", url, teacher.token, { access: "organisation" });
    expect(await shown()).toBe("What to do when it burns.\nFor everyone.");

    expect((await call("PATCH", url, teacher.token, { summary: "x".repeat(2001) })).statusCode).toBe(400);
    expect((await call("PATCH", url, ana.token, { summary: "Mine" })).statusCode).toBe(403);

    expect((await call("PATCH", url, teacher.token, { summary: "" })).json().course.summary).toBe("");
    expect(await shown()).toBe("");
  });

  it("teachers rename a course; its address stays and learners can't", async () => {
    const owner = await signup(ctx.app);
    const teacher = await addUser(ctx.app, owner, "trainer");
    const ana = await addUser(ctx.app, owner, "student");
    const { course } = await publishedCourse(teacher.token);
    const url = `/v1/courses/${course.id}/settings`;

    const renamed = (await call("PATCH", url, teacher.token, { title: "  Fire safety at work " })).json().course;
    expect(renamed).toMatchObject({ title: "Fire safety at work", slug: course.slug, summary: course.summary });
    expect((await call("GET", `/v1/courses/${course.id}`, ana.token)).json().course.title).toBe("Fire safety at work");

    // Another setting leaves it; a title is never empty.
    expect((await call("PATCH", url, teacher.token, { summary: "" })).json().course.title).toBe("Fire safety at work");
    expect((await call("PATCH", url, teacher.token, { title: "   " })).statusCode).toBe(400);
    expect((await call("PATCH", url, ana.token, { title: "Mine" })).statusCode).toBe(403);
  });

  it("admins set a price and public listing; assigning requires a class or people", async () => {
    const owner = await signup(ctx.app);
    const { course } = await publishedCourse(owner.token);
    const res = await call("PATCH", `/v1/courses/${course.id}/settings`, owner.token, {
      listedPublicly: true,
      priceCents: 4900,
      currency: "chf",
    });
    expect(res.json().course).toMatchObject({
      listedPublicly: true,
      priceCents: 4900,
      currency: "chf",
      access: "organisation",
    });
    expect((await call("PATCH", `/v1/courses/${course.id}/settings`, owner.token, { priceCents: 10 })).statusCode).toBe(
      400,
    );
    expect(
      (await call("PATCH", `/v1/courses/${course.id}/settings`, owner.token, { priceCents: null })).json().course
        .priceCents,
    ).toBeNull();
    expect((await call("POST", `/v1/courses/${course.id}/assign`, owner.token, {})).statusCode).toBe(400);
  });
});

describe("classes", () => {
  it("shows a progress matrix with overdue work, and a student overview", async () => {
    const owner = await signup(ctx.app);
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    const teacherInClass = await addUser(ctx.app, owner, "trainer");
    const { course, lo } = await publishedCourse(owner.token, "First aid");
    const klass = (
      await call("POST", "/v1/classes", owner.token, { name: "Night shift", description: "Ward 3" })
    ).json().class;
    await call("POST", `/v1/classes/${klass.id}/members`, owner.token, { userIds: [ana.user.id, ben.user.id] });
    await call("POST", `/v1/classes/${klass.id}/members`, owner.token, {
      userIds: [teacherInClass.user.id],
      role: "teacher",
    });
    expect(
      (
        await call("POST", `/v1/classes/${klass.id}/members`, owner.token, {
          userIds: ["00000000-0000-4000-8000-000000000000"],
        })
      ).statusCode,
    ).toBe(400);
    await call("POST", `/v1/courses/${course.id}/assign`, owner.token, {
      classId: klass.id,
      dueAt: "2020-01-01T00:00:00Z",
    });

    expect(
      (await call("PUT", `/v1/learning-objects/${lo.id}/progress`, ana.token, { completed: true })).statusCode,
    ).toBe(200);

    const detail = (await call("GET", `/v1/classes/${klass.id}`, owner.token)).json().class;
    expect(detail).toMatchObject({ name: "Night shift", description: "Ward 3", learners: 2, teachers: 1, courses: 1 });
    expect(detail.assignments).toEqual([
      { courseId: course.id, title: "First aid", dueAt: "2020-01-01T00:00:00.000Z" },
    ]);

    const matrix = (await call("GET", `/v1/classes/${klass.id}/progress`, owner.token)).json();
    const cell = (userId: string) => matrix.rows.find((r: { userId: string }) => r.userId === userId).cells[0];
    expect(matrix.rows).toHaveLength(2);
    expect(cell(ana.user.id)).toMatchObject({ percent: 100, overdue: false });
    expect(cell(ana.user.id).completedAt).not.toBeNull();
    expect(cell(ben.user.id)).toEqual({ courseId: course.id, percent: 0, completedAt: null, overdue: true });

    const student = (await call("GET", `/v1/students/${ben.user.id}`, owner.token)).json();
    expect(student.user).toMatchObject({ id: ben.user.id, status: "active" });
    expect(student.classes).toEqual([{ id: klass.id, name: "Night shift", role: "learner" }]);
    expect(student.courses).toEqual([
      expect.objectContaining({ courseId: course.id, percent: 0, overdue: true, via: "class" }),
    ]);

    // Renaming, removing a member, deleting the class.
    expect(
      (await call("PATCH", `/v1/classes/${klass.id}`, owner.token, { name: "Night shift A" })).json().class.name,
    ).toBe("Night shift A");
    expect((await call("DELETE", `/v1/classes/${klass.id}/members/${ben.user.id}`, owner.token)).statusCode).toBe(200);
    expect((await call("GET", "/v1/classes", owner.token)).json().classes[0]).toMatchObject({ learners: 1 });
    expect((await call("DELETE", `/v1/classes/${klass.id}`, owner.token)).statusCode).toBe(200);
    expect((await call("GET", `/v1/classes/${klass.id}`, owner.token)).statusCode).toBe(404);
  });

  it("erasure removes class memberships and enrollments", async () => {
    const owner = await signup(ctx.app);
    const ana = await addUser(ctx.app, owner, "student");
    const { course } = await publishedCourse(owner.token);
    const klass = (await call("POST", "/v1/classes", owner.token, { name: "Erase me" })).json().class;
    await call("POST", `/v1/classes/${klass.id}/members`, owner.token, { userIds: [ana.user.id] });
    await call("POST", `/v1/courses/${course.id}/assign`, owner.token, { userIds: [ana.user.id] });
    const exported = (await call("GET", "/v1/me/export", ana.token)).json();
    expect(exported.courses.classes).toHaveLength(1);
    expect(exported.courses.enrollments).toHaveLength(1);
    const erased = (await call("DELETE", `/v1/admin/users/${ana.user.id}`, owner.token)).json().erasure;
    expect(erased.deleted).toMatchObject({ classMembers: 1, courseEnrollments: 1 });
  });
});

describe("bulk invitations", () => {
  it("previews, then invites new people and adds everyone to a class", async () => {
    const owner = await signup(ctx.app);
    const existing = await addUser(ctx.app, owner, "student");
    const klass = (await call("POST", "/v1/classes", owner.token, { name: "Import" })).json().class;
    const rows = [
      { name: "Carla Rossi", email: "Carla@Example.com" },
      { name: "Dev Patel", email: "dev@example.com", role: "Instructor" },
      { name: "Carla again", email: "carla@example.com" },
      { name: "", email: "noname@example.com" },
      { name: "Bad Mail", email: "not-an-email" },
      { name: "Wrong role", email: "role@example.com", role: "boss" },
      { name: "Already here", email: existing.user.email },
    ];

    const preview = await call("POST", "/v1/users/bulk-invite", owner.token, { rows, classId: klass.id });
    expect(preview.statusCode).toBe(200);
    expect(
      preview
        .json()
        .rows.map((r: { line: number; outcome: string; problem?: string }) => [r.line, r.outcome, r.problem]),
    ).toEqual([
      [1, "invite", undefined],
      [2, "invite", undefined],
      [3, "duplicate", undefined],
      [4, "invalid", "name"],
      [5, "invalid", "email"],
      [6, "invalid", "role"],
      [7, "existing", undefined],
    ]);
    expect(preview.json().summary).toEqual({ invite: 2, existing: 1, invalid: 4 });
    // Nothing happened yet.
    expect((await call("GET", "/v1/users", owner.token)).json().users).toHaveLength(2);

    const done = (
      await call("POST", "/v1/users/bulk-invite", owner.token, { rows, classId: klass.id, dryRun: false, locale: "de" })
    ).json();
    expect(done.rows.filter((r: { outcome: string }) => r.outcome === "invited")).toHaveLength(2);
    expect(done.rows.find((r: { line: number }) => r.line === 7).outcome).toBe("added_to_class");

    const users = (await call("GET", "/v1/users", owner.token)).json().users as {
      email: string;
      roles: string[];
      status: string;
    }[];
    expect(users.find((u) => u.email === "dev@example.com")).toMatchObject({ roles: ["trainer"], status: "invited" });
    const mailer = ctx.services.mailer as MemoryMailer;
    expect(mailer.last("carla@example.com")?.subject).toBeTruthy();
    const members = (await call("GET", `/v1/classes/${klass.id}`, owner.token)).json().class.members as {
      email: string;
      role: string;
    }[];
    expect(members).toHaveLength(3);
    expect(members.find((m) => m.email === "dev@example.com")?.role).toBe("teacher");

    // Running the same sheet again changes nothing.
    const again = (await call("POST", "/v1/users/bulk-invite", owner.token, { rows, dryRun: false })).json();
    expect(again.summary.invite).toBe(0);

    const instructor: AuthResponse = await addUser(ctx.app, owner, "trainer");
    expect((await call("POST", "/v1/users/bulk-invite", instructor.token, { rows })).statusCode).toBe(403);
  });
});

describe("my classes", () => {
  it("shows members their classes: classmates by name only, the courses with their own progress", async () => {
    const owner = await signup(ctx.app);
    const teacher = await addUser(ctx.app, owner, "trainer");
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    const outsider = await addUser(ctx.app, owner, "student");
    const { course } = await publishedCourse(teacher.token, "Hygiene");
    const klass = (
      await call("POST", "/v1/classes", teacher.token, { name: "Ward 4", description: "Late shift" })
    ).json().class;
    await call("POST", `/v1/classes/${klass.id}/members`, teacher.token, { userIds: [ana.user.id, ben.user.id] });
    await call("POST", `/v1/classes/${klass.id}/members`, teacher.token, {
      userIds: [teacher.user.id],
      role: "teacher",
    });
    await call("POST", `/v1/courses/${course.id}/assign`, teacher.token, {
      classId: klass.id,
      dueAt: "2020-01-01T00:00:00Z",
    });

    const list = (await call("GET", "/v1/me/classes", ana.token)).json().classes;
    expect(list).toEqual([
      expect.objectContaining({
        id: klass.id,
        name: "Ward 4",
        description: "Late shift",
        myRole: "learner",
        learners: 2,
        courses: 1,
        teachers: [teacher.user.name],
      }),
    ]);
    expect((await call("GET", "/v1/me/classes", outsider.token)).json().classes).toEqual([]);

    const detail = (await call("GET", `/v1/me/classes/${klass.id}`, ana.token)).json().class;
    expect(detail.teachers.map((p: { userId: string }) => p.userId)).toEqual([teacher.user.id]);
    expect(detail.learners.map((p: { userId: string; me: boolean }) => [p.userId, p.me]).sort()).toEqual(
      [
        [ana.user.id, true],
        [ben.user.id, false],
      ].sort(),
    );
    // Name and picture, never an email address.
    expect(JSON.stringify(detail)).not.toContain(ben.user.email);
    expect(detail.courses).toEqual([
      {
        courseId: course.id,
        title: "Hygiene",
        dueAt: "2020-01-01T00:00:00.000Z",
        percent: 0,
        completedAt: null,
        overdue: true,
      },
    ]);
    expect((await call("GET", `/v1/me/classes/${klass.id}`, outsider.token)).statusCode).toBe(404);

    // A study group with a classmate, picked without knowing their email.
    const hub = (await call("POST", "/v1/hubs", ana.token, { name: "Ward 4 study group" })).json().hub;
    const added = await call("POST", `/v1/hubs/${hub.id}/members`, ana.token, { userId: ben.user.id, role: "editor" });
    expect(added.statusCode).toBe(201);
    expect(added.json().member).toMatchObject({ userId: ben.user.id, role: "editor" });
    expect((await call("POST", `/v1/hubs/${hub.id}/members`, ana.token, { role: "editor" })).statusCode).toBe(400);
  });
});
