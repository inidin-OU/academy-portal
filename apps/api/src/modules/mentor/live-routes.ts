/**
 * The companion's live conversation (speech-to-speech, ADR 0202 and 0235) and what goes with spoken
 * conversations: their exchanges kept as text, feedback after a conversation in a language, and
 * stopping the voice when the person talks over it.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  aiVendorOffers,
  cefrLevels,
  VoiceAgentRequest,
  VoiceAgentTurnRequest,
  type PartnerFeedback,
  type RealtimeSessionView,
} from "@academy/contracts";
import { RELAY_SAMPLE_RATE } from "@academy/relay-protocol";
import { assistantBlock } from "../../ai/mood.js";
import { learnerBlock, LIVE_MENTOR_SYSTEM } from "../../ai/prompts.js";
import { mintVoiceAgent } from "../../ai/realtime.js";
import { spokenAiNotice, spokenNoticeBlock } from "../../ai/spoken-notice.js";
import type { Claims } from "../../auth/plugin.js";
import { admitPlatformAi } from "../../auth/premium.js";
import { memoryBlock } from "../../companion/memory.js";
import { HttpError, parseBody } from "../../errors.js";
import { providerFailure } from "../../integrations/http.js";
import { mascotPersona } from "../../mascot/mascot.js";
import { operatorSettings } from "../../operator/operator.js";
import { requireLiveApproval } from "../../policy/live-providers.js";
import { policyFor } from "../../policy/learner.js";
import { openRelaySession, relayAvailable, relayUnavailable } from "../../relay/sessions.js";
import { sessionPartner } from "../language/trainer.js";
import { languageName } from "../language/names.js";
import { admitVoice, liveVoiceMinutes } from "../voice/minutes.js";
import { learnerAi } from "./access.js";
import {
  F_CONTENT,
  F_REFS,
  F_TEXT,
  F_TITLE,
  learnerProfile,
  ownConversation,
  requireConversationContext,
  type MentorContext,
} from "./context.js";
import { withdrawnCoursePassages } from "./course-turn.js";
import { replayHistory } from "./history-access.js";
import { practiceOrigin, practiceTranscript } from "./practice-transcript.js";
import { IdParams, MAX_MESSAGES, type MessageRow } from "./messages.js";
import { languageBlock, LIVE_SECONDS, LIVE_TURN, liveHistory, partnerBlock } from "./prompts.js";

const PartnerFeedbackOutput = z.object({
  good: z.array(z.string().max(300)).max(5),
  practise: z
    .array(z.object({ said: z.string().max(400), better: z.string().max(400), why: z.string().max(300) }))
    .max(5),
  words: z.array(z.object({ word: z.string().max(120), meaning: z.string().max(200) })).max(15),
});
const PartnerFeedbackRequest = z.object({
  language: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/),
  level: z.enum(cefrLevels).optional(),
});

type Persona = Awaited<ReturnType<typeof mascotPersona>>;
type Who = Awaited<ReturnType<MentorContext["listenerOf"]>>;

/** Read the person's vault, then check every course citation in the organisation where the session is. */
async function liveConversation(
  c: MentorContext,
  turn: { user: Claims; at: Claims; id: string; body: z.output<typeof VoiceAgentRequest> },
) {
  const { user, at, id, body } = turn;
  const { learner, memory, partner, history } = await c.asPerson(user, async (tx) => {
    const conversation = await ownConversation(tx, user, id);
    if (conversation.scope !== "courses")
      throw new HttpError(409, "agent_courses_only", "speech-to-speech is for the companion's own conversations");
    requireConversationContext(conversation.contextTenantId, at.tid);
    const learner = learnerBlock(await learnerProfile(tx, user.sub));
    const memory = await memoryBlock(tx, c.personKeys, { tenantId: user.tid, userId: user.sub }, id);
    // A practice session's partner comes from the session (ADR 0219), a language course's or placement's as given.
    const partner = body.sessionId
      ? await sessionPartner(tx, c.personKeys, user, body.sessionId, id)
      : (body.partner ?? null);
    const stored = await tx<MessageRow[]>`select * from mentor_messages where conversation_id = ${id} order by seq`;
    const history = await Promise.all(stored.map((m) => c.openMessage(tx, user, m)));
    return { learner, memory, partner, history };
  });
  const withdrawn = await c.inMaterial(at, (tx) => withdrawnCoursePassages(tx, at, history));
  const { withheldAnswers } = replayHistory(history, withdrawn);
  return { learner, memory, partner, transcript: liveHistory(history, withheldAnswers) };
}

/** The live model receives only the conversation text that is still available to the learner. */
function liveInstructions(
  conversation: Awaited<ReturnType<typeof liveConversation>>,
  said: { who: Who; persona: Persona; product: string; notice: string | null },
) {
  const { learner, memory, partner, transcript } = conversation;
  const { who, persona, product, notice } = said;
  return [
    // Spoken directly: no mood line, it would be said aloud (ADR 0368).
    LIVE_MENTOR_SYSTEM,
    assistantBlock(persona && { name: persona.spokenName, about: persona.about }),
    learner,
    memory,
    partner ? partnerBlock(partner, who.language, false) : languageBlock(who.language),
    LIVE_TURN,
    notice
      ? spokenNoticeBlock(who.language, languageName(who.language), {
          name: persona?.spokenName ?? null,
          product,
        })
      : "",
    transcript,
  ]
    .filter(Boolean)
    .join("\n\n");
}

type Links = Awaited<ReturnType<MentorContext["router"]["audioLinks"]>>;

/** Opens the session with the first provider that takes it; the browser talks to our relay, never to the provider (ADR 0334). */
async function openLive(
  c: MentorContext,
  links: Links,
  live: {
    user: Claims;
    platform: boolean;
    instructions: string;
    language: string;
    languages: string[];
    seconds: number;
    minutes: Awaited<ReturnType<typeof liveVoiceMinutes>>;
  },
) {
  let failure: unknown = null;
  for (const link of links) {
    try {
      const secret = await mintVoiceAgent(link, {
        instructions: live.instructions,
        voice: link.voice,
        language: live.language,
        languages: live.languages,
        seconds: live.seconds,
      });
      // The session's secret goes sealed to a relay node; the browser gets the node and a ticket (ADR 0334).
      // Its minutes and cost are booked from the node's own seconds once it ended (ADR 0358).
      const { sessionId, ...relay } = await openRelaySession(c.sql, {
        user: live.user,
        provider: "openai",
        credential: { url: secret.url, secret: secret.value },
        maxSeconds: live.seconds,
        region: c.config.cell.region,
        charge: { kind: "agent", platform: live.platform, model: secret.model, minutes: live.minutes },
      });
      return { relay, secret, sessionId };
    } catch (err) {
      // No relay node, or too many sessions open: no other provider helps.
      if (err instanceof HttpError) throw err;
      failure = err;
      c.log.warn({ err, connectionId: link.connectionId }, "live conversation: provider failed, trying the next");
    }
  }
  throw providerFailure(failure);
}

/**
 * A live conversation (speech-to-speech, ADR 0202 and 0235): a short-lived session with the
 * model of the `voice.agent` task, the conversation mode's first choice wherever one is set up.
 * The model hears and speaks itself, with the companion's instructions, the person's profile and
 * memory, the language partner's (a practice session's, a language course's or a placement's)
 * and the conversation so far; it does not read course material per question, so it is for
 * conversation. Each exchange is kept as text in the conversation. Not for minors (ADR 0217):
 * their protections check every sentence before it is said, which a live voice can't wait for.
 */
function voiceAgentRoute(app: FastifyInstance, c: MentorContext) {
  const { sql, redis, gateway } = c;
  app.post("/v1/mentor/conversations/:id/voice-agent", c.companion, async (req): Promise<RealtimeSessionView> => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(VoiceAgentRequest, req.body ?? {});
    const user = req.user;
    if (!(await policyFor(sql, user)).allows.realtime)
      throw new HttpError(403, "agent_not_for_minors", "live conversations are not open to learners under 18");
    const ai = await learnerAi(sql, user);
    // Whichever provider the set-up gives the task, in its order, as long as it offers speech-to-speech.
    const links = (await c.router.audioLinks(ai.platform ? null : user.tid, "voice.agent")).filter((l) =>
      aiVendorOffers(l.vendor, "voice"),
    );
    if (!links.length) throw new HttpError(409, "agent_not_connected", "no speech-to-speech model is set up for you");
    // Only once whose provider it is approved it for live use (ADR 0311); the browser then talks to our relay, never to OpenAI (ADR 0334).
    await requireLiveApproval(sql, user, ai.platform ? null : user.tid, "openai", "live_conversation");
    if (!(await relayAvailable(sql))) throw relayUnavailable();
    // Today's minutes, with what the person's other relayed sessions still hold (ADR 0358).
    const minutes = await liveVoiceMinutes(sql, redis, user, ai.platform);
    admitVoice(minutes);
    const conversation = await liveConversation(c, { user, at: c.materialOf(req), id, body });
    await gateway.admit(user.tid, user.sub, body.partner?.placement ? "placement" : "learning");
    if (ai.platform) await admitPlatformAi(sql, redis, user.acc!);
    const who = await c.listenerOf(user, req.headers["accept-language"]);
    // The first words of a spoken conversation say that an AI speaks (ADR 0321); a follow-on session of the same conversation goes on without.
    // It introduces itself by the mascot's name when the person sees the mascot (ADR 0368); the voice gets the spoken name.
    const persona = await mascotPersona(sql, user, who.language);
    const product = (await operatorSettings(sql)).productName;
    const notice = (await c.spokenNoticeDue(user.sub, id))
      ? spokenAiNotice(who.language, { name: persona?.name ?? null, product })
      : null;
    const instructions = liveInstructions(conversation, { who, persona, product, notice });
    const { partner } = conversation;
    // At most what is left of today's minutes, at most half an hour; the browser starts a new session after it while minutes are left.
    const seconds =
      minutes.limit === null ? LIVE_SECONDS : Math.min(LIVE_SECONDS, Math.max(30, (minutes.limit - minutes.used) * 60));
    // A conversation in another language is heard in both: the learner may ask for help in their own.
    const languages = partner ? [partner.language, who.language] : [who.language];
    const { relay, secret, sessionId } = await openLive(c, links, {
      user,
      platform: ai.platform,
      instructions,
      language: who.language,
      languages,
      seconds,
      minutes,
    });
    if (partner) {
      const at = c.materialOf(req);
      await redis.set(
        practiceRelayKey(user, at, id, sessionId),
        JSON.stringify(practiceOrigin(partner, at)),
        "EX",
        seconds + 120,
      );
    }
    return {
      ...relay,
      ...(partner ? { practiceRelayId: sessionId } : {}),
      expiresAt: secret.expiresAt,
      sampleRate: RELAY_SAMPLE_RATE.openai,
      model: secret.model,
      language: (partner?.language ?? who.language).slice(0, 2),
      notice,
    };
  });
}

/** A live partner is bound to the exact relay, vault owner, conversation and material organisation. */
const practiceRelayKey = (user: Claims, at: Claims, conversationId: string, sessionId: string) =>
  `mentor:practice-relay:${user.tid}:${user.sub}:${at.tid}:${conversationId}:${sessionId}`;

/** One exchange of a speech-to-speech conversation, kept as text like any other (sealed for the person). */
function voiceAgentTurnRoute(app: FastifyInstance, c: MentorContext) {
  const { personKeys } = c;
  app.post("/v1/mentor/conversations/:id/voice-agent/turns", c.companion, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { said, answered, practiceRelayId } = parseBody(VoiceAgentTurnRequest, req.body);
    const user = req.user;
    await c.asPerson(user, async (tx) => {
      await ownConversation(tx, user, id);
      const practice = practiceRelayId
        ? await c.redis.get(practiceRelayKey(user, c.materialOf(req), id, practiceRelayId))
        : null;
      if (practiceRelayId && !practice)
        throw new HttpError(409, "practice_relay_expired", "this language partner session is no longer available");
      const refs = await personKeys.sealJson(tx, user.sub, F_REFS, {
        practice: practice ? JSON.parse(practice) : null,
      });
      await tx`select id from mentor_conversations where id = ${id} for update`;
      const [{ next }] =
        (await tx`select coalesce(max(seq), 0) + 1 as next from mentor_messages where conversation_id = ${id}`) as unknown as [
          { next: number },
        ];
      if (next > MAX_MESSAGES * 2)
        throw new HttpError(409, "conversation_full", "this conversation is long; start a new one");
      await tx`
        insert into mentor_messages (tenant_id, user_id, conversation_id, seq, role, text, sources, api_content, sealed_refs)
        values (${user.tid}, ${user.sub}, ${id}, ${next}, 'user', ${await personKeys.encrypt(tx, user.sub, F_TEXT, said)}, ${tx.json([])},
                ${tx.json(await personKeys.sealJson(tx, user.sub, F_CONTENT, [{ type: "text", text: said }]))}, ${tx.json(refs)})
      `;
      await tx`
        insert into mentor_messages (tenant_id, user_id, conversation_id, seq, role, text, citations, grounded, api_content)
        values (${user.tid}, ${user.sub}, ${id}, ${next + 1}, 'assistant', ${await personKeys.encrypt(tx, user.sub, F_TEXT, answered)}, ${tx.json([])}, false,
                ${tx.json(await personKeys.sealJson(tx, user.sub, F_CONTENT, [{ type: "text", text: answered }]))})
      `;
      if (next === 1)
        await tx`update mentor_conversations set title = ${await personKeys.encrypt(tx, user.sub, F_TITLE, said.slice(0, 80))} where id = ${id}`;
    });
    return reply.status(204).send();
  });
}

/**
 * After a conversation in a language (ADR 0204): three things that went well, up to three to
 * practise with the better form, and the new words, in the person's own language. Practice
 * feedback for the person alone, never a grade.
 */
function partnerFeedbackRoute(app: FastifyInstance, c: MentorContext) {
  const { sql, redis, gateway } = c;
  app.post("/v1/mentor/conversations/:id/partner-feedback", c.companion, async (req): Promise<PartnerFeedback> => {
    const { id } = IdParams.parse(req.params);
    const { language, level } = parseBody(PartnerFeedbackRequest, req.body);
    const user = req.user;
    const history = await practiceTranscript(c, user, c.materialOf(req), id, { language, placement: false });
    if (!history.some((m) => m.role === "user"))
      throw new HttpError(409, "nothing_said", "nothing was said in this conversation yet");
    const own = (await c.listenerOf(user, req.headers["accept-language"])).language;
    const ai = await learnerAi(sql, user);
    const provider = ai.platform
      ? await gateway.platformProvider("chat.practice")
      : await gateway.providerFor(user.tid, "chat.practice");
    // Feedback on the person's language: the organisation's switch "language feedback" (ADR 0291).
    await gateway.admit(user.tid, user.sub, "feedback");
    if (ai.platform) await admitPlatformAi(sql, redis, user.acc!);
    const started = Date.now();
    try {
      const result = await provider.generateJson({
        feature: "partner_feedback",
        system: [
          `You are a friendly ${languageName(language)} teacher. You read a practice conversation of a learner${level ? ` at CEFR level ${level}` : ""} with an AI partner; the learner's turns may come from speech recognition.`,
          `good: up to three things the learner did well. practise: up to three of the learner's sentences with the better form and why, the most useful first. words: the useful words and phrases of the conversation the learner may not know yet, with their meaning. Write good, why and meaning in ${languageName(own)}; said and better in ${languageName(language)}.`,
          "Judge the language only, never the person's voice, mood or confidence.",
        ].join("\n\n"),
        prompt: history
          .slice(-40)
          .map((m) => `${m.role === "user" ? "Learner" : "Partner"}: ${m.text}`)
          .join("\n"),
        sources: [],
        schema: PartnerFeedbackOutput,
      });
      await gateway.record({
        tenantId: user.tid,
        userId: user.sub,
        feature: "partner_feedback",
        provider: ai.platform ? `platform:${provider.name}` : provider.name,
        model: result.model,
        usage: result.usage,
        latencyMs: Date.now() - started,
        stopReason: result.stopReason,
        servedBy: result.servedBy,
      });
      return result.value;
    } catch (err) {
      throw providerFailure(err);
    }
  });
}

/** The live conversation, its exchanges, the feedback after it, and stopping the voice; in the old route order. */
export function liveConversationRoutes(app: FastifyInstance, c: MentorContext) {
  voiceAgentRoute(app, c);
  voiceAgentTurnRoute(app, c);
  partnerFeedbackRoute(app, c);
  /** The person talked over the answer (conversation mode): the rest is not spoken. */
  app.post("/v1/mentor/conversations/:id/voice/stop", c.companion, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    await c.asPerson(req.user, (tx) => ownConversation(tx, req.user, id));
    await c.redis.set(`mentor:voice-stop:${id}`, "1", "EX", 120);
    return reply.status(204).send();
  });
}
