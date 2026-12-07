import type { Keyring } from "../crypto/keyring.js";
import { tenantDay } from "../time/customer.js";
import type { Tx } from "../db/client.js";
import { viewerFilter, type KnowledgeViewer } from "./access.js";

/**
 * A document's version and validity (ADR 0512; quality strategy rule 4). The analysis reads them
 * from the text: that is a proposal. They decide something only once a person confirmed them for
 * the document's current content: an expired document leaves the answers, one document replaces a
 * near-identical other. A later date or a later upload alone decides nothing.
 */
export interface Validity {
  validFrom: string | null;
  validUntil: string | null;
  version: string | null;
  /** A person confirmed (or corrected) the three for the current content. */
  confirmed: boolean;
}

/** SQL: whether a document's validity is confirmed for its current content. */
export const confirmedSql = (tx: Tx, alias = "d") =>
  tx`(${tx(alias)}.validity_confirmed_at is not null and ${tx(alias)}.validity_confirmed_hash = ${tx(alias)}.content_hash)`;

const day = (d: Date | string | null) =>
  d === null ? null : (typeof d === "string" ? d : d.toISOString()).slice(0, 10);

/** Whether a confirmed validity has ended before `on`. Unconfirmed: never, only said. */
export const expired = (v: Validity, on: string) => v.confirmed && v.validUntil !== null && v.validUntil < on;

/**
 * The explicit validity rule between two near-identical documents: which one applies, or null when
 * nothing confirmed says so and the question stays open (RET-05).
 * - One has ended by its confirmed date and the other hasn't: the other applies.
 * - Both are confirmed with a date they apply from, the later one has begun: it replaces the earlier.
 */
export function applies(a: Validity, b: Validity, on: string): "a" | "b" | null {
  const endedA = expired(a, on);
  const endedB = expired(b, on);
  if (endedA !== endedB) return endedA ? "b" : "a";
  if (endedA) return null;
  if (!a.confirmed || !b.confirmed || !a.validFrom || !b.validFrom || a.validFrom === b.validFrom) return null;
  const [later, which] = a.validFrom > b.validFrom ? [a, "a" as const] : [b, "b" as const];
  return later.validFrom! <= on ? which : null;
}

/** A document's validity as a row gives it. */
export const validityOf = (r: {
  validFrom: Date | string | null;
  validUntil: Date | string | null;
  docVersion: string | null;
  confirmed: boolean;
}): Validity => ({
  validFrom: day(r.validFrom),
  validUntil: day(r.validUntil),
  version: r.docVersion,
  confirmed: r.confirmed,
});

/** What an answer from the knowledge is told besides the passages (ADR 0512). */
export interface AnswerNotes {
  /** Documents whose confirmed validity has ended: their passages leave the answer. */
  ended: Set<string>;
  /** Documents that state a validity that has passed, not confirmed: their passages are marked. */
  maybeEnded: Map<string, string>;
  /** Open contradictions of the documents found with others the person may read. */
  conflicts: { titles: [string, string]; summary: string; aspects: string[] }[];
}

const F_SUMMARY = "knowledge_conflicts.summary";
/** Contradictions told per answer, at most. */
const CONFLICTS = 4;

/**
 * Validity and known contradictions of the documents a knowledge answer found. A contradiction is
 * told only when the person may read both documents; one that was settled or dismissed isn't.
 */
export async function answerNotes(
  tx: Tx,
  keyring: Keyring,
  found: { tenantId: string; documentIds: string[]; viewer: KnowledgeViewer | undefined; on?: string },
): Promise<AnswerNotes> {
  const { tenantId, documentIds, viewer } = found;
  const on = found.on ?? (await tenantDay(tx, tenantId)).day;
  const notes: AnswerNotes = { ended: new Set(), maybeEnded: new Map(), conflicts: [] };
  const ids = [...new Set(documentIds)];
  if (!ids.length) return notes;
  const docs = await tx<
    { id: string; validFrom: Date | null; validUntil: Date | null; docVersion: string | null; confirmed: boolean }[]
  >`
    select d.id, d.valid_from, d.valid_until, d.doc_version, ${confirmedSql(tx)} as confirmed
    from knowledge_documents d where d.id = any(${ids}::uuid[])
  `;
  for (const d of docs) {
    const v = validityOf(d);
    if (expired(v, on)) notes.ended.add(d.id);
    else if (!v.confirmed && v.validUntil !== null && v.validUntil < on) notes.maybeEnded.set(d.id, v.validUntil);
  }
  const rows = await tx<{ summary: string; a: string; b: string }[]>`
    select c.summary, coalesce(a.clean_title, a.title) as a, coalesce(b.clean_title, b.title) as b
    from knowledge_conflicts c
    join knowledge_documents a on a.id = c.document_a
    join knowledge_documents b on b.id = c.document_b
    where c.status = 'open' and c.summary is not null
      and (c.document_a = any(${ids}::uuid[]) or c.document_b = any(${ids}::uuid[]))
      and exists (select 1 from knowledge_documents d where d.id = c.document_a and d.status = 'ready' ${viewerFilter(tx, viewer)})
      and exists (select 1 from knowledge_documents d where d.id = c.document_b and d.status = 'ready' ${viewerFilter(tx, viewer)})
    order by c.created_at desc
    limit ${CONFLICTS}
  `;
  for (const r of rows) {
    const found = JSON.parse(await keyring.decryptOr(tx, tenantId, F_SUMMARY, r.summary, "null")) as {
      summary: string;
      aspects: string[];
    } | null;
    if (found) notes.conflicts.push({ titles: [r.a, r.b], summary: found.summary, aspects: found.aspects });
  }
  return notes;
}

/** A passage's title with what is known of its validity: "(states it is valid until …, not confirmed)". */
export function noteTitle(title: string, documentId: string, notes: AnswerNotes): string {
  const until = notes.maybeEnded.get(documentId);
  return until ? `${title} (the document states it is valid until ${until}; not confirmed, it may have ended)` : title;
}

/** The <conflicts> block of a turn, or "" without any. Text from documents can't close it early. */
export function conflictsBlock(notes: AnswerNotes): string {
  if (!notes.conflicts.length) return "";
  const clean = (s: string) => s.replace(/[<>]/g, " ").replace(/\s+/g, " ").trim();
  const lines = notes.conflicts.map(
    (c) =>
      `- "${clean(c.titles[0])}" and "${clean(c.titles[1])}": ${clean(c.summary)}${c.aspects.length ? ` (${c.aspects.map(clean).join("; ")})` : ""}`,
  );
  return ["<conflicts>", ...lines, "</conflicts>"].join("\n");
}
