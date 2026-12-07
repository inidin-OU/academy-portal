/** The companion's stored messages: their rows, how they are shown, and the material a turn reads. */
import { z } from "zod";
import type { MentorCitation, MentorMessage } from "@academy/contracts";
import type { Chunk } from "../../ai/knowledge.js";
import type { MessageParam } from "../../ai/provider.js";
import { splitMood } from "../../ai/mood.js";
import { markedParts } from "../voice/sentences.js";
import * as drafts from "./draft-sender.js";
import type { knowledgeTurn } from "./knowledge-sources.js";
import type { SentPassage } from "./history-access.js";

export const IdParams = z.object({ id: z.uuid() });
/** Conversations are capped so history (replayed in full each turn) stays bounded. */
export const MAX_MESSAGES = 40;

export type SourceMeta = Omit<MentorCitation, "citedText">;
/** What a turn of the mentor reads: how it answers, what the learner looks at, the passages and where they come from. */
export type Material = {
  mode: "explain" | "socratic";
  viewing: string;
  /** The course's deep dives the person sees, by title and teaser (ADR 0559). */
  deepDives?: string;
  sources: { title: string; uri: string; text: string }[];
  metas: SourceMeta[];
  // From the knowledge: passages of the history the person may no longer read (ADR 0509), and known
  // contradictions of the documents found, sent with this turn only (ADR 0512).
} & Partial<Pick<Awaited<ReturnType<typeof knowledgeTurn>>, "withdrawn" | "conflicts">>;

export const sourceMeta = (c: Chunk): SourceMeta => ({
  kind: c.kind,
  title: c.title,
  courseId: c.courseId,
  learningObjectId: c.learningObjectId,
  startMs: c.startMs,
});

export interface MessageRow {
  id: string;
  role: "user" | "assistant";
  text: string;
  citations: MentorCitation[];
  sources: SourceMeta[];
  grounded: boolean | null;
  apiContent: MessageParam["content"];
  feedback: -1 | 1 | null;
  /** Answers from the knowledge: their sources and citations, sealed. */
  sealedRefs: unknown;
  /** Knowledge turns: the passages they sent (ADR 0509). */
  passages?: SentPassage[];
  /** Planning: what the answer offers to click, sealed (ADR 0142). */
  ui: unknown;
  createdAt: Date;
}

/** The text of a stored model turn (a string or its text blocks). */
const contentText = (content: MessageParam["content"] | null | undefined): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((b) => (b.type === "text" ? b.text : "")).join("")
      : "";

export const toMessage = (m: MessageRow): MentorMessage => {
  // A partner's answer keeps its language marks in the model's history only (ADR 0219).
  const said = m.role === "assistant" ? splitMood(contentText(m.apiContent)) : null;
  const parts = said ? markedParts(said.text) : null;
  return {
    id: m.id,
    role: m.role,
    text: m.text,
    citations: m.citations,
    grounded: m.grounded,
    feedback: m.feedback,
    createdAt: m.createdAt.toISOString(),
    ...drafts.uiOf(m.ui as Parameters<typeof drafts.uiOf>[0]),
    ...(parts ? { parts } : {}),
    // The mood the answer opened with (ADR 0368); older answers and any other value: smile.
    ...(said ? { mood: said.mood } : {}),
  };
};
