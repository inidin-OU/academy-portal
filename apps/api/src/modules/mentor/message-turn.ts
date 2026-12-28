/**
 * One turn of the companion (POST /v1/mentor/conversations/:id/messages): the person's message in,
 * the answer streamed out as server-sent events. Only completed turns are stored, so stored history
 * is always a valid, append-only conversation to replay. In steps: admit the turn, read the vault and
 * the material, set up the provider and the prompt, stream the answer, store it, take a note.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { z } from "zod";
import { SendMentorMessageRequest, type MentorStreamEvent } from "@academy/contracts";
import { redact } from "../../ai/gateway.js";
import { toSource } from "../../ai/knowledge.js";
import { assistantBlock } from "../../ai/mood.js";
import { learnerBlock } from "../../ai/prompts.js";
import { searchResultBlocks } from "../../ai/provider.js";
import { spokenNoticeBlock } from "../../ai/spoken-notice.js";
import { admitLmsGuest } from "../../auth/lms-guests.js";
import type { Claims } from "../../auth/plugin.js";
import { admitPlatformAi, premiumActive } from "../../auth/premium.js";
import { careerBlock, careerOf } from "../../companion/career.js";
import { languageHelp, languageHelpBlock } from "../../companion/language-help.js";
import { memoryBlock } from "../../companion/memory.js";
import { offerFor } from "../../companion/orders.js";
import { wishOf } from "../../companion/plan.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { liveKnowledgeSources } from "../../knowledge/live-names.js";
import { mascotPersona } from "../../mascot/mascot.js";
import { operatorSettings } from "../../operator/operator.js";
import { minorBlock } from "../../policy/content-check.js";
import { policyFor } from "../../policy/learner.js";
import { searchOwnDocuments } from "../../pro/core.js";
import { languageName } from "../language/names.js";
import { sessionPartner } from "../language/trainer.js";
import { learnerAi } from "./access.js";
import { answerProvider } from "./answer-provider.js";
import { learnerProfile, ownConversation, requireConversationContext, type MentorContext } from "./context.js";
import { courseTurn } from "./course-turn.js";
import { contextBlock, deepDivesNote, lessonMoment } from "./deep-dives.js";
import * as drafts from "./draft-sender.js";
import { replayHistory } from "./history-access.js";
import { knowledgeTurn, ownMeta, ownSource } from "./knowledge-sources.js";
import { IdParams, MAX_MESSAGES, sourceMeta, type Material, type MessageRow } from "./messages.js";
import { coverageBlock, languageBlock, partnerBlock, VOICE_TURN } from "./prompts.js";
import { streamAnswer } from "./turn-stream.js";
import { debugIgnored } from "../../logging/ignored.js";

export type SendBody = z.output<typeof SendMentorMessageRequest>;

/** One turn: the context, the request, the person, the conversation and the message. */
export interface Turn {
  c: MentorContext;
  req: FastifyRequest;
  user: Claims;
  tenantId: string;
  id: string;
  body: SendBody;
}

/** The message as sent, with a practice session's partner (ADR 0219); a guest from a foreign LMS asks in text only (ADR 0429). */
async function admitTurn(c: MentorContext, user: Claims, id: string, sent: SendBody): Promise<SendBody> {
  // A practice session of the language trainer (ADR 0219) sets the partner itself.
  // A guest from a foreign LMS (ADR 0429): the course's tutor in text, no partner, no voice, within the launch's limit.
  if (user.lms && (sent.sessionId || sent.partner || sent.voice))
    throw new HttpError(403, "lms_guest", "a sign-in from a learning platform asks the course's tutor in text only");
  await admitLmsGuest(c.sql, c.redis, user, "ai");
  const session = sent.sessionId
    ? await c.asPerson(user, (tx) => sessionPartner(tx, c.personKeys, user, sent.sessionId!, id))
    : null;
  return session ? { ...sent, partner: session } : sent;
}

/**
 * The companion's own rows for the turn, from the person's vault: the conversation, its history,
 * the profile, the memory and the wish (planning).
 */
function loadVault(t: Turn) {
  const { c, user, tenantId, id } = t;
  const person = { tenantId, userId: user.sub };
  return c.asPerson(user, async (tx) => {
    const conversation = await ownConversation(tx, user, id);
    const stored = await tx<MessageRow[]>`select * from mentor_messages where conversation_id = ${id} order by seq`;
    const history = await Promise.all(stored.map((m) => c.openMessage(tx, user, m)));
    if (history.length >= MAX_MESSAGES)
      throw new HttpError(409, "conversation_full", "this conversation is long; start a new one");
    // A guest from a foreign LMS: nothing about the person, no memory (ADR 0429, point 6).
    if (user.lms) {
      if (conversation.scope !== "courses" || conversation.courseId !== user.lms.course) throw notFound("conversation");
      return { conversation, history, learner: "", memory: "", wish: null };
    }
    const learner = learnerBlock(await learnerProfile(tx, user.sub));
    if (conversation.scope === "plan") {
      // Planning (ADR 0142): no course passages; the wish so far, the memory, the profile, and in an
      // organisation the person's role, target role and required trainings (ADR 0146).
      const career = careerBlock(await careerOf(tx, c.personKeys, person));
      const memory = [await memoryBlock(tx, c.personKeys, person, id), career].filter(Boolean).join("\n");
      const wish = await wishOf(tx, c.personKeys, person, id);
      return { conversation, history, learner, memory, wish };
    }
    // Questions about the organisation's documents (also from Teams and Slack) neither use nor feed the memory (ADR 0139).
    const memory = conversation.scope === "knowledge" ? "" : await memoryBlock(tx, c.personKeys, person, id);
    return { conversation, history, learner, memory, wish: null };
  });
}

type Vault = Awaited<ReturnType<typeof loadVault>>;

/** The course passages or the knowledge for the turn, read where the session is (`at`, ADR 0352). */
function loadMaterial(t: Turn, at: Claims, vault: Vault, question: string): Promise<Material> | Material {
  const { c, user, body } = t;
  if (vault.conversation.scope === "plan") return { mode: "explain", viewing: "", sources: [], metas: [] };
  return c.inMaterial(at, async (tx) => {
    const { mode, viewing, moment, courseId } = await lessonMoment(
      tx,
      at,
      user.lms,
      body.context,
      vault.conversation.courseId,
    );
    // Only what the person may read (ADR 0020), the history checked again (ADR 0509).
    if (vault.conversation.scope === "knowledge")
      return { mode, viewing: "", ...(await knowledgeTurn(tx, c, at, question, vault.history)) };
    // Course passages the same way: the history checked again (ADR 0513).
    const { chunks, withdrawn } = await courseTurn(tx, at, { question, courseId, moment }, vault.history);
    const deepDives = courseId ? await deepDivesNote(tx, courseId, at.sub) : "";
    return { mode, viewing, deepDives, sources: chunks.map(toSource), metas: chunks.map(sourceMeta), withdrawn };
  });
}

/**
 * Load everything and fail fast (as plain JSON errors) before streaming starts. The companion's own
 * rows (conversation, profile, memory, wish, career) come from the person's vault; the course
 * material and the knowledge from where the session is (`at`, ADR 0352).
 */
async function prepareTurn(t: Turn) {
  const at = t.c.materialOf(t.req);
  const vault = await loadVault(t);
  requireConversationContext(vault.conversation.contextTenantId, at.tid);
  const draft = await drafts.draftOf(t.c.sql, t.body, t.user, vault.conversation.scope);
  const question = redact(t.body.text);
  const material = await loadMaterial(t, at, vault, question);
  return { at, draft, prepared: { ...vault, history: [...vault.history], ...material, question } };
}

export type Prepared = Awaited<ReturnType<typeof prepareTurn>>["prepared"];

/** Whose AI answers (ADR 0109), who listens, and the person's rules; budgets and limits count per person and organisation. */
async function turnServices(t: Turn, at: Claims, scope: Prepared["conversation"]["scope"]) {
  const { c, user, tenantId, body } = t;
  // Whose account, whose AI (ADR 0109): the platform's for its own learners, else the organisation's.
  const ai = await learnerAi(c.sql, user);
  // Answers from the knowledge on their own task (ADR 0509), in the protection mode only its own (ADR 0513).
  const turnAt = { scope, tenantId, at, platform: ai.platform };
  const provider = await answerProvider({ sql: c.sql, gateway: c.gateway, router: c.router }, turnAt);
  const speaks = await c.listenerOf(user, t.req.headers["accept-language"]);
  await c.gateway.admit(tenantId, user.sub, body.partner?.placement ? "placement" : "learning");
  // Minors (ADR 0217): their rules with the turn, and each sentence checked before it goes out.
  const policy = await policyFor(c.sql, user);
  // The platform's own learners: a fair daily ceiling of their own (ADR 0095).
  if (ai.platform) await admitPlatformAi(c.sql, c.redis, user.acc!);
  return { ai, provider, speaks, policy };
}

/** The passages that go with the question: the material's, the person's own documents (Pro, ADR 0100), names read live (ADR 0495). */
async function turnSources(t: Turn, prepared: Prepared, flags: { knowledge: boolean; plan: boolean }) {
  const { c, user, tenantId } = t;
  const { question } = prepared;
  // Pro: the person's own documents answer along with the course (ADR 0100).
  const own =
    !flags.knowledge && !flags.plan && user.acc && (await premiumActive(c.sql, user.acc))
      ? await searchOwnDocuments(c.sql, user.acc, question, 3)
      : [];
  // Documents searched only answer with their names, read live from the source (ADR 0495); only
  // the knowledge's passages (knowledge:…) can be of one.
  const from = await liveKnowledgeSources(c.live, { tenantId, userId: user.sub }, prepared.sources);
  const sources = [...from, ...own.map(ownSource)],
    metas = [...prepared.metas, ...own.map(ownMeta)];
  const context =
    flags.knowledge || flags.plan ? "" : contextBlock(prepared.mode, prepared.viewing, prepared.deepDives);
  const turn = [
    ...searchResultBlocks(sources),
    { type: "text" as const, text: context ? `${context}\n\n${question}` : question },
  ];
  return { from, sources, metas, context, turn };
}

/**
 * What the companion says about course coverage (ADR 0212), or the language help for a quick
 * language question; nothing for the knowledge, planning or a partner.
 */
async function coverageOf(t: Turn, prepared: Prepared, flags: { knowledge: boolean; plan: boolean }, own: string) {
  const { c, user, body } = t;
  // Whether the companion already said no course covers it: the latest judged answer wasn't grounded (ADR 0212).
  const uncoveredSaid =
    [...prepared.history].reverse().find((m) => m.role === "assistant" && m.grounded !== null)?.grounded === false;
  // A quick language question ("how do you say … in French?") is answered, never met with "no course covers it".
  const help = flags.knowledge || flags.plan || body.partner ? undefined : languageHelp(body.text, own);
  // A guest is never offered courses to buy (ADR 0429, point 8: the platform does not court them).
  if (flags.knowledge || flags.plan || body.partner || user.lms) return { help, coverage: "" };
  if (help) return { help, coverage: languageHelpBlock(help.language, own, languageName) };
  const offer = uncoveredSaid
    ? ("none" as const)
    : await offerFor(c.sql, c.config, user).then(
        (o) => o.pay,
        () => "none" as const,
      );
  return { help, coverage: coverageBlock(uncoveredSaid, offer, own) };
}

/** Sets up the turn: the provider, the passages, and what is said about the person with the message. */
async function setUpTurn(t: Turn, at: Claims, prepared: Prepared, draft: Awaited<ReturnType<typeof drafts.draftOf>>) {
  const { c, user, tenantId, id, body } = t;
  const scope = prepared.conversation.scope;
  const services = await turnServices(t, at, scope);
  const { ai, speaks, policy } = services;
  const flags = { knowledge: scope === "knowledge", plan: scope === "plan" };
  const material = await turnSources(t, prepared, flags);
  const { sources, context } = material;
  // The profile and the memory go with the current message only and aren't stored, so a changed
  // profile or a deleted note is never sent again with older messages.
  const { help, coverage } = await coverageOf(t, prepared, flags, speaks.language);
  // The mascot's name when the person sees it (ADR 0368); written here, the voice swaps in the spoken one.
  const persona = await mascotPersona(c.sql, user, speaks.language);
  const speaker = { name: persona?.name ?? null, product: (await operatorSettings(c.sql)).productName };
  // Citation indexes count search results across the whole request, history included; passages the
  // person may no longer read are replaced and can't be cited (ADR 0509).
  const replay = replayHistory(prepared.history, prepared.withdrawn);
  // Calculations from the knowledge (ADR 0542): the turn's date and zones, results put in by the server.
  const knowledge = flags.knowledge;
  const history = prepared.history;
  const calc = await drafts.calcFor(c.sql, { user, tenantId, knowledge, sources, replay, history, body, speaks });
  const about = [
    assistantBlock(persona),
    prepared.learner,
    prepared.memory,
    body.partner ? partnerBlock(body.partner, speaks.language) : languageBlock(speaks.language),
    [coverage, prepared.conflicts].join(""),
    policy.minor ? minorBlock(policy.contact) : "",
    body.voice ? VOICE_TURN : "",
    drafts.draftBlock(draft) + calc.block,
    body.voice && (await c.spokenNoticeDue(user.sub, id))
      ? spokenNoticeBlock(speaks.language, languageName(speaks.language), speaker)
      : "",
  ]
    .filter(Boolean)
    .join("\n");
  const sent = about
    ? [
        ...searchResultBlocks(sources),
        { type: "text" as const, text: `${about}\n${context ? `${context}\n\n` : ""}${prepared.question}` },
      ]
    : material.turn;
  const allSources = [...replay.sources, ...material.metas];
  return { ...services, ...material, ...flags, ai, help, persona, replay, calc, about, sent, allSources, draft };
}

export type TurnSetup = Awaited<ReturnType<typeof setUpTurn>>;

/** Answers as server-sent events from here on; the connection's close aborts the answer. */
export function openStream(reply: FastifyReply) {
  reply.hijack();
  const raw = reply.raw;
  raw.writeHead(200, {
    ...(reply.getHeaders() as Record<string, string>),
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "x-accel-buffering": "no",
  });
  const send = (e: MentorStreamEvent) => raw.write(`data: ${JSON.stringify(e)}\n\n`);
  const abort = new AbortController();
  raw.on("close", () => {
    if (!raw.writableFinished) abort.abort();
  });
  return { raw, send, abort };
}

/** Sends a learner message and streams the mentor's reply as server-sent events. */
export function messageTurnRoutes(app: FastifyInstance, c: MentorContext) {
  app.post("/v1/mentor/conversations/:id/messages", c.companion, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const sent = parseBody(SendMentorMessageRequest, req.body);
    const user = req.user;
    const body = await admitTurn(c, user, id, sent);
    const t: Turn = { c, req, user, tenantId: user.tid, id, body };
    // One reply at a time per conversation, taken before history is read: a
    // reply generated from stale history would be stored against the wrong prefix.
    const lockKey = `mentor:lock:${id}`;
    if ((await c.redis.set(lockKey, "1", "EX", 180, "NX")) !== "OK") {
      throw new HttpError(409, "busy", "the mentor is still answering your previous message");
    }
    try {
      const { at, draft, prepared } = await prepareTurn(t);
      const setup = await setUpTurn(t, at, prepared, draft);
      await streamAnswer(t, prepared, setup, openStream(reply));
    } finally {
      await c.redis.del(lockKey).catch(debugIgnored("mentor.lock-release", "the turn's lock runs out by itself"));
    }
  });
}
