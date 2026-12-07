/**
 * A companion turn's answer, once set up (message-turn.ts): written, checked, spoken and shown as it
 * comes, then stored sealed for the person, counted, and a note taken. A failure is sent as an event;
 * a person who left gets nothing stored.
 */
import {
  LearningWish,
  type AnswerMood,
  type MentorCitation,
  type MentorStreamEvent,
  type PlanElement,
  type WishStatus,
} from "@academy/contracts";
import { MarkStripper, stripMarks } from "../voice/sentences.js";
import { moodLine, MoodStripper, splitMood } from "../../ai/mood.js";
import { KNOWLEDGE_MENTOR_SYSTEM, MENTOR_SYSTEM } from "../../ai/prompts.js";
import type { TutorResult } from "../../ai/provider.js";
import { findCourses } from "../../companion/courses.js";
import { takeNote } from "../../companion/memory.js";
import { planTurn } from "../../companion/plan.js";
import { CheckedText, checkedNote, sentenceCheck } from "../../policy/content-check.js";
import * as drafts from "./draft-sender.js";
import { uniqueCitations } from "./history-access.js";
import type { openStream, Prepared, Turn, TurnSetup } from "./message-turn.js";
import { replyFailure } from "./reply-failure.js";
import { storeTurn } from "./turn-store.js";
import { voiceFor } from "./voice-turn.js";

type Stream = ReturnType<typeof openStream>;

/** Where the answer's text goes: past the mood line and the calculations, checked for a minor, then shown and spoken. */
async function answerOutput(t: Turn, s: TurnSetup, stream: Stream) {
  const { c, user, tenantId, id, body } = t;
  const { send, abort } = stream;
  const voice = body.voice
    ? await voiceFor(c, {
        user,
        conversationId: id,
        platform: s.ai.platform,
        who: s.speaks,
        practice: body.partner?.language ?? s.help?.language ?? null,
        send,
        signal: abort.signal,
        persona: s.persona,
      })
    : null;
  // The screen gets the text without the language marks; the voice reads by them (ADR 0219).
  const marks = new MarkStripper();
  const show = drafts.deltas(s.draft, send);
  const deliver = (text: string) => {
    const shown = marks.push(text);
    if (shown) show(shown);
    voice?.push(text);
  };
  const guard = s.policy.contentCheck
    ? new CheckedText(
        sentenceCheck(c.gateway, { tenantId, userId: user.sub, platform: s.ai.platform }),
        deliver,
        checkedNote(s.speaks.language, s.policy.contact),
      )
    : null;
  // The answer's mood line (ADR 0368) goes before anything is shown, spoken or checked.
  const moods = new MoodStripper();
  const pass = (text: string) => {
    if (text) void (guard ? guard.push(text) : deliver(text));
  };
  const emit = (text: string) => pass(s.calc.push(moods.push(text)));
  return { voice, marks, show, guard, moods, pass, emit };
}

type Output = Awaited<ReturnType<typeof answerOutput>>;

/** Collects the answer's citations; each new place is sent once. */
function citationsOf(allSources: TurnSetup["allSources"], send: (e: MentorStreamEvent) => void) {
  const citations: MentorCitation[] = [];
  const cite = (index: number, citedText: string) => {
    const meta = allSources[index];
    if (!meta) return;
    const citation = { ...meta, citedText };
    const duplicate = citations.some(
      (c) =>
        c.learningObjectId === meta.learningObjectId &&
        c.startMs === meta.startMs &&
        c.title === meta.title &&
        c.kind === meta.kind &&
        c.documentId === meta.documentId,
    );
    citations.push(citation);
    if (!duplicate) send({ type: "citation", citation });
  };
  return { citations, cite };
}

type Answered = {
  result: TutorResult;
  ui: PlanElement | null;
  wish: LearningWish | null;
  wishStatus: WishStatus;
  fieldMood: AnswerMood | null;
};

/** Planning, once the wish is confirmed: courses it can reach, judged against it (ADR 0144). */
async function confirmedPlan(t: Turn, prepared: Prepared, s: TurnSetup, out: Output) {
  const { c, user, tenantId } = t;
  const wish = prepared.wish?.wish ?? LearningWish.parse({});
  // A free learner's own courses at other organisations count as theirs (ADR 0352).
  const person = {
    tenantId,
    userId: user.sub,
    platformLearner: s.ai.platform,
    ...(s.ai.platform && user.acc ? { accountId: user.acc } : {}),
  };
  const found = await c.asPerson(user, async (tx) => {
    const f = await findCourses({ sql: c.sql, store: c.commons }, tx, s.provider, person, wish);
    const path = new Set(
      (await tx<{ courseId: string }[]>`select course_id from companion_path_steps where user_id = ${user.sub}`).map(
        (r) => r.courseId,
      ),
    );
    return { ...f, matches: f.matches.map((m) => ({ ...m, onPath: path.has(m.courseId) })) };
  });
  const wishStatus: WishStatus = found.matches.length ? "matched" : "no_match";
  const ui: PlanElement | null = found.matches.length
    ? { type: "courses", question: "", courses: found.matches }
    : null;
  const result: TutorResult = {
    content: [{ type: "text", text: found.text }],
    text: found.text,
    citations: [],
    ...found.result,
  };
  out.emit(found.text);
  return { result, ui, wish, wishStatus, fieldMood: null };
}

/** Planning: one structured answer instead of a stream (ADR 0142): a few sentences, what to click, the wish. */
async function planAnswer(prepared: Prepared, s: TurnSetup, out: Output, confirmed: boolean) {
  const out2 = await planTurn(s.provider, {
    history: prepared.history.map((m) => ({ role: m.role, text: m.text, ui: (m.ui as PlanElement | null) ?? null })),
    question: prepared.question,
    confirmed,
    wish: prepared.wish?.wish ?? LearningWish.parse({}),
    about: s.about,
  });
  const result: TutorResult = {
    content: [{ type: "text", text: `${moodLine(out2.mood)}${out2.text}` }],
    text: out2.text,
    citations: [],
    stopReason: out2.result.stopReason,
    model: out2.result.model,
    usage: out2.result.usage,
    servedBy: out2.result.servedBy,
  };
  out.emit(out2.text);
  const wishStatus: WishStatus = prepared.wish?.status ?? "open";
  return { result, ui: out2.ui, wish: out2.wish, wishStatus, fieldMood: out2.mood as AnswerMood | null };
}

/** The answer: courses for a confirmed plan, a planning answer, or the tutor's streamed answer. */
async function answer(
  t: Turn,
  prepared: Prepared,
  s: TurnSetup,
  io: { out: Output; stream: Stream; confirmed: boolean; cite: (index: number, citedText: string) => void },
): Promise<Answered> {
  const { out, stream, confirmed, cite } = io;
  if (s.plan && confirmed) return confirmedPlan(t, prepared, s, out);
  if (s.plan) return planAnswer(prepared, s, out, confirmed);
  const result = await s.provider.streamTutor(
    {
      system: s.knowledge ? KNOWLEDGE_MENTOR_SYSTEM : MENTOR_SYSTEM,
      history: s.replay.history,
      turn: s.sent,
      signal: stream.abort.signal,
    },
    (delta) => out.emit(delta),
    (c) => cite(c.searchResultIndex, c.citedText),
  );
  const answered: Answered = {
    result,
    ui: null,
    wish: null,
    wishStatus: prepared.wish?.status ?? "open",
    fieldMood: null,
  };
  return answered;
}

/** The text as shown and kept: what a minor was shown, without marks and mood, checked (calculations, sender, figures). */
async function finalText(s: TurnSetup, out: Output, answered: Answered) {
  let result = answered.result;
  out.pass(s.calc.end(out.moods.flush()));
  // What a minor was shown is what is kept, with the mood it opened with.
  if (out.guard) {
    const shown = await out.guard.end();
    if (shown !== splitMood(result.text).text)
      result = {
        ...result,
        text: shown,
        content: [{ type: "text", text: `${moodLine(answered.fieldMood ?? out.moods.mood)}${shown}` }],
      };
  }
  const rest = out.marks.flush();
  if (rest) out.show(rest);
  // Shown and stored without the marks; the model's own history keeps them.
  result = { ...result, text: splitMood(stripMarks(result.text)).text };
  const seen = drafts.answerChecked(result, s.calc, s.draft, s.knowledge); // calculations, sender, figures (ADR 0540, 0542)
  return { result: { ...result, text: seen.text, content: seen.content }, seen };
}

/** What to keep from this exchange (ADR 0139); the answer is already shown, so a failure here costs nothing. */
async function noteTurn(
  t: Turn,
  s: TurnSetup,
  stream: Stream,
  done: { messageId: string; question: string; answer: string },
) {
  const { c, user, tenantId, id } = t;
  try {
    const noted = await takeNote(
      { sql: c.sql, keys: c.personKeys, gateway: c.gateway },
      { tenantId, userId: user.sub, platform: s.ai.platform, conversationId: id },
      { question: done.question, answer: done.answer },
    );
    if (noted.length && !stream.raw.destroyed)
      stream.send({ type: "memory", messageId: done.messageId, memories: noted });
  } catch (err) {
    t.req.log.warn({ err }, "companion note-taking failed");
  }
}

/** Streams the answer, stores the turn, records the usage and takes a note. */
export async function streamAnswer(t: Turn, prepared: Prepared, s: TurnSetup, stream: Stream) {
  const { c, user, tenantId } = t;
  const { send, abort, raw } = stream;
  const out = await answerOutput(t, s, stream);
  const { citations, cite } = citationsOf(s.allSources, send);
  const started = Date.now();
  // Planning: the summary can only be confirmed right after it was shown.
  const lastUi = [...prepared.history].reverse().find((m) => m.role === "assistant")?.ui as
    PlanElement | null | undefined;
  const confirmed = s.plan && t.body.answer?.confirm === true && lastUi?.type === "summary";
  try {
    const answered = await answer(t, prepared, s, { out, stream, confirmed, cite });
    const { result, seen } = await finalText(s, out, answered);
    const unique = uniqueCitations(citations);
    const { userMessageId, assistant, wishView } = await storeTurn(t, prepared, s, {
      result,
      seen,
      unique,
      answered,
      confirmed,
    });
    await c.gateway.record({
      tenantId,
      userId: user.sub,
      feature: s.plan ? "companion_plan" : "mentor",
      provider: s.ai.platform ? `platform:${s.provider.name}` : s.provider.name,
      model: result.model,
      usage: result.usage,
      latencyMs: Date.now() - started,
      stopReason: result.stopReason,
      servedBy: result.servedBy,
    });
    send({
      type: "done",
      message: assistant,
      userMessageId,
      ...(wishView ? { wish: wishView } : {}),
      ...(s.help ? { languageHelp: s.help } : {}),
    });
    // The rest of the answer is still being spoken; the note-taking waits for it.
    await out.voice?.end();
    if (!s.knowledge)
      await noteTurn(t, s, stream, { messageId: assistant.id, question: prepared.question, answer: result.text });
  } catch (err) {
    if (abort.signal.aborted) return; // learner left; nothing to store
    send(replyFailure(err, t.req.log));
  } finally {
    raw.end();
  }
}
