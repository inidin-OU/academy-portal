/**
 * Rights hold for the conversation too (ADR 0509): before each turn of a conversation with the
 * organisation's knowledge, every passage the history replays is checked again, the same way the
 * search checks new ones. A passage of a document the person may no longer read (its rights
 * changed, it was deleted or is no longer ready) is replaced by a placeholder, can't be cited, and
 * an earlier answer that cited it is withheld from the model. Each turn keeps which passages went.
 */
import type { AiChatPurpose, MentorCitation, MentorScope } from "@academy/contracts";
import type { ContentBlockParam, MessageParam } from "../../ai/provider.js";
import type { Tx } from "../../db/client.js";
import { viewerFilter, type KnowledgeViewer } from "../../knowledge/access.js";

type SourceMeta = Omit<MentorCitation, "citedText">;

/** A passage sent with a turn: its document and passage, and whether its names were read live (ADR 0495). */
export interface SentPassage {
  documentId: string;
  chunkId: string;
  live: boolean;
}

/** What a knowledge turn keeps sealed besides its sources: the passages that went to the provider. */
export interface SealedRefs {
  sources?: SourceMeta[];
  citations?: MentorCitation[];
  /** This turn's new passages, in the order they were sent. */
  passages?: SentPassage[];
  /** Passages of earlier turns sent again with this one, and those withheld from it (chunk ids). */
  replayed?: string[];
  withheld?: string[];
}

/** One stored turn as the history replays it. */
export interface StoredTurn {
  role: "user" | "assistant";
  apiContent: MessageParam["content"];
  sources: SourceMeta[];
  passages?: SentPassage[];
}

/** What the model reads in place of a passage the person may no longer read. */
export const WITHDRAWN_TEXT = "[Source no longer available]";
const WITHDRAWN_URI = "knowledge:withdrawn";
/** What the model reads in place of an earlier answer that cited such a passage. */
export const WITHHELD_ANSWER = "[Earlier answer withheld: a source it used is no longer available.]";

/**
 * The task whose providers answer (ADR 0509): questions about the organisation's knowledge have their
 * own, which takes the learning companion's providers while it has none (shown as such in the set-up).
 */
export const answerPurpose = (scope: MentorScope): AiChatPurpose =>
  scope === "knowledge" ? "chat.knowledge_answer" : "chat.companion";

/** A passage of the knowledge as the mentor sends it (`knowledge:<document>#<passage>`), else null. */
export function passageOf(uri: unknown): { documentId: string; chunkId: string } | null {
  const m = typeof uri === "string" ? /^knowledge:([0-9a-f-]{36})#(\d+)$/.exec(uri) : null;
  return m ? { documentId: m[1]!, chunkId: m[2]! } : null;
}

type Block = Record<string, unknown>;
const blocksOf = (content: MessageParam["content"]): Block[] =>
  Array.isArray(content) ? (content as unknown as Block[]) : [];

/** The knowledge passages a user turn sent, in order, with whether their names were read live. */
function turnPassages(turn: StoredTurn): (SentPassage & { uri: string })[] {
  const out: (SentPassage & { uri: string })[] = [];
  for (const b of blocksOf(turn.apiContent)) {
    const p = b.type === "search_result" ? passageOf(b.source) : null;
    if (!p) continue;
    const kept = turn.passages?.find((s) => s.chunkId === p.chunkId && s.documentId === p.documentId);
    // Turns from before this was kept don't say whether names were read live: counted as if they were.
    out.push({ ...p, live: kept ? kept.live : turn.passages === undefined, uri: String(b.source) });
  }
  return out;
}

/**
 * The passages in the history the person may no longer read, by their `knowledge:` address: the
 * document must still be ready and readable to the viewer as the search reads it (ADR 0020), and a
 * passage whose names were read live must still be readable at the source (ADR 0495).
 */
export async function withdrawnPassages(tx: Tx, viewer: KnowledgeViewer, history: StoredTurn[]): Promise<Set<string>> {
  const sent = history.filter((m) => m.role === "user").flatMap(turnPassages);
  const ids = [...new Set(sent.map((p) => p.documentId))];
  if (!ids.length) return new Set();
  const rows = await tx<{ id: string; searchOnly: boolean; namesReadable: boolean }[]>`
    select d.id, d.handling = 'search_only' as search_only,
      coalesce(d.access_known and knowledge_person_can_read(d.id, ${viewer.userId}) and not c.for_uploads, false) as names_readable
    from knowledge_documents d join knowledge_sources s on s.id = d.source_id join knowledge_connectors c on c.id = s.connector_id
    where d.id = any(${ids}::uuid[]) and d.status = 'ready' ${viewerFilter(tx, viewer)}`;
  const allowed = new Map(rows.map((r) => [r.id, r]));
  const out = new Set<string>();
  for (const p of sent) {
    const doc = allowed.get(p.documentId);
    if (!doc || (doc.searchOnly && p.live && !doc.namesReadable)) out.add(p.uri);
  }
  return out;
}

const placeholder = (): ContentBlockParam => ({
  type: "search_result",
  source: WITHDRAWN_URI,
  title: WITHDRAWN_TEXT,
  content: [{ type: "text", text: WITHDRAWN_TEXT }],
  citations: { enabled: true },
});

/** Only a citation into the search results already sent can establish which source an answer used. */
function citedIndexes(content: MessageParam["content"], sourceCount: number): number[] {
  const indexes: number[] = [];
  for (const block of blocksOf(content)) {
    if (!Array.isArray(block.citations)) continue;
    for (const citation of block.citations) {
      const index: unknown = citation?.search_result_index;
      if (typeof index === "number" && Number.isSafeInteger(index) && index >= 0 && index < sourceCount)
        indexes.push(index);
    }
  }
  return indexes;
}

/** Messages and citation decisions after checking the learner's current access to the conversation's sources. */
export interface Replay {
  /** The history as it goes to the provider. */
  history: MessageParam[];
  /** Positions of withheld assistant answers in the complete conversation, including in its spoken rendering. */
  withheldAnswers: Set<number>;
  /** The sources of the history's search results by index; null where a passage was withdrawn. */
  sources: (SourceMeta | null)[];
  /** Passages sent again (chunk ids), and those withheld. */
  replayed: string[];
  withheld: string[];
}

/**
 * The history as it goes to the provider with the withdrawn passages replaced, keeping the search
 * results' count so later citation indexes still match. An answer that cited a withdrawn passage is
 * withheld; one with no citations to tell by is withheld when its turn sent one. Once a passage is
 * withdrawn, the model's earlier reasoning (thinking blocks) is left out too: it may quote it.
 */
export function replayHistory(history: StoredTurn[], withdrawn = new Set<string>()): Replay {
  const out: Replay = { history: [], withheldAnswers: new Set(), sources: [], replayed: [], withheld: [] };
  let index = 0;
  let turnWithdrawn = false;
  let seenWithdrawn = false;
  const withdrawnIndexes = new Set<number>();
  for (const m of history) {
    if (m.role === "user") {
      turnWithdrawn = false;
      let j = 0;
      const content = Array.isArray(m.apiContent)
        ? blocksOf(m.apiContent).map((b) => {
            if (b.type !== "search_result") return b;
            const meta = m.sources[j++] ?? null;
            const p = passageOf(b.source);
            const gone = typeof b.source === "string" && withdrawn.has(b.source);
            if (gone) withdrawnIndexes.add(index);
            out.sources[index++] = gone ? null : meta;
            if (p) (gone ? out.withheld : out.replayed).push(p.chunkId);
            turnWithdrawn ||= gone;
            return gone ? placeholder() : b;
          })
        : m.apiContent;
      seenWithdrawn ||= turnWithdrawn;
      out.history.push({ role: "user", content: content as MessageParam["content"] });
      continue;
    }
    const cited = citedIndexes(m.apiContent, index);
    const tainted = cited.length ? cited.some((i) => withdrawnIndexes.has(i)) : turnWithdrawn;
    if (tainted) out.withheldAnswers.add(out.history.length);
    const content = tainted
      ? [{ type: "text" as const, text: WITHHELD_ANSWER }]
      : seenWithdrawn && Array.isArray(m.apiContent)
        ? blocksOf(m.apiContent).filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking")
        : m.apiContent;
    out.history.push({ role: "assistant", content: content as MessageParam["content"] });
  }
  return out;
}

/**
 * The passages a turn sends, from its sources before and after the names were read live: a passage
 * whose text changed got its names back (ADR 0495).
 */
export function sentPassages(
  before: { uri: string; text: string }[],
  after: { uri: string; text: string }[],
): SentPassage[] {
  return after.flatMap((s, i) => {
    const p = passageOf(s.uri);
    return p ? [{ ...p, live: s.text !== before[i]?.text }] : [];
  });
}

/** What a knowledge turn keeps sealed: its sources and the passages that went (ADR 0509). */
export const turnRefs = (
  sources: SourceMeta[],
  before: { uri: string; text: string }[],
  after: { uri: string; text: string }[],
  replay: Replay,
): SealedRefs => ({
  sources,
  passages: sentPassages(before, after),
  replayed: replay.replayed,
  withheld: replay.withheld,
});

/** An answer's citations once each: the same place of the same source counts once, in the order cited. */
export const uniqueCitations = (citations: MentorCitation[]): MentorCitation[] =>
  citations.filter(
    (c, i) =>
      citations.findIndex(
        (d) =>
          d.learningObjectId === c.learningObjectId &&
          d.startMs === c.startMs &&
          d.title === c.title &&
          d.kind === c.kind,
      ) === i,
  );
