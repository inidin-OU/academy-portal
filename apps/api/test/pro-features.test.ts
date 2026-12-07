import { createPublicAiTestApp } from "./public-fixtures.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, ProCard, ProDeck, ProDocument, ProInsights, ProPlanner } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { searchOwnDocuments } from "../src/pro/core.js";
import { sendMonthlyReports } from "../src/pro/report.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { SESSION_ZONES, bearer, databaseUrlInZone, operatorSession, uniqueSlug, type TestContext } from "./helpers.js";
import { createSql } from "../src/db/client.js";

let ctx: TestContext, learner: AuthResponse & { accountId: string }, free: AuthResponse;
const IP = "198.51.100.101";
const call = (
  u: AuthResponse,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  url: string,
  payload?: Record<string, unknown>,
) =>
  ctx.app.inject({
    method,
    url,
    remoteAddress: IP,
    headers: bearer(u.token),
    ...(payload === undefined ? {} : { payload }),
  });

beforeAll(async () => {
  ctx = await createPublicAiTestApp();
  const email = uniqueSlug("pro") + "@pro.test";
  const s = await operatorSession(ctx, email, IP);
  learner = {
    ...s,
    accountId: (await ctx.services.sql<{ id: string }[]>`select id from accounts where email = ${email}`)[0]!.id,
  };
  free = await operatorSession(ctx, uniqueSlug("free") + "@pro.test", IP);
  await ctx.services.sql`insert into platform_plans (account_id) values (${learner.accountId})`;
}, 60000);
afterAll(async () => {
  await ctx?.close();
});

describe("Pro for learners", () => {
  it("is for Pro only; others learn what it is", async () => {
    expect((await call(free, "GET", "/v1/pro")).json()).toEqual({ pro: false, eligible: true });
    expect((await call(free, "GET", "/v1/pro/planner")).json().error).toBe("pro_required");
    expect((await call(learner, "GET", "/v1/pro")).json()).toMatchObject({ pro: true });
  });

  it("plans goals and a weekly study plan, as a calendar with reminders", async () => {
    let p = (
      await call(learner, "POST", "/v1/pro/goals", { title: "Kapitel 3 verstehen", due: "2099-01-31" })
    ).json() as ProPlanner;
    const goal = p.goals[0]!;
    p = (await call(learner, "PATCH", `/v1/pro/goals/${goal.id}`, { done: true })).json();
    expect(p.goals[0]!.doneAt).not.toBeNull();
    p = (
      await call(learner, "POST", "/v1/pro/blocks", {
        weekday: 2,
        startMinute: 18 * 60,
        minutes: 45,
        title: "Vokabeln; Grammatik",
      })
    ).json();
    expect(p.blocks).toEqual([expect.objectContaining({ weekday: 2, startMinute: 1080, minutes: 45 })]);
    const ics = await call(learner, "GET", "/v1/pro/planner.ics");
    expect(ics.headers["content-type"]).toContain("text/calendar");
    expect(ics.body).toContain("RRULE:FREQ=WEEKLY;BYDAY=TU");
    expect(ics.body).toContain("DURATION:PT45M");
    expect(ics.body).toContain("TRIGGER:-PT10M");
    expect(ics.body).toContain("SUMMARY:Vokabeln\\; Grammatik");
    expect((await call(free, "PATCH", `/v1/pro/goals/${goal.id}`, { done: false })).statusCode).toBe(403);
  });

  it("keeps own documents as passages the companion can search", async () => {
    const md =
      "# Photosynthese\n\nPflanzen wandeln Licht in chemische Energie um. Dabei entsteht Sauerstoff.\n\n# Zellatmung\n\nZellen gewinnen Energie aus Glukose.";
    const r = await ctx.app.inject({
      method: "POST",
      url: "/v1/pro/documents",
      remoteAddress: IP,
      headers: {
        ...bearer(learner.token),
        "content-type": "application/octet-stream",
        "x-file-name": encodeURIComponent("Biologie.md"),
      },
      payload: Buffer.from(md),
    });
    expect(r.statusCode, r.body).toBe(200);
    const docs = r.json().documents as ProDocument[];
    expect(docs[0]).toMatchObject({ title: "Biologie", filename: "Biologie.md" });
    expect(docs[0]!.passages).toBeGreaterThanOrEqual(2);
    const hits = await searchOwnDocuments(
      ctx.services.sql,
      learner.accountId,
      "Wie entsteht Sauerstoff bei der Photosynthese?",
    );
    expect(hits[0]).toMatchObject({ title: "Biologie", heading: "Photosynthese" });
    expect(
      await searchOwnDocuments(
        ctx.services.sql,
        (await ctx.services.sql<{ id: string }[]>`select id from accounts where email = ${free.user.email}`)[0]!.id,
        "Sauerstoff",
      ),
    ).toEqual([]);
    const exe = await ctx.app.inject({
      method: "POST",
      url: "/v1/pro/documents",
      remoteAddress: IP,
      headers: { ...bearer(learner.token), "content-type": "application/octet-stream", "x-file-name": "tool.exe" },
      payload: Buffer.from("x"),
    });
    expect(exe.json().error).toBe("unsupported_file");
    // Its bytes are checked as every file the portal reads.
    const upload = (name: string, body: Buffer) =>
      ctx.app.inject({
        method: "POST",
        url: "/v1/pro/documents",
        remoteAddress: IP,
        headers: { ...bearer(learner.token), "content-type": "application/octet-stream", "x-file-name": name },
        payload: body,
      });
    const script = await upload(
      "notes.pdf",
      Buffer.from(
        [
          "%PDF-1.7",
          "1 0 obj",
          "<< /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>",
          "endobj",
          "%%EOF",
          "",
        ].join(String.fromCharCode(10)),
      ),
    );
    expect(script.statusCode).toBe(415);
    expect(script.json()).toMatchObject({
      error: "file_type_unsupported",
      message: expect.stringContaining("active content"),
    });
    const renamed = await upload(
      "notes.docx",
      Buffer.concat([Buffer.from([0x4d, 0x5a, 0x90, 0x00]), Buffer.from(" a program, not a document")]),
    );
    expect(renamed.json()).toMatchObject({
      error: "file_type_unsupported",
      message: expect.stringContaining("isn't a .docx file"),
    });
    expect((await call(learner, "DELETE", `/v1/pro/documents/${docs[0]!.id}`)).json().documents).toEqual([]);
  });

  it("writes, schedules and exports flashcards", async () => {
    const deck = ((await call(learner, "POST", "/v1/pro/decks", { title: "Биология" })).json().decks as ProDeck[])[0]!;
    let cards = (
      await call(learner, "POST", `/v1/pro/decks/${deck.id}/cards`, {
        front: "Was entsteht bei der Photosynthese?",
        back: "Sauerstoff",
      })
    ).json().cards as ProCard[];
    expect(cards).toHaveLength(1);
    const text =
      "Mitochondrien sind die Kraftwerke der Zelle. Ribosomen bauen Proteine zusammen. Der Zellkern enthält die Erbinformation.";
    cards = (await call(learner, "POST", `/v1/pro/decks/${deck.id}/generate`, { text, count: 2 })).json().cards;
    expect(cards).toHaveLength(3);
    const due = (await call(learner, "GET", `/v1/pro/review?deck=${deck.id}`)).json().cards as ProCard[];
    expect(due).toHaveLength(3);
    const reviewed = (await call(learner, "POST", `/v1/pro/cards/${due[0]!.id}/review`, { grade: 5 })).json()
      .card as ProCard;
    expect(reviewed).toMatchObject({ intervalDays: 1, repetitions: 1 });
    expect(new Date(reviewed.dueAt).getTime()).toBeGreaterThan(Date.now() + 20 * 3600_000);
    expect((await call(learner, "GET", `/v1/pro/review?deck=${deck.id}`)).json().cards).toHaveLength(2);
    const tsv = await call(learner, "GET", `/v1/pro/decks/${deck.id}/export`);
    expect(tsv.statusCode).toBe(200);
    expect(tsv.headers["content-disposition"]).toBe(
      `attachment; filename="________.txt"; filename*=UTF-8''${encodeURIComponent("Биология.txt")}`,
    );
    expect(tsv.body).toContain("Was entsteht bei der Photosynthese?\tSauerstoff");
    expect((await call(free, "GET", `/v1/pro/decks/${deck.id}/cards`)).statusCode).toBe(403);
  });

  it("shows insights and sends the monthly report to those who asked", async () => {
    let i = (await call(learner, "GET", "/v1/pro/insights")).json() as ProInsights;
    expect(i).toMatchObject({ cardsReviewed30: 1, goalsDone: 1, plannedMinutesPerWeek: 45, monthlyEmail: false });
    expect(i.activeDays30).toBeGreaterThanOrEqual(1);
    expect(i.streak).toBeGreaterThanOrEqual(1);
    i = (await call(learner, "PUT", "/v1/pro/insights/settings", { monthlyEmail: true })).json();
    expect(i.monthlyEmail).toBe(true);
    const mails = ctx.services.mailer as MemoryMailer,
      deps = { sql: ctx.services.sql, mailer: mails, config: loadConfig() };
    expect(await sendMonthlyReports(deps, { error: () => {} }, [learner.accountId])).toBe(1);
    expect(await sendMonthlyReports(deps, { error: () => {} }, [learner.accountId])).toBe(0);
    expect(mails.last(learner.user.email)?.text).toContain("1 / 0");

    // Once a month in whatever zone the database session counts: a Date for the month's date column went
    // out again on every run in Paris.
    for (const zone of SESSION_ZONES) {
      const zoned = createSql(databaseUrlInZone(ctx.config.databaseUrl, zone), { max: 1 });
      try {
        await zoned`update pro_report_settings set last_sent_month = null where account_id = ${learner.accountId}`;
        const run = () => sendMonthlyReports({ ...deps, sql: zoned }, { error: () => {} }, [learner.accountId]);
        expect({ zone, first: await run(), again: await run() }).toEqual({ zone, first: 1, again: 0 });
      } finally {
        await zoned.end();
      }
    }
  });
});
