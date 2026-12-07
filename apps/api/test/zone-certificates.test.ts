import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { plannerBlocks, plannerIcs } from "../src/pro/core.js";
import { vtimezone } from "../src/time/ical.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

// Completions, study blocks and live series keep a person's zone (ADR 0535, W7 and W8, bundle Z4b part 3b). Instants
// are written in UTC: on 14 March 2027 at 12:00Z it is Sunday 13:00 in Paris and Monday 01:00 in Auckland (+13:00).

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (method: "GET" | "POST", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

describe("a calendar file's zone", () => {
  it("describes the changes of time of a zone, and a zone without them", () => {
    const paris = vtimezone("Europe/Paris", new Date("2027-01-15T12:00:00Z"), 1).join("\n");
    expect(paris).toContain("TZID:Europe/Paris");
    expect(paris).toContain("BEGIN:DAYLIGHT\nDTSTART:20270328T020000\nTZOFFSETFROM:+0100\nTZOFFSETTO:+0200");
    expect(paris).toContain("BEGIN:STANDARD\nDTSTART:20271031T030000\nTZOFFSETFROM:+0200\nTZOFFSETTO:+0100");
    const kathmandu = vtimezone("Asia/Kathmandu", new Date("2027-01-15T12:00:00Z")).join("\n");
    expect(kathmandu).toContain("TZOFFSETFROM:+0545\nTZOFFSETTO:+0545");
    expect(kathmandu).not.toContain("DAYLIGHT");
  });

  it("puts a study block on its weekday and time where it was planned", () => {
    const at = new Date("2027-03-14T12:00:00Z");
    const block = { id: randomUUID(), weekday: 1, startMinute: 18 * 60, minutes: 30, title: "Vocabulary" };
    const ics = plannerIcs(
      [
        { ...block, zone: "Pacific/Auckland" },
        { ...block, id: randomUUID(), zone: "Europe/Paris" },
      ],
      at,
    );
    // Monday is today in Auckland, tomorrow in Paris.
    expect(ics).toContain("DTSTART;TZID=Pacific/Auckland:20270315T180000");
    expect(ics).toContain("DTSTART;TZID=Europe/Paris:20270315T180000");
    expect(ics).toContain("BEGIN:VTIMEZONE\r\nTZID:Pacific/Auckland");
    expect(ics).toContain("BEGIN:VTIMEZONE\r\nTZID:Europe/Paris");
    expect(ics).toContain("RRULE:FREQ=WEEKLY;BYDAY=MO");
  });
});

describe("a person's zone kept on insert", () => {
  it("goes with a study block and a live series", async () => {
    const { sql } = ctx.services;
    const [a] = await sql<{ id: string }[]>`
      insert into accounts (email, name, time_zone) values (${`p-${randomUUID()}@people.test`}, 'Pia', 'Pacific/Auckland')
      returning id`;
    await sql`insert into pro_study_blocks (account_id, weekday, start_minute, minutes, title)
      values (${a!.id}, 3, 600, 45, 'Grammar')`;
    expect((await plannerBlocks(sql, a!.id)).map((b) => b.zone)).toEqual(["Pacific/Auckland"]);

    const owner = await signup(ctx.app);
    await sql`update accounts set time_zone = 'Asia/Tokyo' where id = (select account_id from users where id = ${owner.user.id})`;
    const [series] = await sql<{ zone: string }[]>`
      insert into live_series (tenant_id, created_by) values (${owner.user.tenantId}, ${owner.user.id})
      returning customer_time_zone as zone`;
    expect(series!.zone).toBe("Asia/Tokyo");
  });

  it("names the day of completion in the learner's zone at completion, and keeps it", async () => {
    const { sql } = ctx.services;
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    await sql`update accounts set time_zone = 'Pacific/Auckland'
      where id = (select account_id from users where id = ${learner.user.id})`;
    const { course } = await draftCourse(ctx.app, owner.token, "Fire safety");
    await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
    const team = (await call("POST", "/v1/teams", owner.token, { name: "Zones" })).json().team;
    await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [learner.user.id] });
    await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, { courseId: course.id, kind: "mandatory" });
    // Completed on 14 March 2027 at 12:00Z: the 15th in Auckland, the 14th in Paris.
    const [record] = await sql<{ id: string; zone: string }[]>`
      update training_records set status = 'completed', completed_at = '2027-03-14T12:00:00Z', passed = true
      where user_id = ${learner.user.id} returning id, customer_time_zone as zone`;
    expect(record!.zone).toBe("Pacific/Auckland");
    // A later change of the learner's zone does not move the day the certificate names.
    await sql`update accounts set time_zone = 'Europe/Paris'
      where id = (select account_id from users where id = ${learner.user.id})`;
    await sql`update training_records set score = 0.9 where id = ${record!.id}`;
    const certificate = (await call("GET", `/v1/certificates/${record!.id}`, learner.token)).json().certificate;
    expect(certificate).toMatchObject({ completedAt: "2027-03-14T12:00:00.000Z", timeZone: "Pacific/Auckland" });
  });
});
