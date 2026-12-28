// More picture generators (ADR 0661): Gemini's image models, Adobe Firefly and FLUX.2's models, the order they are tried
// in, and OpenAI's moderation for every generator, against fake providers on one local server (no real call).
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

/** A tiny JPEG: what every fake provider sends as "the picture". */
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
  Buffer.from("JFIF fake picture"),
  Buffer.from([0xff, 0xd9]),
]);
const seen: { url: string; method: string; headers: IncomingMessage["headers"]; body: string }[] = [];
let base = "";
/** What the fake moderation answers: flagged or not. */
let flag = false;

type Json = (status: number, data: unknown) => void;

/** Google's Gemini API: a model's description, and a picture unless the description asks for something blocked. */
function gemini(url: string, req: IncomingMessage, body: string, json: Json): boolean {
  if (!url.startsWith("/v1beta/models/")) return false;
  if (req.headers["x-goog-api-key"] !== "AIza-good-key-123")
    return (json(400, { error: { status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] } }), true);
  if (!url.endsWith(":generateContent")) return (json(200, { name: url.slice(8) }), true);
  if (body.includes("blocked")) return (json(200, { promptFeedback: { blockReason: "SAFETY" } }), true);
  const parts = [
    { text: "thinking", thought: true, inlineData: { mimeType: "image/png", data: "AAAA" } },
    { inlineData: { mimeType: "image/jpeg", data: JPEG.toString("base64") } },
  ];
  return (json(200, { candidates: [{ finishReason: "STOP", content: { parts } }] }), true);
}

/** Adobe: the sign-in service, the asynchronous jobs and their status. */
function adobe(url: string, req: IncomingMessage, body: string, json: Json): boolean {
  if (url === "/ims/token/v3") {
    const form = new URLSearchParams(body);
    return form.get("client_secret") === "p8e-good-secret-123"
      ? (json(200, { access_token: "adobe-token", expires_in: 86399 }), true)
      : (json(400, { error: "invalid_client" }), true);
  }
  if (url.startsWith("/v4/images/") || url.startsWith("/v3/images/") || url.startsWith("/v3/status/")) {
    if (req.headers.authorization !== "Bearer adobe-token" || req.headers["x-api-key"] !== "adobe-client-id-1")
      return (json(401, { error_code: "unauthorized" }), true);
    if (url === "/v4/images/generate-async")
      return (json(200, { links: { result: { href: `${base}/v3/status/job-1` } } }), true);
    if (url === "/v3/images/generate-async")
      return (json(202, { jobId: "job-3", statusUrl: "https://evil.example/" }), true);
    return (
      json(200, { status: "succeeded", result: { outputs: [{ image: { url: `${base}/files/ff.jpg` } }] } }),
      true
    );
  }
  return false;
}

/** FLUX (any model), OpenAI's moderation and models, and the files. */
function others(url: string, req: IncomingMessage, json: Json, res: import("node:http").ServerResponse): void {
  if (url.startsWith("/files/")) {
    res.writeHead(200, { "content-type": "image/jpeg" });
    return void res.end(JPEG);
  }
  if (url.startsWith("/v1/get_result")) {
    if (url.includes("00000000-0000-0000-0000-000000000000")) return json(404, { detail: "Task not found" });
    return json(200, { status: "Ready", result: { sample: `${base}/files/flux.jpg` } });
  }
  if (url.startsWith("/v1/flux-2-")) return json(200, { id: "t", polling_url: `${base}/v1/get_result?id=t` });
  if (url.startsWith("/v1/models")) return json(200, { data: [] });
  if (url === "/v1/moderations") return json(200, { results: [{ flagged: flag, categories: { sexual: flag } }] });
  json(404, { error: "not found" });
}

function fakeProviders(): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const url = req.url ?? "";
      const body = Buffer.concat(chunks).toString("utf8");
      seen.push({ url, method: req.method ?? "", headers: req.headers, body });
      const json: Json = (status, data) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (gemini(url, req, body, json) || adobe(url, req, body, json)) return;
      others(url, req, json, res);
    });
  });
}

let server: Server;
let ctx: TestContext;
beforeAll(async () => {
  server = fakeProviders();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const urls = { bflUrl: base, openaiUrl: base, pexelsUrl: base, pixabayUrl: base };
  ctx = await createTestApp({ images: { ...urls, geminiUrl: base, fireflyUrl: base, adobeImsUrl: base } });
}, 60_000);
afterAll(async () => {
  await ctx.close();
  server.close();
});

const call = (u: AuthResponse, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const last = (path: string) => seen.filter((r) => r.url === path).at(-1);

describe("picture generators", () => {
  it("connects Gemini with its model and makes a 16:9 cover with it", async () => {
    const owner = await signup(ctx.app);
    const { course } = await draftCourse(ctx.app, owner.token);
    const put = (body: object) => call(owner, "PUT", "/v1/admin/integrations/gemini_image", body);
    expect((await put({ apiKey: "AIza-wrong-key-00" })).json().error).toBe("integration_key_invalid");
    expect((await put({ apiKey: "AIza-good-key-123", model: "imagen-9" })).statusCode).toBe(400);
    expect((await put({ apiKey: "AIza-good-key-123" })).json().integration).toMatchObject({
      provider: "gemini_image",
      connected: true,
      model: "gemini-3-pro-image",
    });
    // Another model without typing the key again.
    expect((await put({ model: "gemini-nano-banana-3" })).json().integration.model).toBe("gemini-nano-banana-3");

    const made = await call(owner, "POST", `/v1/courses/${course.id}/cover/generate`, {
      provider: "gemini_image",
      prompt: "Studierende an Laptops",
    });
    expect(made.statusCode).toBe(200);
    expect(made.json().generator).toBe("Nano Banana 3");
    const sent = JSON.parse(last("/v1beta/models/gemini-nano-banana-3:generateContent")?.body ?? "{}");
    expect(sent.generationConfig.imageConfig).toEqual({ aspectRatio: "16:9", imageSize: "2K" });
    expect(sent.contents[0].parts[0].text).toContain("Studierende an Laptops");

    const declined = await call(owner, "POST", `/v1/courses/${course.id}/cover/generate`, {
      provider: "gemini_image",
      prompt: "something blocked",
    });
    expect(declined.json().error).toBe("image_declined");
  });

  it("connects Adobe Firefly with client id, secret and own price, and keeps one token", async () => {
    const owner = await signup(ctx.app);
    const { course } = await draftCourse(ctx.app, owner.token);
    const put = (body: object) => call(owner, "PUT", "/v1/admin/integrations/firefly", body);
    expect((await put({ apiKey: "p8e-good-secret-123", pictureEur: 0.1 })).statusCode).toBe(400);
    expect((await put({ apiKey: "p8e-good-secret-123", clientId: "adobe-client-id-1" })).json().message).toContain(
      "pictureEur",
    );
    expect(
      (await put({ apiKey: "p8e-wrong-secret-0", clientId: "adobe-client-id-1", pictureEur: 0.1 })).json().error,
    ).toBe("integration_key_invalid");
    const ok = (await put({ apiKey: "p8e-good-secret-123", clientId: "adobe-client-id-1", pictureEur: 0.12 })).json();
    expect(ok.integration).toMatchObject({ connected: true, model: "image5", pictureEur: 0.12 });
    expect(last("/ims/token/v3")?.body).toContain("scope=openid%2CAdobeID");

    const tokens = seen.filter((r) => r.url === "/ims/token/v3").length;
    const made = await call(owner, "POST", `/v1/courses/${course.id}/cover/generate`, {
      provider: "firefly",
      prompt: "Ein Seminarraum",
    });
    expect(made.statusCode).toBe(200);
    expect(made.json().generator).toBe("Adobe Firefly Image 5");
    expect(JSON.parse(last("/v4/images/generate-async")?.body ?? "{}")).toMatchObject({ aspectRatio: "16:9" });
    expect(last("/v4/images/generate-async")?.headers["x-model-version"]).toBe("image5");
    expect(seen.filter((r) => r.url === "/ims/token/v3").length).toBe(tokens);

    // An older model on v3; a status address on another host is not followed.
    await put({ model: "image4_ultra" });
    await call(owner, "POST", `/v1/courses/${course.id}/cover/generate`, {
      provider: "firefly",
      prompt: "Ein Hörsaal",
    });
    expect(JSON.parse(last("/v3/images/generate-async")?.body ?? "{}")).toMatchObject({
      size: { width: 2688, height: 1536 },
      contentClass: "photo",
    });
    expect(last("/v3/status/job-3")).toBeDefined();
  });

  it("uses the chosen FLUX.2 model and the organisation's order, and moderates every generator's picture", async () => {
    const owner = await signup(ctx.app);
    const { course } = await draftCourse(ctx.app, owner.token);
    await call(owner, "PUT", "/v1/admin/integrations/bfl", { apiKey: "bfl-good-key-123", model: "flux-2-max" });
    await call(owner, "PUT", "/v1/admin/integrations/gemini_image", { apiKey: "AIza-good-key-123" });
    const made = await call(owner, "POST", `/v1/courses/${course.id}/cover/generate`, {
      provider: "bfl",
      prompt: "Ein Labor",
    });
    expect(made.json().generator).toBe("FLUX.2 [max]");
    expect(last("/v1/flux-2-max")).toBeDefined();

    const order = await call(owner, "GET", "/v1/admin/picture-order");
    expect(order.json()).toMatchObject({
      own: null,
      effective: { photo: ["bfl", "gemini_image", "firefly", "openai"] },
    });
    expect((await call(owner, "GET", "/v1/images/sources")).json().generators).toEqual(["bfl", "gemini_image"]);
    const mine = { photo: ["gemini_image", "bfl"], drawing: ["gemini_image"] };
    expect((await call(owner, "PUT", "/v1/admin/picture-order", { order: mine })).json().own).toEqual(mine);
    expect((await call(owner, "GET", "/v1/images/sources")).json().generators).toEqual(["gemini_image", "bfl"]);
    const twice = { photo: ["bfl", "bfl"], drawing: ["bfl"] };
    expect((await call(owner, "PUT", "/v1/admin/picture-order", { order: twice })).statusCode).toBe(400);

    // With OpenAI connected, its moderation checks a Gemini picture too.
    await call(owner, "PUT", "/v1/admin/integrations/openai", { apiKey: "sk-good-key-123" });
    flag = true;
    const flagged = await call(owner, "POST", `/v1/courses/${course.id}/cover/generate`, {
      provider: "gemini_image",
      prompt: "Ein Büro",
    });
    flag = false;
    expect(flagged.statusCode).toBeGreaterThanOrEqual(400);
    expect(last("/v1/moderations")?.body).toContain("Ein Büro");
  });
});
