// The speech tests' fixtures: OpenAI-compatible speech servers that record what they were asked, providers on
// them for an organisation and for the platform, a captioned live session and the platform's routing. Its own
// module to keep ai-speech.test.ts small; speechFixtures() gives the test file its own servers' state.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect } from "vitest";
import type { AiModelRole, AiPurpose, AiSetupView, AuthResponse } from "@academy/contracts";
import { AiKeys, inScope, insertConnection, saveRoutes, saveScopeSettings, setModel } from "../src/ai/connections.js";
import { bearer, type TestContext } from "./helpers.js";

/** A speech server's address. */
export const url = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
/** A short WAV file's bytes. */
export const wav = () => Buffer.concat([Buffer.from("RIFF....WAVEfmt "), Buffer.alloc(4000, 1)]);

/**
 * The test file's speech fixtures: what the servers were asked, the models failing and voices refused for now,
 * the servers themselves (speechServer(), listened to in the file's beforeAll) and the helpers. `ctx` gives the
 * file's app once its beforeAll made it.
 */
export function speechFixtures(ctx: () => TestContext) {
  /** What each speech server was asked: its name, the path, the model and the voice. */
  const seen: { server: string; path: string; model?: string; voice?: string; text?: string; instructions?: string }[] =
    [];
  /** Models that answer 503 for now (an outage), on every server. */
  const failing = new Set<string>();
  /** Voices the speech servers refuse (404), as Mistral does for a voice it doesn't have. */
  const refusedVoices = new Set<string>();

  /**
   * An OpenAI-compatible server with a language model, speech recognition (six seconds heard per
   * request) and speech output; `mistral` answers speech with base64 JSON and wants `voice_id`, as
   * Mistral's API does.
   */
  function speechServer(name: string, dialect: "openai" | "mistral" = "openai"): Server {
    return createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const path = req.url ?? "";
        const raw = Buffer.concat(chunks);
        const json = (v: unknown, status = 200) => (
          res.writeHead(status, { "content-type": "application/json" }),
          res.end(JSON.stringify(v))
        );
        if (path.endsWith("/models"))
          return json({ data: [{ id: `${name}-chat` }, { id: `${name}-whisper` }, { id: `${name}-tts` }] });
        // Mistral's list of voices: two pages, presets by slug, a saved voice by its id.
        if (path.startsWith("/v2/audio/voices")) {
          if (!path.includes("page_token=p2")) {
            return json({
              data: [
                { id: "uuid-1", slug: "voice_481", name: "Heidi", languages: ["de"] },
                { id: "uuid-2", name: "Eigene Stimme", type: "custom" },
              ],
              next_page_token: "p2",
            });
          }
          // Voxtral 2: one id per speaker and mood.
          return json({
            data: [
              { id: "uuid-3", slug: "voice_592", name: "Marie", languages: ["fr"] },
              { id: "uuid-4", slug: "en_paul_neutral", name: "Paul - Neutral", languages: ["en_us"] },
              { id: "uuid-5", slug: "en_paul_happy", name: "Paul - Happy", languages: ["en_us"] },
              { id: "uuid-6", slug: "en_paul_confident", name: "Paul - Confident", languages: ["en_us"] },
            ],
            next_page_token: null,
          });
        }
        if (path.includes("/audio/voices"))
          return json({
            items: [
              { id: "v-1", slug: "de_heidi", name: "Heidi", languages: ["de"] },
              { id: "v-2", name: "Paul" },
            ],
          });
        if (path.endsWith("/audio/transcriptions")) {
          const form = raw.toString("latin1");
          const model = /name="model"\r\n\r\n([\w.-]+)/.exec(form)?.[1];
          seen.push({ server: name, path, model });
          if (model && failing.has(model)) return json({ error: { message: "overloaded" } }, 503);
          return json({ duration: 6, segments: [{ start: 0, end: 6, text: ` Gesagt bei ${name}.` }] });
        }
        const body = JSON.parse(raw.toString("utf8") || "{}") as {
          model?: string;
          voice?: string;
          voice_id?: string;
          input?: string;
          instructions?: string;
        };
        if (path.endsWith("/audio/speech")) {
          const voice = dialect === "mistral" ? body.voice_id : body.voice;
          seen.push({
            server: name,
            path,
            model: body.model,
            voice,
            text: body.input,
            ...(body.instructions ? { instructions: body.instructions } : {}),
          });
          if (body.model && failing.has(body.model)) return json({ error: { message: "overloaded" } }, 503);
          if (voice && refusedVoices.has(voice)) return json({ detail: "voice not found" }, 404);
          const audio = Buffer.from(`ID3 audio from ${name} in ${voice}`);
          if (dialect === "mistral") return json({ audio_data: audio.toString("base64") });
          res.writeHead(200, { "content-type": "audio/mpeg" });
          return res.end(audio);
        }
        seen.push({ server: name, path, model: body.model });
        json({
          model: body.model,
          choices: [{ message: { content: "pong" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1, completion_tokens: 1 },
        });
      });
    });
  }

  const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, payload?: object) =>
    ctx().app.inject({ method, url: path, headers: bearer(u.token), ...(payload ? { payload } : {}) });
  const setup = async (u: AuthResponse): Promise<AiSetupView> => (await call(u, "GET", "/v1/admin/ai")).json().ai;
  const tenantOf = async (u: AuthResponse) =>
    (await ctx().services.sql<{ tenantId: string }[]>`select tenant_id from users where id = ${u.user.id}`)[0]!
      .tenantId;

  /** A provider on an own server with a model per role; returns its id. */
  async function provider(u: AuthResponse, server: Server, models: Record<string, string>, extra: object = {}) {
    const made = await call(u, "POST", "/v1/admin/ai/connections", {
      vendor: "compatible",
      endpoint: url(server),
      models,
      ...extra,
    });
    expect(made.statusCode, made.body).toBe(201);
    return made.json().id as string;
  }

  /** A live session the trainer hosts with captions on, and a way to say something in it. */
  async function captioned(trainer: AuthResponse) {
    const session = (
      await call(trainer, "POST", "/v1/live-sessions", {
        title: "Untertitel",
        scheduledStart: new Date(Date.now() + 3600_000).toISOString(),
      })
    ).json().session;
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/join`, {});
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/start`, {});
    return {
      on: () => call(trainer, "PUT", `/v1/live-sessions/${session.id}/captions`, { on: true, language: "de" }),
      say: () =>
        ctx().app.inject({
          method: "POST",
          url: `/v1/live-sessions/${session.id}/captions/audio`,
          headers: { ...bearer(trainer.token), "content-type": "audio/wav" },
          payload: wav(),
        }),
    };
  }

  /** A provider of the platform's AI on an own server, stored as the admin console stores it; returns its id. */
  const platformProvider = (server: Server, models: Partial<Record<AiModelRole, string>>, voice?: string) =>
    inScope(ctx().services.sql, null, async (tx) => {
      const id = await insertConnection(
        tx,
        null,
        new AiKeys({ kms: ctx().services.kms }),
        { name: new URL(url(server)).host, vendor: "compatible", apiKey: null, keyHint: null, endpoint: url(server) },
        null,
      );
      for (const [role, model] of Object.entries(models))
        await setModel(tx, null, id, {
          role: role as AiModelRole,
          model: model!,
          voice: role === "speech" ? voice : undefined,
        });
      return id;
    });

  /** The platform AI's tasks and its switch, as the admin console saves them. */
  async function platformRouting(enabled: boolean, routes: Partial<Record<AiPurpose, string[]>>) {
    await inScope(ctx().services.sql, null, async (tx) => {
      await saveRoutes(tx, null, routes, true);
      await saveScopeSettings(tx, null, { enabled }, null);
    });
    ctx().services.aiRouter.forget(null);
  }
  return {
    seen,
    failing,
    refusedVoices,
    speechServer,
    call,
    setup,
    tenantOf,
    provider,
    captioned,
    platformProvider,
    platformRouting,
  };
}
