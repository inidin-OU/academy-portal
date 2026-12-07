import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { topics, type AuthResponse, type SessionEvent, type Transcript } from "@academy/contracts";
import type { Delivery } from "../src/realtime/hub.js";
import { purgeExpiredLiveTranscripts } from "../src/modules/live/recording-retention.js";
import { addUser, bearer, createTestApp, signup, waitMs, type TestContext } from "./helpers.js";
import { platformSpeech } from "./platform-speech.js";

const KEY = "dl-captions-key-1:fx";
/** What the speech recognition was asked, per request (language field). */
const asked: string[] = [];

/** A Whisper-compatible endpoint: every piece of speech "says" the same sentence. */
function fakeWhisper(): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("latin1");
      asked.push(/name="language"\r\n\r\n(\w+)/.exec(body)?.[1] ?? "");
      res.writeHead(200, { "content-type": "application/json" });
      const silent = body.includes("SILENCE");
      res.end(
        JSON.stringify({
          segments: silent
            ? []
            : [
                { start: 0, end: 1.5, text: " Guten Morgen zusammen." },
                { start: 1.5, end: 2.5, text: " Wir beginnen." },
              ],
        }),
      );
    });
  });
}

/** DeepL: "translates" by prefixing the target language. */
function fakeDeepL(): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (req.headers.authorization !== `DeepL-Auth-Key ${KEY}`) return json(403, { message: "wrong key" });
      if (req.url === "/v2/usage") return json(200, { character_count: 0, character_limit: 500000 });
      if (req.url === "/v2/translate") {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        return json(200, {
          translations: body.text.map((t: string) => ({
            detected_source_language: "DE",
            text: `${body.target_lang}: ${t}`,
          })),
        });
      }
      json(404, { message: "not found" });
    });
  });
}

let whisper: Server;
let deepl: Server;
let ctx: TestContext;
let noSpeech: () => Promise<void>;
const url = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;

beforeAll(async () => {
  whisper = fakeWhisper();
  deepl = fakeDeepL();
  await Promise.all([whisper, deepl].map((s) => new Promise<void>((r) => s.listen(0, "127.0.0.1", r))));
  ctx = await createTestApp({ deeplUrl: url(deepl) });
  // The platform's speech recognition on the stand-in (the console's set-up).
  noSpeech = await platformSpeech(ctx, url(whisper));
}, 60_000);
afterAll(async () => {
  await noSpeech();
  await ctx.close();
  whisper.close();
  deepl.close();
});

const call = (u: AuthResponse, method: "GET" | "POST" | "PUT", path: string, payload?: object) =>
  ctx.app.inject({ method, url: path, headers: bearer(u.token), ...(payload ? { payload } : {}) });
/** A piece of "speech": a WAV header and some bytes (the fake recognition doesn't listen). */
const speech = (marker = "SPEECH") =>
  Buffer.concat([Buffer.from("RIFF....WAVEfmt "), Buffer.alloc(4000, 1), Buffer.from(marker)]);
const say = (u: AuthResponse, sessionId: string, audio = speech()) =>
  ctx.app.inject({
    method: "POST",
    url: `/v1/live-sessions/${sessionId}/captions/audio`,
    headers: { ...bearer(u.token), "content-type": "audio/wav" },
    payload: audio,
  });

async function listen(tenantId: string, sessionId: string) {
  const events: SessionEvent[] = [];
  const topic = topics.session(tenantId, sessionId);
  const listener = (m: Delivery) => m.op === "message" && events.push(m.data as SessionEvent);
  await ctx.services.hub.subscribe(topic, listener);
  return { events, stop: () => ctx.services.hub.unsubscribe(topic, listener) };
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < waitMs(2500) / 50 && !check(); i++) await new Promise((r) => setTimeout(r, 50));
};

describe("live captions", () => {
  it("captions the speakers once the host turns them on, translates them and keeps the transcript", async () => {
    const owner = await signup(ctx.app);
    const host = await addUser(ctx.app, owner, "trainer");
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    expect((await call(owner, "PUT", "/v1/admin/integrations/deepl", { apiKey: KEY })).statusCode).toBe(200);
    const session = (
      await call(host, "POST", "/v1/live-sessions", {
        title: "Hygiene live",
        scheduledStart: new Date(Date.now() + 3600_000).toISOString(),
      })
    ).json().session;
    await call(host, "POST", `/v1/live-sessions/${session.id}/join`);
    await call(host, "POST", `/v1/live-sessions/${session.id}/start`);
    const joined = (await call(ana, "POST", `/v1/live-sessions/${session.id}/join`)).json();
    expect(joined).toMatchObject({
      captionsAvailable: true,
      translationAvailable: true,
      session: { captions: { on: false, language: null } },
    });
    await call(ben, "POST", `/v1/live-sessions/${session.id}/join`);

    // Off: nothing is recognised. Only the lead turns it on.
    expect((await say(host, session.id)).json().error).toBe("captions_off");
    expect(
      (await call(ana, "PUT", `/v1/live-sessions/${session.id}/captions`, { on: true, language: "de" })).statusCode,
    ).toBe(403);
    expect((await call(host, "PUT", `/v1/live-sessions/${session.id}/captions`, { on: true })).json().error).toBe(
      "language_required",
    );
    const { events, stop } = await listen(owner.user.tenantId, session.id);
    expect(
      (await call(host, "PUT", `/v1/live-sessions/${session.id}/captions`, { on: true, language: "de" })).json()
        .captions,
    ).toEqual({ on: true, language: "de", keepDays: 90 });

    // Ana reads in English; Ben as spoken.
    expect(
      (await call(ana, "PUT", `/v1/live-sessions/${session.id}/captions/language`, { language: "EN-GB" })).statusCode,
    ).toBe(200);

    const said = await say(host, session.id);
    expect(said.statusCode).toBe(201);
    expect(said.json().line).toMatchObject({
      speakerId: host.user.id,
      language: "de",
      text: "Guten Morgen zusammen. Wir beginnen.",
    });
    expect(asked.at(-1)).toBe("de");
    await until(() => events.some((e) => e.kind === "caption_translation"));
    stop();
    expect(events.map((e) => e.kind)).toEqual(expect.arrayContaining(["captions", "caption", "caption_translation"]));
    expect(events.find((e) => e.kind === "caption_translation")).toMatchObject({
      language: "EN-GB",
      text: "EN-GB: Guten Morgen zusammen. Wir beginnen.",
    });

    // Silence makes no line; attendees who may not speak are not captioned.
    expect((await say(host, session.id, speech("SILENCE"))).statusCode).toBe(204);
    expect((await say(ana, session.id)).statusCode).toBe(403);

    // The transcript: stored encrypted, readable by everyone in the session, also translated.
    const [stored] = await ctx.services.sql<
      { text: string }[]
    >`select text from live_transcript where session_id = ${session.id}`;
    expect(stored!.text).not.toContain("Morgen");
    const transcript = (await call(ben, "GET", `/v1/live-sessions/${session.id}/transcript`)).json() as Transcript;
    expect(transcript.lines.map((l) => [l.speakerName, l.text])).toEqual([
      [host.user.name, "Guten Morgen zusammen. Wir beginnen."],
    ]);
    const english = (
      await call(ben, "GET", `/v1/live-sessions/${session.id}/transcript?language=EN-GB`)
    ).json() as Transcript;
    expect(english).toMatchObject({
      language: "EN-GB",
      lines: [{ text: "EN-GB: Guten Morgen zusammen. Wir beginnen." }],
    });

    // Someone from another organisation sees nothing.
    const other = await signup(ctx.app);
    expect((await call(other, "GET", `/v1/live-sessions/${session.id}/transcript`)).statusCode).toBe(404);

    // Off again: speech isn't sent on.
    await call(host, "PUT", `/v1/live-sessions/${session.id}/captions`, { on: false });
    expect((await say(host, session.id)).json().error).toBe("captions_off");
  });
  it("keeps the transcript for the period, after the session only for those who took part (ADR 0333)", async () => {
    const owner = await signup(ctx.app);
    const host = await addUser(ctx.app, owner, "trainer");
    const ana = await addUser(ctx.app, owner, "student");
    const cleo = await addUser(ctx.app, owner, "student");
    // The organisation's period for recordings is also the transcript's.
    expect((await call(owner, "PUT", "/v1/admin/live-recordings", { keepDays: 10 })).statusCode).toBe(200);
    const session = (
      await call(host, "POST", "/v1/live-sessions", {
        title: "Ladders live",
        scheduledStart: new Date(Date.now() + 3600_000).toISOString(),
      })
    ).json().session;
    await call(host, "POST", `/v1/live-sessions/${session.id}/join`);
    await call(host, "POST", `/v1/live-sessions/${session.id}/start`);
    await call(ana, "POST", `/v1/live-sessions/${session.id}/join`);
    expect(
      (await call(host, "PUT", `/v1/live-sessions/${session.id}/captions`, { on: true, language: "de" })).json()
        .captions,
    ).toEqual({ on: true, language: "de", keepDays: 10 });
    expect((await say(host, session.id)).statusCode).toBe(201);

    // During the session everyone who may see it reads along; nothing is deleted yet.
    const during = (await call(cleo, "GET", `/v1/live-sessions/${session.id}/transcript`)).json() as Transcript;
    expect(during).toMatchObject({ keepDays: 10, deletesAt: null });
    expect(during.lines).toHaveLength(1);

    // Afterwards: those who took part and the host, until the period has passed.
    await call(host, "POST", `/v1/live-sessions/${session.id}/end`);
    const refused = await call(cleo, "GET", `/v1/live-sessions/${session.id}/transcript`);
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error).toBe("transcript_participants_only");
    const after = (await call(ana, "GET", `/v1/live-sessions/${session.id}/transcript`)).json() as Transcript;
    expect(after.lines).toHaveLength(1);
    const [ended] = await ctx.services.sql<
      { endedAt: Date }[]
    >`select ended_at from live_sessions where id = ${session.id}`;
    expect(new Date(after.deletesAt!).getTime()).toBe(ended!.endedAt.getTime() + 10 * 86_400_000);
    expect((await call(host, "GET", `/v1/live-sessions/${session.id}/transcript`)).statusCode).toBe(200);

    // Within the period the daily sweep leaves it; once it has passed, the lines go and the session stays.
    await purgeExpiredLiveTranscripts(ctx.services.sql);
    expect(await ctx.services.sql`select 1 from live_transcript where session_id = ${session.id}`).toHaveLength(1);
    await ctx.services.sql`update live_sessions set ended_at = now() - interval '11 days' where id = ${session.id}`;
    expect(await purgeExpiredLiveTranscripts(ctx.services.sql)).toBeGreaterThanOrEqual(1);
    expect(await ctx.services.sql`select 1 from live_transcript where session_id = ${session.id}`).toHaveLength(0);
    expect(await ctx.services.sql`select 1 from live_sessions where id = ${session.id}`).toHaveLength(1);
    expect(
      await ctx.services
        .sql`select 1 from audit_log where action = 'live.transcript_expired' and target = ${session.id}`,
    ).toHaveLength(1);
    expect(
      ((await call(ana, "GET", `/v1/live-sessions/${session.id}/transcript`)).json() as Transcript).lines,
    ).toHaveLength(0);
  });
});
