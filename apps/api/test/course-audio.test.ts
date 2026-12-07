import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AiModelRole, AiPurpose, AuthResponse, CourseAudioView } from "@academy/contracts";
import { AiKeys, inScope, insertConnection, saveRoutes, saveScopeSettings, setModel } from "../src/ai/connections.js";
import { makeDueAudio } from "../src/audio/worker.js";
import { speakable } from "../src/audio/course-audio.js";
import { balanceOf } from "../src/companion/orders.js";
import { unzipStored } from "../src/interop/zip.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** Courses as audio versions (ADR 0438). */

/** What the speech server was asked to read: the text and the voice. */
const spoken: { text: string; voice: string }[] = [];

/** An OpenAI-compatible speech server with two English voices. */
function speechServer(): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const path = req.url ?? "";
      const json = (v: unknown, status = 200) => (
        res.writeHead(status, { "content-type": "application/json" }),
        res.end(JSON.stringify(v))
      );
      if (path.endsWith("/audio/voices"))
        return json({
          voices: [
            { id: "anna", languages: ["en"] },
            { id: "ben", languages: ["en"] },
          ],
        });
      if (path.endsWith("/models")) return json({ data: [{ id: "tts-1" }] });
      if (path.endsWith("/audio/speech")) {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { input: string; voice: string };
        spoken.push({ text: body.input, voice: body.voice });
        res.writeHead(200, { "content-type": "audio/mpeg" });
        return res.end(Buffer.from(`ID3 ${body.voice}: ${body.input}`.padEnd(4000, ".")));
      }
      json({ error: "not here" }, 404);
    });
  });
}

let speech: Server;
let ctx: TestContext;
const url = () => `http://127.0.0.1:${(speech.address() as AddressInfo).port}`;
const sql = () => ctx.services.sql;
const deps = () => ({
  sql: sql(),
  router: ctx.services.aiRouter,
  store: ctx.services.store,
  config: ctx.config,
  log: { error: () => {} },
});

beforeAll(async () => {
  speech = speechServer();
  await new Promise<void>((r) => speech.listen(0, "127.0.0.1", r));
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  // The test database is shared: the next files expect no platform AI settings.
  await sql()`delete from platform.ai_connections`;
  await sql()`delete from platform.ai_scope_settings`;
  await ctx.close();
  speech.close();
});

const call = (
  u: AuthResponse,
  method: "GET" | "POST" | "PUT",
  path: string,
  payload?: object,
  headers: Record<string, string> = {},
) =>
  ctx.app.inject({ method, url: path, headers: { ...bearer(u.token), ...headers }, ...(payload ? { payload } : {}) });

/** A course with reading lessons, written straight into the database. */
async function course(tenantId: string, createdBy: string, lessons: string[], ownerAccountId: string | null = null) {
  const [c] = await sql()<{ id: string }[]>`
    insert into courses (tenant_id, slug, title, summary, created_by, owner_account_id) values (${tenantId}, ${`audio-${randomUUID().slice(0, 8)}`}, 'Listening', '', ${createdBy}, ${ownerAccountId}) returning id`;
  const [m] = await sql()<
    { id: string }[]
  >`insert into course_modules (tenant_id, course_id, title, position) values (${tenantId}, ${c!.id}, 'One', 1) returning id`;
  const ids: string[] = [];
  for (const [i, body] of lessons.entries()) {
    const [lo] = await sql()<{ id: string }[]>`
      insert into learning_objects (tenant_id, module_id, type, title, position, content) values (${tenantId}, ${m!.id}, 'reading', ${`Lesson ${i + 1}`}, ${i + 1}, ${sql().json({ body })}) returning id`;
    ids.push(lo!.id);
  }
  return { id: c!.id, lessons: ids };
}

describe("courses as audio versions (ADR 0438)", () => {
  it("turns a lesson's Markdown into text to speak", () => {
    expect(
      speakable(
        "# Title\n\nSee ![a picture](x.png) and [the docs](https://x.test).\n\n```js\ncode()\n```\n| a | b |\n- **bold** item",
      ),
    ).toBe("Title\nSee and the docs.\nbold item");
  });

  it("makes a person's read-aloud with the platform's voice, shares it, and gives the points back when it can't", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const account = (
      await sql()<{ accountId: string }[]>`select account_id from users where id = ${learner.user.id}`
    )[0]!.accountId;
    const mine = await course(
      owner.user.tenantId,
      learner.user.id,
      ["Kubernetes runs containers. Pods hold them.", "Services give pods an address."],
      account,
    );
    // Bought with points: the grant waits, its spend names it.
    const [lot] = await sql()<
      { id: string }[]
    >`insert into course_point_lots (account_id, source, points_total, points_left, expires_at) values (${account}, 'goodwill', 10, 7, now() + interval '30 days') returning id`;
    const [order] = await sql()<
      { id: string }[]
    >`insert into course_feature_orders (account_id, course_id, pay, points, status, paid_at) values (${account}, ${mine.id}, 'points', 3, 'paid', now()) returning id`;
    const [grant] = await sql()<{ id: string }[]>`
      insert into course_feature_grants (account_id, course_id, feature_order_id, feature, size, points, status) values (${account}, ${mine.id}, ${order!.id}, 'read_aloud', 'medium', 3, 'ordered') returning id`;
    await sql()`insert into course_point_spends (account_id, lot_id, points, order_id, grant_id) values (${account}, ${lot!.id}, 3, ${order!.id}, ${grant!.id})`;

    // No platform voice yet: it can't be made, and the points come back.
    await makeDueAudio(deps());
    expect(
      (await sql()<{ status: string }[]>`select status from course_feature_grants where id = ${grant!.id}`)[0]!.status,
    ).toBe("failed");
    expect(await balanceOf(sql(), account)).toBe(10);

    // The platform's voice for lesson audio; bought again, now it is made.
    await inScope(sql(), null, async (tx) => {
      const id = await insertConnection(
        tx,
        null,
        new AiKeys({ kms: ctx.services.kms }),
        { name: "speech", vendor: "compatible", apiKey: null, keyHint: null, endpoint: url() },
        null,
      );
      await setModel(tx, null, id, { role: "speech" as AiModelRole, model: "tts-1", voice: "anna" });
      await saveRoutes(tx, null, { "speech.narration": [id] } as Partial<Record<AiPurpose, string[]>>, true);
      await saveScopeSettings(tx, null, { enabled: true }, null);
    });
    ctx.services.aiRouter.forget(null);
    await sql()`update course_feature_grants set status = 'ordered' where id = ${grant!.id}`;
    spoken.length = 0;
    await makeDueAudio(deps());
    expect(
      (await sql()<{ status: string }[]>`select status from course_feature_grants where id = ${grant!.id}`)[0]!.status,
    ).toBe("ready");
    // The notice, then each lesson with its title, as it stands.
    expect(spoken.map((s) => s.text)).toEqual([
      "This audio version is spoken by AI voices. Its content comes from your course.",
      "Lesson 1\n\nKubernetes runs containers. Pods hold them.",
      "Lesson 2\n\nServices give pods an address.",
    ]);

    const view = (await call(learner, "GET", `/v1/me/courses/${mine.id}/audio`)).json() as CourseAudioView;
    expect(view.downloadable).toBe(true);
    expect(view.versions.map((v) => v.style)).toEqual(["read"]);
    const episodes = view.versions[0]!.episodes;
    expect(episodes.map((e) => [e.position, e.lessonId, e.title])).toEqual([
      [0, null, "AI voices"],
      [1, mine.lessons[0], "Lesson 1"],
      [2, mine.lessons[1], "Lesson 2"],
    ]);
    expect(episodes[1]!.transcript).toEqual([{ speaker: "a", text: "Kubernetes runs containers. Pods hold them." }]);

    // Streamed with ranges, as a player resumes it.
    const part = await call(learner, "GET", `/v1/me/courses/${mine.id}/audio/read/1`, undefined, {
      range: "bytes=0-9",
    });
    expect(part.statusCode).toBe(206);
    expect(part.headers["content-range"]).toMatch(/^bytes 0-9\/\d+$/);
    expect(part.rawPayload.length).toBe(10);
    const whole = await call(learner, "GET", `/v1/me/courses/${mine.id}/audio/read/1`);
    expect(whole.statusCode).toBe(200);
    expect(whole.headers["accept-ranges"]).toBe("bytes");

    // Heard to its end: the lesson is done, and the position stays for resuming.
    expect(
      (
        await call(learner, "PUT", `/v1/me/courses/${mine.id}/audio/progress`, {
          lessonId: mine.lessons[0],
          positionMs: 61_000,
          heard: true,
        })
      ).statusCode,
    ).toBe(200);
    const [p] = await sql()<{ status: string; positionMs: number; heard: boolean }[]>`
      select status, position_ms, heard_at is not null as heard from lo_progress where user_id = ${learner.user.id} and learning_object_id = ${mine.lessons[0]!}`;
    expect(p).toEqual({ status: "completed", positionMs: 61_000, heard: true });
    expect(
      ((await call(learner, "GET", `/v1/me/courses/${mine.id}/audio`)).json() as CourseAudioView).versions[0]!
        .episodes[1],
    ).toMatchObject({ heard: true, positionMs: 61_000 });

    // The person's own course: the whole version to keep, with its transcript.
    const zip = await call(learner, "GET", `/v1/me/courses/${mine.id}/audio/read/download`);
    expect(zip.statusCode).toBe(200);
    const files = unzipStored(zip.rawPayload);
    expect([...files.keys()]).toEqual(["000 AI voices.mp3", "001 Lesson 1.mp3", "002 Lesson 2.mp3", "transcript.txt"]);
    expect(files.get("transcript.txt")!.toString("utf8")).toContain("Services give pods an address.");

    // A second course with the same lesson text: its episode is shared, nothing is read again.
    const again = await course(
      owner.user.tenantId,
      learner.user.id,
      ["Kubernetes runs containers. Pods hold them."],
      account,
    );
    const second = randomUUID();
    await sql()`insert into course_feature_orders (id, account_id, course_id, pay, points, status, paid_at) values (${second}, ${account}, ${again.id}, 'points', 0, 'paid', now())`;
    await sql()`insert into course_feature_grants (account_id, course_id, feature_order_id, feature, size, points, status) values (${account}, ${again.id}, ${second}, 'read_aloud', 'medium', 0, 'ordered')`;
    spoken.length = 0;
    await makeDueAudio(deps());
    expect(spoken).toEqual([]);

    // Nobody else hears it.
    const other = await addUser(ctx.app, owner, "student");
    expect((await call(other, "GET", `/v1/me/courses/${mine.id}/audio`)).statusCode).toBe(404);
  });

  it("makes an organisation's version with its own AI: a checked script, a conversation of two voices, the lesson read where the check fails", async () => {
    const owner = await signup(ctx.app);
    const made = await call(owner, "POST", "/v1/admin/ai/connections", {
      vendor: "compatible",
      endpoint: url(),
      models: { speech: "tts-1" },
      voice: "anna",
    });
    expect(made.statusCode, made.body).toBe(201);
    const c = await course(owner.user.tenantId, owner.user.id, [
      "Pods hold containers. They share a network.",
      "UNFAITHFUL lessons get read as they stand.",
    ]);
    const member = await addUser(ctx.app, owner, "student");
    const outsider = await addUser(ctx.app, owner, "student");
    await sql()`insert into course_enrollments (tenant_id, course_id, user_id, source) values (${owner.user.tenantId}, ${c.id}, ${member.user.id}, 'assigned')`;

    // Learners can't switch it on; trainers and administrators can.
    expect((await call(member, "POST", `/v1/admin/courses/${c.id}/audio`, { style: "dialog" })).statusCode).toBe(403);
    expect((await call(owner, "POST", `/v1/admin/courses/${c.id}/audio`, { style: "dialog" })).statusCode).toBe(202);
    expect((await call(owner, "POST", `/v1/admin/courses/${c.id}/audio`, { style: "narrated" })).statusCode).toBe(202);
    spoken.length = 0;
    await makeDueAudio(deps());
    expect((await call(owner, "GET", `/v1/admin/courses/${c.id}/audio`)).json().requests).toEqual([
      { style: "dialog", status: "ready", error: null },
      { style: "narrated", status: "ready", error: null },
    ]);

    const view = (await call(member, "GET", `/v1/me/courses/${c.id}/audio`)).json() as CourseAudioView;
    // An organisation's course downloads only as it allows (off by default).
    expect(view.downloadable).toBe(false);
    const dialog = view.versions.find((v) => v.style === "dialog")!.episodes;
    // Two voices take turns; the review question comes with the script.
    expect(dialog[1]!.transcript).toEqual([
      { speaker: "a", text: "What is this lesson about?" },
      { speaker: "b", text: "Pods hold containers. They share a network." },
    ]);
    expect(dialog[1]!.questions).toEqual([{ question: "Is this lesson about Lesson 1?", answer: true }]);
    expect(
      new Set(
        spoken
          .filter((s) => s.text === "What is this lesson about?" || s.text.startsWith("Pods hold"))
          .map((s) => s.voice),
      ),
    ).toEqual(new Set(["anna", "ben"]));
    // A script that fails its check twice: the lesson as it stands.
    expect(dialog[2]).toMatchObject({
      readInstead: true,
      transcript: [{ speaker: "a", text: "UNFAITHFUL lessons get read as they stand." }],
    });
    const narrated = view.versions.find((v) => v.style === "narrated")!.episodes;
    expect(narrated[1]!.transcript).toEqual([
      { speaker: "a", text: "In this lesson: Pods hold containers. They share a network." },
    ]);

    expect((await call(member, "GET", `/v1/me/courses/${c.id}/audio/dialog/download`)).json().error).toBe(
      "downloads_off",
    );
    // Not enrolled: not this course's.
    expect((await call(outsider, "GET", `/v1/me/courses/${c.id}/audio`)).statusCode).toBe(404);
    // The episodes stay the organisation's.
    expect(
      (
        await sql()<
          { n: number }[]
        >`select count(*)::int as n from audio_episodes where tenant_id = ${owner.user.tenantId}`
      )[0]!.n,
    ).toBeGreaterThan(0);
  });
});
