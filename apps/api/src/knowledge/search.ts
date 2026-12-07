/** Search over the organisation's knowledge: full text and vectors fused, as the reader may see it. */

import type { KnowledgeLocation, KnowledgeSearchHit } from "@academy/contracts";
import type { AiGateway } from "../ai/gateway.js";
import { redact } from "../ai/gateway.js";
import type { Keyring } from "../crypto/keyring.js";
import type { Tx } from "../db/client.js";
import { vectorLiteral, type EmbeddingsResolver } from "../integrations/embeddings.js";
import { TEXT_SEARCH_CONFIGS } from "../media/language.js";
import { viewerFilter, type KnowledgeViewer } from "./access.js";
import { codeCandidates, dropDuplicates, queryCodes, rankCodeHits, withKept } from "./codes.js";
import type { VectorStore } from "./vectors.js";
import { tenantDaySql } from "../time/customer.js";
import { confirmedSql } from "./validity.js";

/**
 * Documents whose confirmed validity has ended are found no more (ADR 0512); a stated, unconfirmed end is only said.
 * Ended: before the organisation's today, in its own zone (ADR 0535, stage 2).
 */
const current = (tx: Tx) => tx`and not (${confirmedSql(tx)} and d.valid_until < ${tenantDaySql(tx)})`;

const F_TEXT = "knowledge_document_chunks.text";
/** Candidates each way before they are fused. */
const CANDIDATES = 50;
/** Reciprocal rank fusion: score = Σ 1 / (K + rank). */
const K = 60;
/** Characters of a question sent for its vector (after `redact`). The evaluation embeds the same. */
export const EMBED_QUERY_CHARS = 2000;

/** The query's vector with the organisation's model, or null (no pgvector, no embeddings, or a failure). */
export async function embedQuery(
  deps: { vectors: VectorStore; embeddings: EmbeddingsResolver; gateway: AiGateway },
  tenantId: string,
  userId: string | null,
  query: string,
): Promise<{ vector: number[]; model: string } | null> {
  if (!(await deps.vectors.available())) return null;
  const client = await deps.embeddings.forTenant(tenantId);
  if (!client) return null;
  try {
    const started = Date.now();
    const { vectors, tokens } = await client.embed([redact(query).slice(0, EMBED_QUERY_CHARS)]);
    await deps.gateway.record({
      tenantId,
      userId,
      feature: "knowledge_embedding",
      provider: `embeddings:${client.host}`,
      model: client.model,
      usage: { inputTokens: tokens, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
      latencyMs: Date.now() - started,
      stopReason: null,
      servedBy: client.servedBy,
    });
    return { vector: vectors[0]!, model: client.model };
  } catch {
    // The embeddings server is down: full text still answers.
    return null;
  }
}

/**
 * Hybrid search over the passages of ready documents (ADR 0017; those searched only when looking up, ADR 0495): full text (OR semantics, like the
 * mentor's retrieval) and, with a query vector, nearest passages by cosine distance; both lists fused
 * by reciprocal rank. Runs in the organisation's transaction; passages come back decrypted.
 *
 * Sized for large documents (a handbook, a table's rows for full text): which documents the person
 * may search is worked out once per document, not per passage, and the query is built once per text
 * search configuration, so the passages' GIN index finds the matches instead of a scan of them all.
 */
export async function searchKnowledge(
  tx: Tx,
  keyring: Keyring,
  tenantId: string,
  opts: {
    query: string;
    limit?: number;
    topicId?: string;
    documentIds?: string[];
    /** Only documents of these sources. */
    sourceIds?: string[];
    vector?: { vector: number[]; model: string } | null;
    viewer?: KnowledgeViewer;
    /** For a topic of the course factory (ADR 0402): sources given to it, and with `givenOnly` false also those given to no topic. */
    kitTopic?: { id: string; givenOnly: boolean };
    /** Looking something up (search, knowledge questions): documents searched only count too (ADR 0495). */
    lookup?: boolean;
  },
): Promise<KnowledgeSearchHit[]> {
  const limit = opts.limit ?? 10;
  const given = (topicId: string) =>
    tx`exists (select 1 from knowledge_source_kit_topics st where st.source_id = d.source_id and st.topic_id = ${topicId})`;
  const scope = tx`
    d.status = 'ready' ${opts.lookup ? tx`` : tx`and d.handling <> 'search_only'`} ${current(tx)}
    ${opts.topicId ? tx`and exists (select 1 from knowledge_document_topics dt where dt.document_id = d.id and dt.topic_id = ${opts.topicId})` : tx``}
    ${
      opts.kitTopic
        ? opts.kitTopic.givenOnly
          ? tx`and ${given(opts.kitTopic.id)}`
          : tx`and (${given(opts.kitTopic.id)} or not exists (select 1 from knowledge_source_kit_topics st where st.source_id = d.source_id))`
        : tx``
    }
    ${opts.documentIds?.length ? tx`and d.id = any(${opts.documentIds}::uuid[])` : tx``}
    ${opts.sourceIds?.length ? tx`and d.source_id = any(${opts.sourceIds}::uuid[])` : tx``}
    ${viewerFilter(tx, opts.viewer)}
  `;
  // The documents in scope, once: the read check (a function per document) never runs per passage.
  const docs = (await tx<{ id: string }[]>`select d.id from knowledge_documents d where ${scope}`).map((d) => d.id);
  if (!docs.length) return [];
  const tsquery = await fullTextQuery(tx, opts.query);
  const text = tsquery ? await fullTextCandidates(tx, tsquery, docs) : [];
  const near = opts.vector
    ? await tx<{ id: string }[]>`
        select k.id::text from knowledge_chunk_vectors v
        join knowledge_document_chunks k on k.id = v.chunk_id
        where v.model = ${opts.vector.model} and v.dims = ${opts.vector.vector.length} and k.document_id = any(${docs}::uuid[])
        order by v.embedding <=> ${vectorLiteral(opts.vector.vector)}::vector
        limit ${CANDIDATES}
      `
    : [];
  const fused = new Map<string, { score: number; text: boolean; vector: boolean }>();
  const add = (ids: string[], by: "text" | "vector") =>
    ids.forEach((id, i) => {
      const hit = fused.get(id) ?? { score: 0, text: false, vector: false };
      hit.score += 1 / (K + i + 1);
      hit[by] = true;
      fused.set(id, hit);
    });
  add(
    text.map((r) => r.id),
    "text",
  );
  add(
    near.map((r) => r.id),
    "vector",
  );
  // Codes the question names (ADR 0496): a lane of their own, and the best passage per code keeps a place.
  const codes = queryCodes(opts.query);
  const coded = codes.length
    ? rankCodeHits(codes, await codeCandidates(tx, codes, docs), (id) => fused.get(id)?.score ?? 0, limit)
    : { lane: [], kept: [] };
  add(coded.lane, "text");
  // More than asked for, so that dropping a second copy of a text still leaves `limit`.
  const top = [...fused.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .filter(([id], i) => i < limit * 3 || coded.kept.includes(id));
  const hits = await hydrate(
    tx,
    keyring,
    tenantId,
    top.map(([id, hit]) => ({
      id,
      score: hit.score,
      matchedBy: hit.text && hit.vector ? "both" : hit.vector ? "vector" : "text",
    })),
  );
  return withKept(dropDuplicates(hits, coded.kept), coded.kept, limit);
}

/**
 * The words as one full-text query (OR semantics) for passages of every language: each text search
 * configuration a passage can have stems them its way, and any of those forms matches. Built once,
 * before the passages are searched; null when no word is left (only stop words).
 */
export async function fullTextQuery(tx: Tx, query: string): Promise<string | null> {
  const [row] = await tx<{ q: string | null }[]>`
    select string_agg(distinct p.q, ' | ') as q from (
      select nullif(replace(plainto_tsquery(c.lang, ${query})::text, '&', '|'), '') as q
      from unnest(${TEXT_SEARCH_CONFIGS}::regconfig[]) as c(lang)
    ) p
  `;
  return row?.q ?? null;
}

/**
 * The passages of these documents that match the query, best first. The query is a constant, so
 * the passages' GIN index on `tsv` finds them, with its statistics, instead of a read of every
 * passage (which a query built per passage, from its language, forced).
 */
export const fullTextCandidates = (tx: Tx, tsquery: string, documentIds: string[]) => tx<{ id: string }[]>`
  select k.id::text from knowledge_document_chunks k
  where k.tsv @@ ${tsquery}::tsquery and k.document_id = any(${documentIds}::uuid[])
  order by ts_rank_cd(k.tsv, ${tsquery}::tsquery) desc, k.id
  limit ${CANDIDATES}
`;

/** Which first passages to read: of these documents, how many at most, and as whom. */
export interface FirstPassagesPick {
  documentIds: string[];
  limit: number;
  viewer?: KnowledgeViewer;
}

/** The first passages of documents, in order: material when a search finds nothing in them. */
export async function firstPassages(
  tx: Tx,
  keyring: Keyring,
  tenantId: string,
  pick: FirstPassagesPick,
): Promise<KnowledgeSearchHit[]> {
  const { documentIds, limit, viewer } = pick;
  if (!documentIds.length) return [];
  const rows = await tx<{ id: string }[]>`
    select k.id::text from knowledge_document_chunks k join knowledge_documents d on d.id = k.document_id
    where d.status = 'ready' and d.handling <> 'search_only' and d.id = any(${documentIds}::uuid[]) ${current(tx)} ${viewerFilter(tx, viewer)}
    order by array_position(${documentIds}::uuid[], d.id), k.seq
    limit ${limit}
  `;
  return hydrate(
    tx,
    keyring,
    tenantId,
    rows.map((r) => ({ id: r.id, score: 0, matchedBy: "text" as const })),
  );
}

async function hydrate(
  tx: Tx,
  keyring: Keyring,
  tenantId: string,
  ranked: { id: string; score: number; matchedBy: KnowledgeSearchHit["matchedBy"] }[],
): Promise<KnowledgeSearchHit[]> {
  if (!ranked.length) return [];
  const rows = await tx<
    {
      chunkId: string;
      documentId: string;
      title: string;
      path: string;
      link: string | null;
      heading: string;
      text: string;
      origin: KnowledgeSearchHit["origin"];
      sourceId: string;
      sourceName: string;
      location: KnowledgeLocation | null;
      partial: boolean;
    }[]
  >`
    select k.id::text as chunk_id, d.id as document_id, coalesce(d.clean_title, d.title) as title,
      coalesce(d.clean_path, d.path) as path, d.link, k.heading, k.text, d.origin, d.source_id, s.name as source_name,
      k.location, (d.cut_passages > 0 or coalesce(jsonb_array_length(d.read_gaps), 0) > 0) as partial
    from knowledge_document_chunks k join knowledge_documents d on d.id = k.document_id
    join knowledge_sources s on s.id = d.source_id
    where k.id = any(${ranked.map((r) => r.id)}::bigint[])
  `;
  const byId = new Map(rows.map((r) => [r.chunkId, r]));
  const out: KnowledgeSearchHit[] = [];
  for (const hit of ranked) {
    const r = byId.get(hit.id);
    if (!r) continue;
    out.push({
      chunkId: hit.id,
      documentId: r.documentId,
      title: r.title,
      path: r.path,
      link: r.link,
      heading: r.heading,
      text: await keyring.decrypt(tx, tenantId, F_TEXT, r.text),
      score: Math.round(hit.score * 10_000) / 10_000,
      matchedBy: hit.matchedBy,
      origin: r.origin,
      sourceId: r.sourceId,
      sourceName: r.sourceName,
      // Where it stands, and whether its document was read in part (ADR 0511).
      location: r.location,
      partial: r.partial,
    });
  }
  return out;
}
