import type { FastifyInstance } from "fastify";
import { admitLmsGuest } from "../../auth/lms-guests.js";
import type { Redis } from "ioredis";
import { ReadAloudRequest, type MyReadAloudView } from "@academy/contracts";
import { admitPlatformAi } from "../../auth/premium.js";
import { markedSpeech, recordAudio } from "../../ai/audio.js";
import type { AiGateway } from "../../ai/gateway.js";
import type { AiRouter } from "../../ai/resolver.js";
import type { Config } from "../../config.js";
import type { Sql } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { providerFailure } from "../../integrations/http.js";
import { listenerOf, voiceChoices } from "./listener.js";

interface Deps {
  sql: Sql;
  redis: Redis;
  gateway: AiGateway;
  router: AiRouter;
  config: Config;
}

/**
 * Reading aloud what the AI writes outside the companion (ADR 0197): the canvas and slide
 * assistants' answers, practice questions and their explanations, the placement questions. One
 * task, `speech.assistant`, in a calm voice: the listener's own voice where they chose one (ADR
 * 0118), on whose AI it is (ADR 0109). The audio is not kept; each reading counts as one AI request.
 */
export async function readAloudRoutes(app: FastifyInstance, { sql, redis, gateway, router, config }: Deps) {
  const signedIn = { preHandler: [app.authenticateAccount] };

  app.get("/v1/me/read-aloud", signedIn, async (req): Promise<MyReadAloudView> => {
    const user = req.user;
    const who = await listenerOf(sql, user, req.headers["accept-language"]);
    const whose = who.platform ? "platform" : "organisation";
    if (!who.allowed) return { available: false, whose, reason: "ai_not_offered" };
    const reads = (await router.speaker(who.platform ? null : user.tid, "speech.assistant")) !== null;
    return { available: reads, whose, reason: reads ? null : "no_voice" };
  });

  /** A text (plain, at most 4000 characters) as speech; MP3 or what the provider sends. */
  app.post("/v1/me/read-aloud", signedIn, async (req, reply) => {
    const { text, language } = parseBody(ReadAloudRequest, req.body);
    const user = req.user;
    const who = await listenerOf(sql, user, req.headers["accept-language"]);
    if (!who.allowed) throw new HttpError(403, "ai_not_enabled", "your organisation hasn't turned on the AI for you");
    await admitLmsGuest(sql, redis, user, "voice", text);
    const started = Date.now();
    // Platform sessions belong to no organisation, so there is no organisation's record to keep it in.
    const speaker = await router.speaker(
      who.platform ? null : user.tid,
      "speech.assistant",
      user.kind === "account"
        ? undefined
        : (served) =>
            recordAudio(sql, {
              tenantId: user.tid,
              userId: user.sub,
              feature: "read_aloud",
              purpose: "speech.assistant",
              platform: who.platform,
              served,
              latencyMs: Date.now() - started,
            }),
    );
    if (!speaker) throw new HttpError(409, "speech_not_connected", "no voice is set up for you");
    if (user.kind === "account") await admitPlatformAi(sql, redis, user.sub);
    else {
      // Help with what the person hands over now: open to minors like learning, and while they
      // restrict processing too, since nothing kept about them is read (ADR 0293).
      await gateway.admit(user.tid, user.sub, "assist");
      if (who.platform && user.acc) await admitPlatformAi(sql, redis, user.acc);
    }
    try {
      // A text in another language (a language course's) is read by a voice of that language, not the listener's own.
      const spoken = await speaker.speak(
        text,
        language ? { language } : { language: who.language, choices: await voiceChoices(sql, user, who.account) },
      );
      // Made by the AI: the file says so itself (ADR 0317).
      return reply
        .header("content-type", spoken.contentType)
        .header("cache-control", "no-store")
        .send(await markedSpeech(config, spoken, "readAloud"));
    } catch (err) {
      throw providerFailure(err);
    }
  });
}
