import type { Tx } from "../db/client.js";
import { bearsMeaning } from "./meaning-words.js";

/**
 * Codes and duplicates in the knowledge search (ADR 0496).
 *
 * A code in a question (a case "T2026-0201", a contract "K1001", a device "A1001-02", a priority
 * "P2") is precise where its words are not: a long question about writing a training exercise
 * matches the FAQ and the training guide by its many words, and the customer's report of that
 * very case only by its number. So passages that carry a code the question names get a lane of
 * their own, and the best of them a place among the results.
 *
 * The same text kept twice (an old TXT upload next to the PDF of the same document) would take
 * two of the few places; the second copy goes. A near copy that differs in a number or in a word
 * that turns or binds the statement is no copy and stays (ADR 0508).
 */

/** Letters and digits together, maybe joined by hyphens: "T2026-0201", "K1001", "P2", "TV-GP-20261128-01". */
const CODE =
  /(?<![\p{L}\p{N}_-])(?=[\p{L}\p{N}-]*\p{N})(?=[\p{L}\p{N}-]*\p{L})[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*(?![\p{L}\p{N}_-])/gu;
/** Codes looked for, at most; per code, passages at most. */
const MAX_CODES = 6;
const PER_CODE = 20;
/** Two passages whose words overlap this much are the same text. */
const SAME_TEXT = 0.85;

const parts = (s: string) =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** The codes a question names, in its order, each once; placeholders such as [phone] are no codes. */
export function queryCodes(query: string): string[] {
  const seen = new Set<string>();
  for (const m of query.matchAll(CODE)) {
    const code = m[0];
    if (code.length < 2 || code.length > 40) continue;
    seen.add(code.toLowerCase());
    if (seen.size === MAX_CODES) break;
  }
  return [...seen];
}

/** Whether a title names the code as a whole: "20_Kundenanfrage_T2026_0201.pdf" names "T2026-0201". */
export function titleNames(title: string, code: string): boolean {
  const t = parts(title);
  const c = parts(code);
  return t.some((_, i) => c.every((p, j) => t[i + j] === p));
}

export interface CodeHit {
  id: string;
  code: string;
  title: string;
}

/** Documents per code whose title names it, at most, and of each its first passages. */
const NAMED_DOCS = 3;
const NAMED_PASSAGES = 2;

/**
 * Passages of these documents that carry one of the codes, as a phrase of its parts (so "T2026-0201",
 * "T2026_0201" and "T2026 0201" all count), best first per code; and the first passages of documents
 * whose title names the code, also where their text writes it another way.
 */
export const codeCandidates = (tx: Tx, codes: string[], documentIds: string[]) => tx<CodeHit[]>`
  select h.id, c.code, h.title
  from unnest(${codes}::text[]) with ordinality as c(code, n)
  cross join lateral (
    select k.id::text as id, coalesce(d.clean_title, d.title) as title
    from knowledge_document_chunks k join knowledge_documents d on d.id = k.document_id
    where k.tsv @@ phraseto_tsquery('simple', regexp_replace(c.code, '-', ' ', 'g'))
      and k.document_id = any(${documentIds}::uuid[])
    order by ts_rank_cd(k.tsv, phraseto_tsquery('simple', regexp_replace(c.code, '-', ' ', 'g'))) desc, k.id
    limit ${PER_CODE}
  ) h
  union all
  select k.id::text, c.code, t.title
  from unnest(${codes}::text[]) as c(code)
  cross join lateral (
    select d.id, coalesce(d.clean_title, d.title) as title from knowledge_documents d
    where d.id = any(${documentIds}::uuid[])
      and ' ' || lower(regexp_replace(coalesce(d.clean_title, d.title), '[^[:alnum:]]+', ' ', 'g')) || ' '
        like '% ' || regexp_replace(c.code, '[^[:alnum:]]+', ' ', 'g') || ' %'
    order by d.id
    limit ${NAMED_DOCS}
  ) t
  cross join lateral (
    select k.id from knowledge_document_chunks k where k.document_id = t.id order by k.seq limit ${NAMED_PASSAGES}
  ) k
`;

/**
 * The code lane, best first: passages of a document whose title names the code (the report of that
 * case), then by how well the other lanes ranked them. And per code its best passage, which keeps a
 * place among the results: at most half of them.
 */
export function rankCodeHits(
  codes: string[],
  hits: CodeHit[],
  fusedScore: (id: string) => number,
  limit: number,
): { lane: string[]; kept: string[] } {
  const order = (h: CodeHit) => [titleNames(h.title, h.code) ? 1 : 0, fusedScore(h.id)] as const;
  const sorted = [...hits].sort((a, b) => {
    const [ta, sa] = order(a);
    const [tb, sb] = order(b);
    return tb - ta || sb - sa;
  });
  const kept: string[] = [];
  for (const code of codes) {
    if (kept.length >= Math.max(1, Math.floor(limit / 2))) break;
    const best = sorted.find((h) => h.code === code && !kept.includes(h.id));
    if (best) kept.push(best.id);
  }
  return { lane: [...new Set(sorted.map((h) => h.id))], kept };
}

/**
 * Where a passage says something exact: each number and each word that turns, narrows or binds a
 * statement, with the words on either side of it ("30 tage nach", "muss nicht vor"). Two passages
 * whose anchors differ say something else, even when nearly all their words are the same (ADR 0508).
 */
function anchorsOf(words: string[]): string {
  const out: string[] = [];
  words.forEach((w, i) => {
    if (bearsMeaning(w)) out.push(`${words[i - 1] ?? ""} ${w} ${words[i + 1] ?? ""}`);
  });
  return out.sort().join("\n");
}

/**
 * Of passages with the same text, the first one stays: their words overlap 85 % or more (Jaccard),
 * and they agree in every number, negation, condition and bound with its neighbours (ADR 0508). A
 * second copy of a document (TXT next to PDF) goes; a passage that differs in "30" or "60" days, in
 * "muss" or "muss nicht", in "v2" or "v3", stays, whichever document it is in.
 */
export function dropDuplicates<T extends { chunkId: string; text: string }>(hits: T[], keep: string[] = []): T[] {
  const out: { hit: T; words: Set<string>; anchors: string }[] = [];
  for (const hit of hits) {
    const all = parts(hit.text);
    const words = new Set(all);
    const anchors = anchorsOf(all);
    const twin = out.find((o) => o.anchors === anchors && similarity(o.words, words) >= SAME_TEXT);
    if (!twin) out.push({ hit, words, anchors });
    // A kept code passage replaces its twin rather than going.
    else if (keep.includes(hit.chunkId) && !keep.includes(twin.hit.chunkId)) twin.hit = hit;
  }
  return out.map((o) => o.hit);
}

function similarity(a: Set<string>, b: Set<string>): number {
  if (!a.size && !b.size) return 1;
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return both / (a.size + b.size - both);
}

/** The first `limit` hits, with every kept one among them: a kept one replaces the last that is not. */
export function withKept<T extends { chunkId: string }>(hits: T[], kept: string[], limit: number): T[] {
  const top = hits.slice(0, limit);
  for (const hit of hits.slice(limit)) {
    if (!kept.includes(hit.chunkId)) continue;
    let at = top.length - 1;
    while (at >= 0 && kept.includes(top[at]!.chunkId)) at--;
    if (at < 0) break;
    top.splice(at, 1);
    top.push(hit);
  }
  return top;
}
