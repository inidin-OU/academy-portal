import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

/** Our media proxy address (ADR 0336). */
const PROXIED = /\/v1\/media-proxy\/[A-Za-z0-9_-]{43}$/;

/** A tiny JPEG: what every fake provider sends as "the picture". */
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
  Buffer.from("JFIF fake picture"),
  Buffer.from([0xff, 0xd9]),
]);
const seen: { url: string; headers: IncomingMessage["headers"]; body: string }[] = [];
let base = "";
let polls = 0;

/** Pexels, Pixabay, FLUX and OpenAI on one fake server, told apart by path. */
function fakeProviders(): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const url = req.url!;
      seen.push({ url, headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (url.startsWith("/files/")) {
        res.writeHead(200, { "content-type": "image/jpeg" });
        return res.end(JPEG);
      }
      const photo = {
        id: 42,
        width: 4000,
        height: 2667,
        url: "https://www.pexels.com/photo/42/",
        alt: "Students at laptops",
        photographer: "Anna Muster",
        photographer_url: "https://www.pexels.com/@anna",
        src: { original: `${base}/files/pexels-42.jpeg`, large: "", medium: `${base}/files/m.jpeg` },
      };
      if (url.startsWith("/v1/search")) {
        if (req.headers.authorization !== "px-good-key-123") return json(401, { error: "Unauthorized" });
        return json(200, { photos: [photo], next_page: "x" });
      }
      if (url === "/v1/photos/42") return json(200, photo);
      if (url.startsWith("/api/")) {
        const q = new URL(url, base).searchParams;
        if (q.get("key") !== "pb-good-key-123") return json(400, { message: "[ERROR 400] Invalid or missing API key" });
        const hit = {
          id: 7,
          pageURL: "https://pixabay.com/photos/7/",
          tags: "classroom, university",
          webformatURL: `${base}/files/w.jpg`,
          largeImageURL: `${base}/files/pixabay-7.jpg`,
          imageWidth: 5000,
          imageHeight: 3333,
          user: "Ben",
          user_id: 99,
        };
        return json(200, { totalHits: 1, hits: [hit] });
      }
      // FLUX
      if (url.startsWith("/v1/get_result")) {
        if (req.headers["x-key"] !== "bfl-good-key-123") return json(403, { detail: "Not authenticated" });
        if (url.includes("00000000-0000-0000-0000-000000000000")) return json(404, { detail: "Task not found" });
        polls++;
        return json(
          200,
          polls < 2 ? { status: "Pending" } : { status: "Ready", result: { sample: `${base}/files/flux.jpg` } },
        );
      }
      if (url === "/v1/flux-2-pro") return json(200, { id: "task-1", polling_url: `${base}/v1/get_result?id=task-1` });
      // OpenAI
      if (url.startsWith("/v1/models"))
        return req.headers.authorization === "Bearer sk-good-key-123"
          ? json(200, { data: [] })
          : json(401, { error: { message: "Incorrect API key" } });
      if (url === "/v1/images/generations") return json(200, { data: [{ b64_json: JPEG.toString("base64") }] });
      json(404, { error: "not found" });
    });
  });
}

let server: Server;
let ctx: TestContext;
beforeAll(async () => {
  server = fakeProviders();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // The fake library runs here: the media proxy may fetch from it (tests only).
  ctx = await createTestApp({
    images: {
      bflUrl: base,
      openaiUrl: base,
      pexelsUrl: base,
      pixabayUrl: base,
      geminiUrl: base,
      fireflyUrl: base,
      adobeImsUrl: base,
    },
    mediaProxy: { hosts: ["127.0.0.1"], allowHttp: true, allowPrivate: true },
  });
}, 60_000);
afterAll(async () => {
  await ctx.close();
  server.close();
});

const call = (u: AuthResponse, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

describe("course pictures", () => {
  it("connects photo libraries and image generators with checked keys", async () => {
    const owner = await signup(ctx.app);
    for (const [provider, bad, good] of [
      ["pexels", "px-wrong-key-000", "px-good-key-123"],
      ["pixabay", "pb-wrong-key-000", "pb-good-key-123"],
      ["bfl", "bfl-wrong-key-00", "bfl-good-key-123"],
      ["openai", "sk-wrong-key-000", "sk-good-key-123"],
    ] as const) {
      expect((await call(owner, "PUT", `/v1/admin/integrations/${provider}`, { apiKey: bad })).json().error).toBe(
        "integration_key_invalid",
      );
      expect(
        (await call(owner, "PUT", `/v1/admin/integrations/${provider}`, { apiKey: good })).json().integration,
      ).toMatchObject({ provider, connected: true });
    }
    expect((await call(owner, "GET", "/v1/images/sources")).json()).toEqual({
      generators: ["bfl", "openai"],
      stock: ["pexels", "pixabay"],
    });
  });

  it("finds free photos and makes the chosen one the cover, with a credit", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    const { course } = await draftCourse(ctx.app, trainer.token);
    expect((await call(trainer, "GET", "/v1/images/search?provider=pexels&q=Studenten")).json().error).toBe(
      "not_connected",
    );
    await call(owner, "PUT", "/v1/admin/integrations/pexels", { apiKey: "px-good-key-123" });
    await call(owner, "PUT", "/v1/admin/integrations/pixabay", { apiKey: "pb-good-key-123" });
    expect((await call(learner, "GET", "/v1/images/search?provider=pexels&q=Studenten")).statusCode).toBe(403);

    const found = (await call(trainer, "GET", "/v1/images/search?provider=pexels&q=Studenten&locale=de")).json();
    // The thumbnail through our API, never from the library's host (ADR 0336).
    expect(found).toMatchObject({
      page: 1,
      hasMore: true,
      items: [{ id: "42", provider: "pexels", author: "Anna Muster", thumbUrl: expect.stringMatching(PROXIED) }],
    });
    expect(seen.at(-1)!.url).toContain("locale=de-DE");
    // Only for signed-in people of the organisation (LR4b): the web app fetches it with the token.
    const thumbPath = new URL(found.items[0].thumbUrl).pathname;
    expect((await ctx.app.inject({ method: "GET", url: thumbPath })).statusCode).toBe(401);
    const thumb = await ctx.app.inject({ method: "GET", url: thumbPath, headers: bearer(trainer.token) });
    expect(thumb.statusCode).toBe(200);
    expect(thumb.headers["content-type"]).toBe("image/jpeg");
    expect(thumb.rawPayload.equals(JPEG)).toBe(true);
    // The library got no header of ours but the plain request: no cookie, no key.
    const asked = [...seen].reverse().find((r) => r.url === "/files/m.jpeg")!;
    expect(asked.headers.cookie).toBeUndefined();
    expect(asked.headers.authorization).toBeUndefined();

    const chosen = await call(trainer, "POST", `/v1/courses/${course.id}/cover/stock`, {
      provider: "pexels",
      id: "42",
    });
    expect(chosen.statusCode).toBe(200);
    const c = chosen.json().course;
    expect(c.coverCredit).toEqual({
      source: "pexels",
      author: "Anna Muster",
      authorUrl: "https://www.pexels.com/@anna",
      pageUrl: "https://www.pexels.com/photo/42/",
    });
    expect(seen.some((r) => r.url === "/files/pexels-42.jpeg?auto=compress&cs=tinysrgb&w=1920")).toBe(true);
    const picture = await ctx.app.inject({ method: "GET", url: c.coverUrl, headers: bearer(trainer.token) });
    expect(picture.statusCode).toBe(200);
    expect(picture.rawPayload.equals(JPEG)).toBe(true);

    const fromPixabay = (
      await call(trainer, "POST", `/v1/courses/${course.id}/cover/stock`, { provider: "pixabay", id: "7" })
    ).json().course;
    expect(fromPixabay.coverCredit).toMatchObject({
      source: "pixabay",
      author: "Ben",
      pageUrl: "https://pixabay.com/photos/7/",
    });
    expect((await ctx.app.inject({ method: "GET", url: c.coverUrl, headers: bearer(trainer.token) })).statusCode).toBe(
      404,
    ); // the old cover is gone

    // Only ids, never addresses: the server fetches from the library itself.
    expect(
      (await call(trainer, "POST", `/v1/courses/${course.id}/cover/stock`, { provider: "pexels", id: "http://evil" }))
        .statusCode,
    ).toBe(400);
  });

  it("makes a cover with AI as a draft first, then takes it as the cover marked AI-generated", async () => {
    const owner = await signup(ctx.app);
    const { course } = await draftCourse(ctx.app, owner.token);
    await call(owner, "PUT", "/v1/admin/integrations/bfl", { apiKey: "bfl-good-key-123" });
    await call(owner, "PUT", "/v1/admin/integrations/openai", { apiKey: "sk-good-key-123" });
    expect((await call(owner, "POST", `/v1/courses/${course.id}/cover/draft`, {})).json().error).toBe("no_draft");

    const draft = await call(owner, "POST", `/v1/courses/${course.id}/cover/generate`, {
      provider: "bfl",
      prompt: "Studierende an Laptops in einem hellen Seminarraum",
    });
    expect(draft.statusCode).toBe(200);
    expect(draft.json().generator).toBe("FLUX.2 [pro]");
    const sent = JSON.parse(seen.filter((r) => r.url === "/v1/flux-2-pro").at(-1)!.body);
    expect(sent).toMatchObject({ width: 1536, height: 864, output_format: "jpeg" });
    expect(sent.prompt).toContain("Studierende an Laptops in einem hellen Seminarraum");
    expect(sent.prompt).toContain("No text");
    expect(
      (await ctx.app.inject({ method: "GET", url: draft.json().draftUrl, headers: bearer(owner.token) })).statusCode,
    ).toBe(200);
    // Not the cover yet.
    expect((await call(owner, "GET", `/v1/courses/${course.id}`)).json().course.coverUrl).toBeNull();

    const again = (
      await call(owner, "POST", `/v1/courses/${course.id}/cover/generate`, {
        provider: "openai",
        prompt: "Ein Hörsaal",
      })
    ).json();
    expect(JSON.parse(seen.filter((r) => r.url === "/v1/images/generations").at(-1)!.body)).toMatchObject({
      model: "gpt-image-2",
      size: "1536x864",
    });
    expect(
      (await ctx.app.inject({ method: "GET", url: draft.json().draftUrl, headers: bearer(owner.token) })).statusCode,
    ).toBe(404); // replaced

    const taken = (
      await call(owner, "POST", `/v1/courses/${course.id}/cover/draft`, { generator: again.generator })
    ).json().course;
    expect(taken.coverUrl).toBe(again.draftUrl);
    expect(taken.coverCredit).toEqual({ source: "ai", generator: "OpenAI GPT Image" });
  });
});
