import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import type { AuthResponse, InboxContacts, InboxPerson } from "@academy/contracts";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = (method: "GET" | "POST" | "PATCH", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload && { payload }) });
const ids = (people: InboxPerson[]) => people.map((p) => p.id);
const contacts = async (token: string) => (await call("GET", "/v1/inbox/contacts", token)).json() as InboxContacts;

describe("contacts", () => {
  it("list classmates, teachers, the team and the administrators; colleagues are found by search", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    const cleo = await addUser(ctx.app, owner, "student");
    const klass = (await call("POST", "/v1/classes", trainer.token, { name: "Class 7b" })).json().class as {
      id: string;
    };
    await call("POST", `/v1/classes/${klass.id}/members`, trainer.token, { userIds: [ana.user.id, ben.user.id] });
    await call("POST", `/v1/classes/${klass.id}/members`, trainer.token, {
      userIds: [trainer.user.id],
      role: "teacher",
    });
    // Ana and Cleo report to the trainer.
    await ctx.services
      .sql`update users set manager_id = ${trainer.user.id} where id in (${ana.user.id}, ${cleo.user.id})`;

    const mine = await contacts(ana.token);
    expect(mine.searchesColleagues).toBe(true);
    const c = mine.classes.find((x) => x.id === klass.id)!;
    expect(ids(c.teachers)).toEqual([trainer.user.id]);
    expect(ids(c.learners)).toEqual([ben.user.id]);
    expect(mine.team?.manager?.id).toBe(trainer.user.id);
    expect(ids(mine.team!.peers)).toEqual([cleo.user.id]);
    expect(ids(mine.admins)).toContain(owner.user.id);
    expect(ids((await contacts(trainer.token)).team!.reports).sort()).toEqual([ana.user.id, cleo.user.id].sort());

    // Cleo isn't in any group of Ana's, but she is a colleague: found and written to.
    const found = (await call("GET", `/v1/inbox/people?q=${encodeURIComponent(cleo.user.name)}`, ana.token)).json()
      .people as InboxPerson[];
    expect(ids(found)).toContain(cleo.user.id);
    expect(
      (
        await call("POST", "/v1/inbox", ana.token, {
          recipientIds: [cleo.user.id],
          subject: "Lunch",
          body: "Lunch today?",
        })
      ).statusCode,
    ).toBe(201);
  });

  it("give learners from the catalog the trainers of what they learn and their course mates only", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const colleague = await addUser(ctx.app, owner, "student");
    const { course } = await draftCourse(ctx.app, owner.token, "Open course");
    await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
    await call("PATCH", `/v1/courses/${course.id}/settings`, owner.token, { listedPublicly: true });

    // A platform account joins from the catalog and enrols.
    const mailer = ctx.services.mailer as MemoryMailer;
    const email = `catalog-${randomBytes(4).toString("hex")}@example.com`;
    await ctx.app.inject({ method: "POST", url: "/v1/accounts", payload: { name: "Kim Katalog", email } });
    const token = decodeURIComponent(/#token=([^\s"<]+)/.exec(mailer.last(email)!.text)![1]!);
    const account = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/accounts/confirm",
        payload: { token, password: "Catalog pass phrase 7!" },
      })
    ).json() as AuthResponse;
    const kim = (await call("POST", `/v1/public/orgs/${owner.slug}/join`, account.token)).json() as AuthResponse;
    expect((await call("POST", `/v1/courses/${course.id}/enroll`, kim.token)).statusCode).toBeLessThan(300);

    const mine = await contacts(kim.token);
    expect(mine.searchesColleagues).toBe(false);
    expect(mine.team).toBeNull();
    expect(mine.admins).toEqual([]);
    expect(ids(mine.courses.find((c) => c.id === course.id)!.trainers)).toEqual([owner.user.id]);

    // The course's author, yes; the organisation's other people, no.
    const people = ids((await call("GET", "/v1/inbox/people", kim.token)).json().people as InboxPerson[]);
    expect(people).toContain(owner.user.id);
    expect(people).not.toContain(colleague.user.id);
    expect(
      (await call("POST", "/v1/inbox", kim.token, { recipientIds: [colleague.user.id], subject: "Hi", body: "Hello" }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await call("POST", "/v1/inbox", kim.token, {
          recipientIds: [owner.user.id],
          subject: "Question",
          body: "Is there a certificate?",
        })
      ).statusCode,
    ).toBe(201);
  });
});
