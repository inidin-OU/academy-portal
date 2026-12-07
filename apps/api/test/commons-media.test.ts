import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CanvasDeck } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { pictureQueries } from "../src/commons/media.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** A tiny PNG (its signature is what counts). */
const PNG = Buffer.concat([
  Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex"),
  Buffer.alloc(64),
]);
const spoken: string[] = [];

/**
 * One server for the organisation's voice (OpenAI-compatible speech) and for Wikimedia Commons: a
 * search with a non-commercial picture first (left out) and a CC BY-SA one after it.
 */
function server(): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const path = (req.url ?? "").split("?")[0]!;
      const json = (v: unknown) => (
        res.writeHead(200, { "content-type": "application/json" }),
        res.end(JSON.stringify(v))
      );
      if (path.endsWith("/models")) return json({ data: [{ id: "tts" }] });
      if (path.includes("/audio/voices"))
        return json({ items: [{ id: "v-1", slug: "de_heidi", name: "Heidi", languages: ["de"] }] });
      if (path.endsWith("/audio/speech")) {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as { input?: string };
        spoken.push(body.input ?? "");
        res.writeHead(200, { "content-type": "audio/mpeg" });
        return res.end(Buffer.from(`ID3 ${body.input}`));
      }
      if (path === "/w/api.php") {
        const base = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
        return json({
          query: {
            pages: {
              "2": {
                index: 2,
                title: "File:Home office.png",
                imageinfo: [
                  {
                    thumburl: `${base}/thumb/home.png`,
                    descriptionurl: `${base}/wiki/File:Home_office.png`,
                    mime: "image/png",
                    extmetadata: {
                      LicenseShortName: { value: "CC BY-SA 4.0" },
                      Artist: { value: '<a href="x">Jane Doe</a>' },
                      ImageDescription: { value: "A desk at home with a laptop" },
                    },
                  },
                ],
              },
              "1": {
                index: 1,
                title: "File:Office.jpg",
                imageinfo: [
                  {
                    thumburl: `${base}/thumb/office.jpg`,
                    descriptionurl: `${base}/wiki/File:Office.jpg`,
                    mime: "image/jpeg",
                    extmetadata: { LicenseShortName: { value: "CC BY-NC 2.0" }, Artist: { value: "Someone" } },
                  },
                ],
              },
            },
          },
        });
      }
      if (path === "/thumb/home.png") return (res.writeHead(200, { "content-type": "image/png" }), res.end(PNG));
      res.writeHead(404).end();
    });
  });
}

let site: Server;
let ctx: TestContext;

beforeAll(async () => {
  site = server();
  await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
  const base = loadConfig();
  ctx = await createTestApp({
    ai: { ...base.ai, fallback: null },
    commons: { ...base.commons, workers: 0, wikimediaUrl: `http://127.0.0.1:${(site.address() as AddressInfo).port}` },
  });
}, 60_000);
afterAll(async () => {
  await ctx.close();
  site.close();
});

const call = (u: AuthResponse, method: "GET" | "POST", path: string, payload?: object) =>
  ctx.app.inject({ method, url: path, headers: bearer(u.token), ...(payload ? { payload } : {}) });

/** A course of the organisation with one lesson's slides: a title slide with speaker notes, and one without. */
async function course(owner: AuthResponse): Promise<{ courseId: string; presentationId: string }> {
  const sql = ctx.services.sql;
  const tenantId = owner.user.tenantId;
  const made = await call(owner, "POST", "/v1/courses", { title: "Remote work", summary: "How we work from home." });
  expect(made.statusCode, made.body).toBe(201);
  const courseId = made.json().course.id as string;
  const [module] = await sql<
    { id: string }[]
  >`insert into course_modules (tenant_id, course_id, title, position) values (${tenantId}, ${courseId}, 'Rules', 0) returning id`;
  const frame = { type: "frame", w: 1600, h: 900, rotation: 0, fill: null, shape: "rect" };
  const deck = {
    version: 1,
    background: "#ffffff",
    items: [
      { ...frame, id: "f1", x: 0, y: 0, title: "Remote work", notes: "Welcome to working from home." },
      { ...frame, id: "f2", x: 1700, y: 0, title: "Rules", notes: "" },
    ],
    path: ["f1", "f2"],
  };
  const [p] = await sql<{ id: string }[]>`
    insert into presentations (tenant_id, kind, title, deck, created_by) values (${tenantId}, 'canvas', 'Remote work', ${sql.json(deck)}, ${owner.user.id}) returning id
  `;
  await sql`
    insert into learning_objects (tenant_id, module_id, type, title, position, content)
    values (${tenantId}, ${module!.id}, 'presentation', 'Slides: Remote work', 0, ${sql.json({ presentationId: p!.id })})
  `;
  return { courseId, presentationId: p!.id };
}

const deckOf = async (id: string) =>
  (await ctx.services.sql<{ deck: CanvasDeck }[]>`select deck from presentations where id = ${id}`)[0]!.deck;

describe("media for a course (ADR 0164)", () => {
  it("reads the speaker notes aloud, puts a free picture with its credit on the title slide, and asks for a connected avatar provider", async () => {
    const owner = await signup(ctx.app);
    const voice = await call(owner, "POST", "/v1/admin/ai/connections", {
      vendor: "compatible",
      endpoint: `http://127.0.0.1:${(site.address() as AddressInfo).port}`,
      models: { speech: "tts" },
      voice: "de_heidi",
    });
    expect(voice.statusCode, voice.body).toBe(201);
    const { courseId, presentationId } = await course(owner);

    // Narration: the slide with notes gets its sound; a second call has nothing left to read.
    spoken.length = 0;
    expect((await call(owner, "POST", `/v1/admin/courses/${courseId}/narrate`)).json()).toEqual({
      done: 1,
      remaining: 0,
    });
    expect(spoken).toEqual(["Welcome to working from home."]);
    const narrated = (await deckOf(presentationId)).items.find((i) => i.id === "narration-f1");
    expect(narrated).toMatchObject({
      type: "media",
      kind: "audio",
      parent: "f1",
      autoplay: true,
      file: expect.stringMatching(/\.mp3$/),
    });
    const file = (narrated as { file: string }).file;
    expect(
      await ctx.services.store.size(`presentations/${owner.user.tenantId}/${presentationId}/img/${file}`),
    ).toBeGreaterThan(0);
    expect((await call(owner, "POST", `/v1/admin/courses/${courseId}/narrate`)).json()).toEqual({
      done: 0,
      remaining: 0,
    });
    const [usage] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from ai_usage where tenant_id = ${owner.user.tenantId} and feature = 'course_narration'`;
    expect(usage!.n).toBe(1);

    // A picture: the non-commercial one is left out, the CC BY-SA one is copied in with its credit.
    expect((await call(owner, "POST", `/v1/admin/courses/${courseId}/illustrate`)).json()).toEqual({
      done: 1,
      remaining: 0,
    });
    const items = (await deckOf(presentationId)).items;
    expect(items.find((i) => i.id === "picture-f1")).toMatchObject({
      type: "image",
      parent: "f1",
      alt: "A desk at home with a laptop",
      image: expect.stringMatching(/\.png$/),
    });
    expect(items.find((i) => i.id === "picture-credit-f1")).toMatchObject({
      type: "text",
      text: "Jane Doe, CC BY-SA 4.0, Wikimedia Commons",
    });
    expect((await call(owner, "POST", `/v1/admin/courses/${courseId}/illustrate`)).json()).toEqual({
      done: 0,
      remaining: 0,
    });

    // Avatar videos only with a connected provider.
    expect(
      (
        await call(owner, "POST", `/v1/admin/courses/${courseId}/videos`, { provider: "heygen", avatarId: "a-1" })
      ).json().error,
    ).toBe("not_connected");
  });

  it("search Commons from the lesson's title to the course's subject", () => {
    expect(
      pictureQueries("Zeitdruck und vorgetäuschte Autorität erkennen", "Phishing erkennen im Arbeitsalltag"),
    ).toEqual([
      "Zeitdruck und vorgetäuschte Autorität erkennen",
      "Phishing",
      "erkennen",
      "Arbeitsalltag",
      "vorgetäuschte",
      "Zeitdruck",
    ]);
  });

  it("stay away from another organisation's courses", async () => {
    const owner = await signup(ctx.app);
    const { courseId } = await course(owner);
    const other = await signup(ctx.app);
    expect((await call(other, "POST", `/v1/admin/courses/${courseId}/narrate`)).statusCode).toBe(404);
    expect((await call(other, "POST", `/v1/admin/courses/${courseId}/illustrate`)).statusCode).toBe(404);
  });
});
