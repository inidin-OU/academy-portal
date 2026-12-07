import type { KnowledgeLocation, KnowledgeSearchHit, MentorCitation } from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import type { Sql, Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import type { Keyring } from "../../crypto/keyring.js";
import { viewerOf } from "../../knowledge/access.js";
import { embedQuery, searchKnowledge } from "../../knowledge/search.js";
import { answerNotes, conflictsBlock, noteTitle } from "../../knowledge/validity.js";
import type { OwnHit } from "../../pro/core.js";
import { askKnowledgeAllowed } from "./access.js";
import { withdrawnPassages, type StoredTurn } from "./history-access.js";

type SourceMeta = Omit<MentorCitation, "citedText">;

/** A range as one number when it is one ("4"), else from–to ("4–7"). */
const range = ([from, to]: [number, number]) => (from === to ? `${from}` : `${from}–${to}`);

/**
 * Where a passage stands in its original, as the model is told it (ADR 0533): "page 4", "pages 1–5",
 * "slide 3", "sheet “Prices”, rows 2–7". Null where the format says nothing.
 */
export function placeText(at: KnowledgeLocation | null | undefined): string | null {
  if (!at) return null;
  if (at.pages) return at.pages[0] === at.pages[1] ? `page ${at.pages[0]}` : `pages ${range(at.pages)}`;
  if (at.slide) return `slide ${at.slide}`;
  if (at.sheet !== undefined) {
    const sheet = `sheet “${at.sheet.replace(/[\r\n<>]+/g, " ")}”`;
    if (!at.rows) return sheet;
    return `${sheet}, ${at.rows[0] === at.rows[1] ? "row" : "rows"} ${range(at.rows)}`;
  }
  return null;
}

/** What the model is told of a document read in part (ADR 0511, 0533). */
export const PARTIAL_NOTE = "read in part: some of this document couldn't be read";

/**
 * Passages of the organisation's knowledge (ADR 0020): one source each, cited by document. The title
 * says where the passage stands and whether its document was read in part (ADR 0533), so the answer
 * can say "on page 4" and doesn't take a document read in part as complete.
 */
export const knowledgeSource = (h: KnowledgeSearchHit) => {
  const notes = [placeText(h.location), h.partial ? PARTIAL_NOTE : null].filter(Boolean);
  const title = h.heading ? `${h.title} — ${h.heading}` : h.title;
  return {
    title: notes.length ? `${title} (${notes.join("; ")})` : title,
    uri: `knowledge:${h.documentId}#${h.chunkId}`,
    text: h.text,
  };
};
export const knowledgeMeta = (h: KnowledgeSearchHit): SourceMeta => ({
  kind: "document",
  title: h.heading ? `${h.title} — ${h.heading}` : h.title,
  courseId: null,
  learningObjectId: null,
  startMs: null,
  documentId: h.documentId,
  link: h.link,
  location: h.location ?? null,
  partial: Boolean(h.partial),
});

/** Pro (ADR 0100): passages of the person's own documents, cited by title. */
export const ownSource = (h: OwnHit) => ({
  title: `${h.heading ? `${h.title} — ${h.heading}` : h.title} (own document)`,
  uri: `own:${h.documentId}`,
  text: h.text,
});
export const ownMeta = (h: OwnHit): SourceMeta => ({
  kind: "document",
  title: h.heading ? `${h.title} — ${h.heading}` : h.title,
  courseId: null,
  learningObjectId: null,
  startMs: null,
  documentId: null,
  link: null,
});

/** Passages the person may read, for answers from the knowledge. */
const KNOWLEDGE_PASSAGES = 6;

/**
 * A question to the organisation's knowledge (ADR 0020): the passages the person may read, the
 * passages of the history they may no longer read (ADR 0509), and what is known of the documents'
 * validity and contradictions (ADR 0512). Administrators read everything.
 */
export async function knowledgeTurn(
  tx: Tx,
  deps: Parameters<typeof embedQuery>[0] & { sql: Sql; keyring: Keyring },
  at: Claims,
  question: string,
  history: StoredTurn[],
) {
  if (!(await askKnowledgeAllowed(deps.sql, at)))
    throw new HttpError(403, "knowledge_not_offered", "your organisation doesn't offer questions about its knowledge");
  const own = await viewerOf(tx, at.sub);
  const viewer = own.mode === "admin" ? own : { userId: at.sub, mode: "person" as const };
  const vector = await embedQuery(deps, at.tid, at.sub, question);
  const hits = await searchKnowledge(tx, deps.keyring, at.tid, {
    query: question,
    limit: KNOWLEDGE_PASSAGES,
    vector,
    viewer,
    lookup: true,
  });
  const withdrawn = await withdrawnPassages(tx, viewer, history);
  // Validity and known contradictions (ADR 0512): a confirmed end leaves a document out, a stated one
  // is said with its passages, and open contradictions go with the turn.
  const notes = await answerNotes(tx, deps.keyring, {
    tenantId: at.tid,
    documentIds: hits.map((h) => h.documentId),
    viewer,
  });
  const kept = hits.filter((h) => !notes.ended.has(h.documentId));
  return {
    sources: kept.map((h) => {
      const s = knowledgeSource(h);
      return { ...s, title: noteTitle(s.title, h.documentId, notes) };
    }),
    metas: kept.map(knowledgeMeta),
    withdrawn,
    conflicts: conflictsBlock(notes),
  };
}
