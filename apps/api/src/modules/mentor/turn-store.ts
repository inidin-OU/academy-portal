/**
 * Stores a companion turn sealed for the person (ADR 0138): the question and the answer, the wish of a
 * plan, the title of a new conversation, and the organisation's figures without the person.
 */
import type postgres from "postgres";
import type { LearningWish, MentorCitation, PlanElement, WishStatus } from "@academy/contracts";
import type { MessageParam, TutorResult } from "../../ai/provider.js";
import type { Tx } from "../../db/client.js";
import { scheduleSummary } from "../../companion/memory.js";
import { saveWish, wishOf } from "../../companion/plan.js";
import { tenantDaySql } from "../../time/customer.js";
import { ensureLanguageProfile } from "../language/trainer.js";
import { F_CONTENT, F_REFS, F_TEXT, F_TITLE, F_UI } from "./context.js";
import * as drafts from "./draft-sender.js";
import { turnRefs } from "./history-access.js";
import { practiceOrigin } from "./practice-transcript.js";
import type { Prepared, Turn, TurnSetup } from "./message-turn.js";
import { toMessage, type MessageRow } from "./messages.js";

/** What a companion turn came to: the answer, its citations and the wish. */
export interface Outcome {
  result: TutorResult;
  seen: ReturnType<typeof drafts.answerChecked>;
  unique: MentorCitation[];
  answered: { ui: PlanElement | null; wish: LearningWish | null; wishStatus: WishStatus };
  confirmed: boolean;
}

/** The plan's wish, and a confirmed language wish starts the language trainer's profile for it (ADR 0218). */
async function keepWish(tx: Tx, t: Turn, s: TurnSetup, o: Outcome) {
  const { c, user, tenantId, id } = t;
  const { wish, wishStatus } = o.answered;
  const person = { tenantId, userId: user.sub };
  if (wish) await saveWish(tx, c.personKeys, person, { conversationId: id, wish, status: wishStatus });
  if (o.confirmed && wish?.kind === "language" && wish.targetLanguage) {
    await ensureLanguageProfile(tx, c.personKeys, person, {
      language: wish.targetLanguage,
      helpLanguage: wish.helpLanguage ?? s.speaks.language,
      goals: wish.goal ? [wish.goal] : [],
      purpose: wish.purpose,
    });
  }
  return s.plan ? await wishOf(tx, c.personKeys, person, id) : null;
}

/** The person's message, with its passages; from the knowledge, sources and citations stay sealed. */
async function insertQuestion(tx: Tx, t: Turn, prepared: Prepared, s: TurnSetup, next: number) {
  const { c, user, tenantId, id, body } = t;
  // From the knowledge, sources and citations quote sealed passages: kept sealed too.
  // With the passages that went to the provider, this turn's and the history's (ADR 0509).
  const refs = turnRefs(s.metas, prepared.sources, s.from, s.replay);
  const privateRefs = s.knowledge
    ? refs
    : body.partner
      ? { practice: practiceOrigin(body.partner, c.materialOf(t.req), body.context?.learningObjectId) }
      : s.help
        ? { practice: null }
        : null;
  const sealedSources = privateRefs ? await c.personKeys.sealJson(tx, user.sub, F_REFS, privateRefs) : null;
  const [u] = await tx<{ id: string }[]>`
    insert into mentor_messages (tenant_id, user_id, conversation_id, seq, role, text, sources, api_content, sealed_refs)
    values (${tenantId}, ${user.sub}, ${id}, ${next}, 'user', ${await c.personKeys.encrypt(tx, user.sub, F_TEXT, body.text)},
            ${tx.json((s.knowledge ? [] : s.metas) as unknown as postgres.JSONValue)},
            ${tx.json(await c.personKeys.sealJson(tx, user.sub, F_CONTENT, s.turn))}, ${sealedSources ? tx.json(sealedSources) : null})
    returning id
  `;
  return u!.id;
}

/** The answer; planning answers and a language partner's stand on no course material: answers, not grounded or not. */
async function insertAnswer(tx: Tx, t: Turn, s: TurnSetup, o: Outcome, next: number) {
  const { c, user, tenantId, id, body } = t;
  const grounded = o.unique.length > 0;
  const sealedCitations = s.knowledge
    ? await c.personKeys.sealJson(tx, user.sub, F_REFS, { citations: o.unique })
    : null;
  const kept = drafts.uiToKeep(o.answered.ui, o.seen.record);
  const sealedUi = kept ? tx.json(await c.personKeys.sealJson(tx, user.sub, F_UI, kept)) : null;
  const [a] = await tx<MessageRow[]>`
    insert into mentor_messages (tenant_id, user_id, conversation_id, seq, role, text, citations, grounded, api_content, sealed_refs, ui)
    values (${tenantId}, ${user.sub}, ${id}, ${next + 1}, 'assistant', ${await c.personKeys.encrypt(tx, user.sub, F_TEXT, o.result.text)},
            ${tx.json((s.knowledge ? [] : o.unique) as unknown as postgres.JSONValue)}, ${s.plan || body.partner || s.help ? null : grounded},
            ${tx.json(await c.personKeys.sealJson(tx, user.sub, F_CONTENT, o.result.content))}, ${sealedCitations ? tx.json(sealedCitations) : null}, ${sealedUi})
    returning *
  `;
  return { row: a!, kept };
}

/** Stores the turn and returns the question's id, the answer as shown and the plan's wish. */
export function storeTurn(t: Turn, prepared: Prepared, s: TurnSetup, o: Outcome) {
  const { c, user, tenantId, id, body } = t;
  return c.asPerson(user, async (tx) => {
    await tx`select id from mentor_conversations where id = ${id} for update`;
    const [{ next }] =
      (await tx`select coalesce(max(seq), 0) + 1 as next from mentor_messages where conversation_id = ${id}`) as unknown as [
        { next: number },
      ];
    const userMessageId = await insertQuestion(tx, t, prepared, s, next);
    const { row, kept } = await insertAnswer(tx, t, s, o, next);
    const wishView = await keepWish(tx, t, s, o);
    if (next === 1)
      await tx`update mentor_conversations set title = ${await c.personKeys.encrypt(tx, user.sub, F_TITLE, body.text.slice(0, 80))} where id = ${id}`;
    // The organisation's figures count answers on the material, never who asked or what (ADR 0138).
    if (!s.plan)
      await tx`
      insert into companion_stats (tenant_id, day, answers, grounded) values (${tenantId}, ${tenantDaySql(tx, tenantId)}, 1, ${o.unique.length > 0 ? 1 : 0})
      on conflict (tenant_id, day) do update set answers = companion_stats.answers + 1, grounded = companion_stats.grounded + excluded.grounded
    `;
    if (!s.knowledge) await scheduleSummary(tx, { tenantId, userId: user.sub, platform: s.ai.platform }, id);
    return {
      userMessageId,
      assistant: toMessage({
        ...row,
        text: o.result.text,
        citations: o.unique,
        ui: kept,
        apiContent: o.result.content as MessageParam["content"],
      }),
      wishView,
    };
  });
}
