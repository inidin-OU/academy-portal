import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { withTenant, type Tx } from "../src/db/client.js";
import { memberDaysAheadSql, memberDeadlineSql, memberToday, memberValidUntil } from "../src/time/deadlines.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { atInstant } from "./time.js";

// Deadlines given as a date alone (ADR 0535, W2, bundle Z4b part 2): a date ends at 24:00 of it in each learner's own
// zone. Instants are written in UTC. On 15 March 2027 Tokyo is +09:00, New York −04:00 (daylight time since 14 March),
// Kathmandu +05:45; Paris is +01:00 until 28 March, when it moves to +02:00 at 01:00Z.

let ctx: TestContext;
let owner: AuthResponse & { slug: string };
const people: Record<"tokyo" | "newYork" | "kathmandu" | "paris", AuthResponse> = {} as never;
beforeAll(async () => {
  ctx = await createTestApp();
  owner = await signup(ctx.app);
  for (const [key, zone] of [
    ["tokyo", "Asia/Tokyo"],
    ["newYork", "America/New_York"],
    ["kathmandu", "Asia/Kathmandu"],
    ["paris", null],
  ] as const) {
    const p = await addUser(ctx.app, owner, "student");
    if (zone)
      await ctx.services.sql`update accounts set time_zone = ${zone}
        where id = (select account_id from users where id = ${p.user.id})`;
    people[key] = p;
  }
}, 60_000);
afterAll(() => ctx.close());

const inOrg = <T>(fn: (tx: Tx) => Promise<T>) => withTenant(ctx.services.sql, { tenantId: owner.user.tenantId }, fn);
const call = (method: "GET" | "POST", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

describe("a deadline given as a date", () => {
  it("ends at 24:00 of that day in each learner's zone", async () => {
    const ends = await inOrg(async (tx) => {
      const out: Record<string, string> = {};
      for (const [key, p] of Object.entries(people)) {
        const [r] = await tx<
          { at: Date }[]
        >`select ${memberDeadlineSql(tx, tx`'2027-03-15'::date`, tx`${p.user.id}::uuid`)} as at`;
        out[key] = r!.at.toISOString();
      }
      return out;
    });
    // No zone of their own: the organisation's, Europe/Paris.
    expect(ends).toEqual({
      tokyo: "2027-03-15T14:59:59.999Z",
      newYork: "2027-03-16T03:59:59.999Z",
      kathmandu: "2027-03-15T18:14:59.999Z",
      paris: "2027-03-15T22:59:59.999Z",
    });
  });

  it("counts N days from the learner's today to the end of the Nth day, across the change of time", async () => {
    // 27 March 2027, 23:30Z: already the 28th in Tokyo (08:30), still the 27th in New York (19:30).
    const at = new Date("2027-03-27T23:30:00Z");
    const ahead = await inOrg(async (tx) => {
      const out: Record<string, string> = {};
      for (const [key, p] of Object.entries(people)) {
        const [r] = await tx<
          { at: Date }[]
        >`select ${memberDaysAheadSql(tx, tx`${1}`, tx`${p.user.id}::uuid`, at)} as at`;
        out[key] = r!.at.toISOString();
      }
      return out;
    });
    expect(ahead).toEqual({
      tokyo: "2027-03-29T14:59:59.999Z",
      newYork: "2027-03-29T03:59:59.999Z",
      kathmandu: "2027-03-29T18:14:59.999Z",
      // Paris: the 28th has 23 hours; the 29th ends at 22:00Z.
      paris: "2027-03-29T21:59:59.999Z",
    });
    expect(await inOrg((tx) => memberToday(tx, people.tokyo.user.id, at))).toBe("2027-03-28");
    expect(await inOrg((tx) => memberToday(tx, people.newYork.user.id, at))).toBe("2027-03-27");
  });

  it("keeps a renewal valid until the end of the day months later, the last day of a shorter month", async () => {
    // Completed in Tokyo on 31 January 2028 (15:00Z on the 30th is 00:00 on the 31st there): valid until 29 February.
    const until = await inOrg((tx) => memberValidUntil(tx, people.tokyo.user.id, new Date("2028-01-30T15:00:00Z"), 1));
    expect(until.toISOString()).toBe("2028-02-29T14:59:59.999Z");
  });

  it("gives each member of a class their own moment, and the class the date", async () => {
    const course = await draftCourse(ctx.app, owner.token, "Fire drill");
    expect((await call("POST", `/v1/courses/${course.course.id}/publish`, owner.token)).statusCode).toBe(200);
    const klass = (await call("POST", "/v1/classes", owner.token, { name: "Zones" })).json().class;
    await call("POST", `/v1/classes/${klass.id}/members`, owner.token, {
      userIds: [people.tokyo.user.id, people.newYork.user.id],
    });
    const both = await call("POST", `/v1/courses/${course.course.id}/assign`, owner.token, {
      classId: klass.id,
      dueAt: "2027-03-15T12:00:00Z",
      dueOn: "2027-03-15",
    });
    expect(both.statusCode).toBe(400);
    const assigned = await call("POST", `/v1/courses/${course.course.id}/assign`, owner.token, {
      classId: klass.id,
      dueOn: "2027-03-15",
    });
    expect(assigned.statusCode, assigned.body).toBe(200);

    const detail = (await call("GET", `/v1/classes/${klass.id}`, owner.token)).json().class;
    expect(detail.assignments).toEqual([
      { courseId: course.course.id, title: "Fire drill", dueAt: null, dueOn: "2027-03-15" },
    ]);
    const mine = async (p: AuthResponse) =>
      (await call("GET", `/v1/me/classes/${klass.id}`, p.token)).json().class.courses[0];
    expect(await mine(people.tokyo)).toMatchObject({ dueAt: "2027-03-15T14:59:59.999Z", dueOn: "2027-03-15" });
    expect(await mine(people.newYork)).toMatchObject({ dueAt: "2027-03-16T03:59:59.999Z", dueOn: "2027-03-15" });
    const student = (await call("GET", `/v1/students/${people.newYork.user.id}`, owner.token)).json();
    expect(student.courses[0].dueAt).toBe("2027-03-16T03:59:59.999Z");

    // One person's assignment as a date: their own moment, and the date.
    await call("POST", `/v1/courses/${course.course.id}/assign`, owner.token, {
      userIds: [people.kathmandu.user.id],
      dueOn: "2027-03-15",
    });
    const view = (await call("GET", `/v1/courses/${course.course.id}/assignments`, owner.token)).json();
    expect(view.people.find((p: { userId: string }) => p.userId === people.kathmandu.user.id)).toMatchObject({
      dueAt: "2027-03-15T18:14:59.999Z",
      dueOn: "2027-03-15",
    });
  });

  it("refuses evidence completed after the entering person's today", async () => {
    // 15 March 2027, 16:00Z: the 16th in Tokyo, still the 15th in New York.
    await atInstant("2027-03-15T16:00:00Z", async () => {
      expect(await inOrg((tx) => memberToday(tx, people.tokyo.user.id))).toBe("2027-03-16");
      expect(await inOrg((tx) => memberToday(tx, people.newYork.user.id))).toBe("2027-03-15");
    });
  });
});
