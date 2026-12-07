/**
 * Reading aloud: my voice for the companion (ADR 0118), a sample of it, and one of the companion's
 * answers read aloud (ADR 0114).
 */
import type { FastifyInstance } from "fastify";
import {
  mistralReadsNewerVoices,
  ReadAloudRequest,
  SampleMyVoiceRequest,
  SaveMyVoiceRequest,
  type MyVoiceView,
} from "@academy/contracts";
import { markedSpeech, pickVoice, providerVoices, readsIn, recordAudio } from "../../ai/audio.js";
import { admitLmsGuest } from "../../auth/lms-guests.js";
import { admitPlatformAi } from "../../auth/premium.js";
import { withTenant } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { providerFailure } from "../../integrations/http.js";
import { mascotPersona, sayName } from "../../mascot/mascot.js";
import { assertLikenessUsable, withConsent } from "../../policy/likeness.js";
import { learnerAi } from "./access.js";
import type { Claims } from "../../auth/plugin.js";
import type { MentorContext } from "./context.js";

/** What a voice sample says, in the listener's language. */
const VOICE_SAMPLES: Record<string, string> = {
  en: "Hello! This is the voice your learning companion reads its answers with.",
  de: "Hallo! Mit dieser Stimme liest Ihnen Ihr KI-Lernbegleiter seine Antworten vor.",
  fr: "Bonjour ! C'est avec cette voix que votre compagnon d'apprentissage vous lit ses réponses.",
  es: "¡Hola! Con esta voz su compañero de aprendizaje le lee sus respuestas.",
  it: "Buongiorno! Con questa voce il Suo compagno di apprendimento Le legge le sue risposte.",
  et: "Tere! Selle häälega loeb teie õppekaaslane teile oma vastused ette.",
};

type Link = NonNullable<Awaited<ReturnType<MentorContext["router"]["speaker"]>>>["links"][number];

/** The voices offered to me: those in my language, all of them when none speaks it. */
async function offeredVoices(
  c: MentorContext,
  user: Claims,
  who: { platform: boolean; language: string },
  link: Link,
  list: Awaited<ReturnType<typeof providerVoices>>,
) {
  // An organisation's saved Mistral voices need the person's consent (ADR 0315): blocked ones are shown so.
  const all =
    !who.platform && link.vendor === "mistral" && list?.voices.some((v) => v.own)
      ? await withTenant(c.sql, { tenantId: user.tid }, (tx) => withConsent(tx, "mistral", "voice", list.voices))
      : (list?.voices ?? []);
  const mine = all.filter((v) => !v.languages?.length || v.languages.includes(who.language));
  return mine.some((v) => v.languages?.includes(who.language)) ? mine : all;
}

/**
 * My voice for what is read aloud to me (ADR 0118): the speakers of the provider that reads the
 * companion's answers to me, in my language (all of them when none speaks it), my choice, and
 * the voice that reads now; when none reads, why.
 */
function myVoiceRoute(app: FastifyInstance, c: MentorContext) {
  const { listenerOf, voiceChoices } = c;
  app.get("/v1/me/voice", { preHandler: [app.authenticateAccount] }, async (req): Promise<MyVoiceView> => {
    const user = req.user;
    const who = await listenerOf(user, req.headers["accept-language"]);
    const whose = who.platform ? "platform" : "organisation";
    const none = (reason: MyVoiceView["reason"]): MyVoiceView => ({
      available: false,
      whose,
      reason,
      vendor: null,
      language: who.language,
      wanted: who.wanted,
      fallback: who.fallback,
      voices: [],
      listed: false,
      chosen: null,
      current: null,
      moods: false,
      limited: false,
    });
    if (!who.allowed) return none("ai_not_offered");
    // The provider that reads to me: the first that reads my language, as speaking does (ADR 0238).
    const links = (await c.router.speaker(who.platform ? null : user.tid, "speech.companion"))?.links ?? [];
    const reads = await Promise.all(links.map((l) => readsIn(l, who.language)));
    const link = links[reads.indexOf(true)] ?? links[0];
    if (!link) return none("no_voice");
    const list = await providerVoices(link);
    const chosen = (await voiceChoices(user, who.account)).get(link.connectionId) ?? null;
    const voices = await offeredVoices(c, user, who, link, list);
    const current = pickVoice(link.vendor, link.voice, list?.voices ?? null, {
      language: who.language,
      purpose: "speech.companion",
      chosen,
    }).speaker;
    return {
      available: true,
      whose,
      reason: null,
      vendor: link.vendor,
      language: who.language,
      wanted: who.wanted,
      fallback: who.fallback,
      voices,
      listed: list?.listed ?? false,
      chosen,
      current,
      moods: link.vendor === "mistral",
      limited: link.vendor === "mistral" && mistralReadsNewerVoices(link.model) === false,
    };
  });
}

/** Chooses my voice (null: back to the automatic one), for the provider that reads to me now. */
function saveMyVoiceRoute(app: FastifyInstance, c: MentorContext) {
  const { sql, listenerOf } = c;
  app.put("/v1/me/voice", { preHandler: [app.authenticateAccount] }, async (req) => {
    const { voice } = parseBody(SaveMyVoiceRequest, req.body);
    const user = req.user;
    const who = await listenerOf(user, req.headers["accept-language"]);
    const link = who.allowed
      ? (await c.router.speaker(who.platform ? null : user.tid, "speech.companion"))?.links[0]
      : undefined;
    if (!link) throw new HttpError(409, "speech_not_connected", "no voice is set up for the companion");
    if (voice) {
      const list = await providerVoices(link);
      if (list?.listed && list.voices.length && !list.voices.some((v) => v.id === voice))
        throw new HttpError(400, "validation_failed", "voice: not one of the provider's voices");
      // A saved Mistral voice of the organisation: only with the person's given consent (ADR 0315).
      const own =
        link.vendor === "mistral" && !who.platform && (list?.voices.find((v) => v.id === voice)?.own ?? false);
      if (link.vendor === "mistral" && !who.platform) {
        await withTenant(sql, { tenantId: user.tid }, (tx) =>
          assertLikenessUsable(tx, [{ provider: "mistral", kind: "voice", externalId: voice }], () => own),
        );
      }
    }
    if (who.account) {
      await (voice
        ? sql`
            insert into account_voices (account_id, connection_id, voice) values (${who.account}, ${link.connectionId}, ${voice})
            on conflict (account_id, connection_id) do update set voice = excluded.voice, updated_at = now()
          `
        : sql`delete from account_voices where account_id = ${who.account} and connection_id = ${link.connectionId}`);
    } else {
      await withTenant(sql, { tenantId: user.tid }, (tx) =>
        voice
          ? tx`
              insert into user_voices (user_id, tenant_id, connection_id, voice) values (${user.sub}, ${user.tid}, ${link.connectionId}, ${voice})
              on conflict (user_id, connection_id) do update set voice = excluded.voice, updated_at = now()
            `
          : tx`delete from user_voices where user_id = ${user.sub} and connection_id = ${link.connectionId}`,
      );
    }
    return { ok: true };
  });
}

/**
 * A sample of a voice for me (ADR 0118): a short sentence in my language, read like the
 * companion's answers, with the voice given (to hear it before saving it) or else mine. Platform
 * sessions too, on the platform's voice.
 */
function voiceSampleRoute(app: FastifyInstance, c: MentorContext) {
  const { sql, redis, gateway, listenerOf, voiceChoices } = c;
  app.post("/v1/me/voice/sample", { preHandler: [app.authenticateAccount] }, async (req, reply) => {
    const { voice } = parseBody(SampleMyVoiceRequest, req.body ?? {});
    const user = req.user;
    const who = await listenerOf(user, req.headers["accept-language"]);
    if (!who.allowed)
      throw new HttpError(403, "ai_not_enabled", "your organisation hasn't turned on the AI learning companion");
    const started = Date.now();
    const text = VOICE_SAMPLES[who.language] ?? VOICE_SAMPLES.en!;
    // Platform sessions belong to no organisation, so there is no organisation's record to keep it in.
    const speaker = await c.router.speaker(
      who.platform ? null : user.tid,
      "speech.companion",
      user.kind === "account"
        ? undefined
        : (served) =>
            recordAudio(sql, {
              tenantId: user.tid,
              userId: user.sub,
              feature: "speech_sample",
              purpose: "speech.companion",
              platform: who.platform,
              served,
              latencyMs: Date.now() - started,
            }),
    );
    const link = speaker?.links[0];
    if (!speaker || !link) throw new HttpError(409, "speech_not_connected", "no voice is set up for the companion");
    if (voice) {
      const list = await providerVoices(link);
      if (list?.listed && list.voices.length && !list.voices.some((v) => v.id === voice))
        throw new HttpError(400, "validation_failed", "voice: not one of the provider's voices");
    }
    if (user.kind === "account") await admitPlatformAi(sql, redis, user.sub, "learning");
    else {
      await gateway.admit(user.tid, user.sub, "learning");
      if (who.platform && user.acc) await admitPlatformAi(sql, redis, user.acc);
    }
    const choices = voice ? new Map([[link.connectionId, voice]]) : await voiceChoices(user, who.account);
    try {
      const spoken = await speaker.speak(text, { language: who.language, choices });
      return reply
        .header("content-type", spoken.contentType)
        .header("cache-control", "no-store")
        .send(await markedSpeech(c.config, spoken, "readAloud"));
    } catch (err) {
      throw providerFailure(err);
    }
  });
}

/**
 * Reads one of the companion's answers aloud (ADR 0114, 0118), with the voice of the companion's
 * AI (the platform's for its own learners, else the organisation's), in the person's language and
 * their own voice where they chose one, in the companion's mood. The audio is not stored.
 */
function readAloudRoute(app: FastifyInstance, c: MentorContext) {
  const { sql, redis, gateway, listenerOf, voiceChoices } = c;
  app.post("/v1/mentor/speech", c.companion, async (req, reply) => {
    const { text, language } = parseBody(ReadAloudRequest, req.body);
    const user = req.user;
    await admitLmsGuest(sql, redis, user, "voice", text);
    const ai = await learnerAi(sql, user);
    const scope = ai.platform ? null : user.tid;
    const started = Date.now();
    const speaker = await c.router.speaker(scope, "speech.companion", (served) =>
      recordAudio(sql, {
        tenantId: user.tid,
        userId: user.sub,
        feature: "speech_companion",
        purpose: "speech.companion",
        platform: ai.platform,
        served,
        latencyMs: Date.now() - started,
      }),
    );
    if (!speaker) throw new HttpError(409, "speech_not_connected", "no voice is set up for the companion");
    await gateway.admit(user.tid, user.sub, "learning");
    if (ai.platform) await admitPlatformAi(sql, redis, user.acc!);
    const who = await listenerOf(user, req.headers["accept-language"]);
    // A passage in another language (a partner's, ADR 0219) is read by a voice of that language.
    const own = !language || language.slice(0, 2) === who.language.slice(0, 2);
    const listener = own
      ? { language: who.language, choices: await voiceChoices(user, who.account) }
      : { language: language! };
    try {
      // The mascot's name as voices say it (ADR 0368).
      const spoken = await speaker.speak(sayName(text, await mascotPersona(sql, user)), listener);
      // Made by the AI: the file says so itself (ADR 0317).
      return reply
        .header("content-type", spoken.contentType)
        .header("cache-control", "no-store")
        .send(await markedSpeech(c.config, spoken, "readAloud"));
    } catch (err) {
      throw providerFailure(err);
    }
  });
}

/** My voice, saving it, a sample, and reading an answer aloud; in the old route order. */
export function readAloudRoutes(app: FastifyInstance, c: MentorContext) {
  myVoiceRoute(app, c);
  saveMyVoiceRoute(app, c);
  voiceSampleRoute(app, c);
  readAloudRoute(app, c);
}
