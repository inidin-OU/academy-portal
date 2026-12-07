import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** Requests to the organisation's own Whisper server: path, key and model. */
const seen: { path: string; auth: string | undefined; model: string }[] = [];

/** An organisation's own OpenAI-compatible Whisper server; one with a key wants "Bearer own-key-123". */
function ownWhisper(needsKey: boolean): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("latin1");
      seen.push({
        path: req.url ?? "",
        auth: req.headers.authorization,
        model: /name="model"\r\n\r\n([\w.-]+)/.exec(body)?.[1] ?? "",
      });
      if (needsKey && req.headers.authorization !== "Bearer own-key-123") {
        res.writeHead(401, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: { message: "invalid key" } }));
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ segments: [{ start: 0, end: 1, text: " Hallo aus dem eigenen Server." }] }));
    });
  });
}

let open: Server;
let locked: Server;
let ctx: TestContext;
const url = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;

beforeAll(async () => {
  open = ownWhisper(false);
  locked = ownWhisper(true);
  await Promise.all([open, locked].map((s) => new Promise<void>((r) => s.listen(0, "127.0.0.1", r))));
  // No speech recognition on the platform: only what organisations connect.
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  await ctx.close();
  open.close();
  locked.close();
});

const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "DELETE", path: string, payload?: object) =>
  ctx.app.inject({ method, url: path, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const speech = () => Buffer.concat([Buffer.from("RIFF....WAVEfmt "), Buffer.alloc(4000, 1)]);

describe("speech recognition per organisation", () => {
  it("connects OpenAI or the organisation's own server, checked first, and captions with it", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const session = (
      await call(trainer, "POST", "/v1/live-sessions", {
        title: "Eigene Spracherkennung",
        scheduledStart: new Date(Date.now() + 3600_000).toISOString(),
      })
    ).json().session;
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/join`, {});
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/start`, {});

    // Nothing connected and none on the platform: no captions.
    expect((await call(trainer, "POST", `/v1/live-sessions/${session.id}/join`, {})).json()).toMatchObject({
      captionsAvailable: false,
    });
    expect(
      (await call(trainer, "PUT", `/v1/live-sessions/${session.id}/captions`, { on: true, language: "de" })).json()
        .error,
    ).toBe("captions_unavailable");

    // Only admins connect; OpenAI needs a key; addresses must be http(s) servers only.
    expect((await call(trainer, "PUT", "/v1/admin/integrations/speech", { endpoint: url(open) })).statusCode).toBe(403);
    expect((await call(owner, "PUT", "/v1/admin/integrations/speech", {})).json().error).toBe("validation_failed");
    expect(
      (await call(owner, "PUT", "/v1/admin/integrations/speech", { endpoint: "ftp://whisper.example.com" })).json()
        .error,
    ).toBe("speech_endpoint_insecure");
    expect(
      (await call(owner, "PUT", "/v1/admin/integrations/speech", { endpoint: `${url(open)}?x=1` })).json().error,
    ).toBe("speech_endpoint_invalid");

    // A server that wants a key is checked with it before anything is saved.
    expect(
      (
        await call(owner, "PUT", "/v1/admin/integrations/speech", { endpoint: url(locked), apiKey: "wrong-key-000" })
      ).json().error,
    ).toBe("integration_key_invalid");
    const connected = await call(owner, "PUT", "/v1/admin/integrations/speech", {
      endpoint: `${url(locked)}/v1`,
      apiKey: "own-key-123",
      model: "large-v3",
    });
    expect(connected.statusCode).toBe(200);
    expect(connected.json().integration).toMatchObject({
      provider: "speech",
      connected: true,
      endpoint: `${url(locked)}/v1`,
      model: "large-v3",
      keyHint: expect.any(String),
    });
    expect(seen.at(-1)).toMatchObject({
      path: "/v1/audio/transcriptions",
      auth: "Bearer own-key-123",
      model: "large-v3",
    });

    // Captions now use the organisation's server.
    expect((await call(trainer, "POST", `/v1/live-sessions/${session.id}/join`, {})).json()).toMatchObject({
      captionsAvailable: true,
    });
    expect(
      (await call(trainer, "PUT", `/v1/live-sessions/${session.id}/captions`, { on: true, language: "de" })).statusCode,
    ).toBe(200);
    const said = await ctx.app.inject({
      method: "POST",
      url: `/v1/live-sessions/${session.id}/captions/audio`,
      headers: { ...bearer(trainer.token), "content-type": "audio/wav" },
      payload: speech(),
    });
    expect(said.statusCode).toBe(201);
    expect(said.json().line.text).toBe("Hallo aus dem eigenen Server.");

    // A server without a key; the key stays out of every answer.
    const keyless = await call(owner, "PUT", "/v1/admin/integrations/speech", { endpoint: url(open) });
    expect(keyless.json().integration).toMatchObject({
      connected: true,
      endpoint: url(open),
      model: "whisper-1",
      keyHint: null,
    });
    expect(JSON.stringify((await call(owner, "GET", "/v1/admin/integrations")).json())).not.toContain("own-key-123");

    // Another organisation has none of it.
    const other = await signup(ctx.app);
    const theirs = (await call(other, "GET", "/v1/admin/integrations"))
      .json()
      .integrations.find((i: { provider: string }) => i.provider === "speech");
    expect(theirs).toMatchObject({ connected: false, endpoint: null });

    expect((await call(owner, "DELETE", "/v1/admin/integrations/speech")).json().integration.connected).toBe(false);
  });
});
