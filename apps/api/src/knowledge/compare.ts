import { z } from "zod";
import type { AiGateway } from "../ai/gateway.js";
import { KNOWLEDGE_CONFLICT_SYSTEM, conflictBlock } from "../ai/prompts.js";
import type { Keyring } from "../crypto/keyring.js";
import { withTenant, type Sql } from "../db/client.js";
import { enqueueJob } from "./job-queue.js";
import { tenantDay } from "../time/customer.js";
import { applies, confirmedSql, validityOf, type Validity } from "./validity.js";

const F_TEXT = "knowledge_document_chunks.text";
const F_SUMMARY = "knowledge_conflicts.summary";
/** Above this, two documents are almost the same text. */
export const NEAR_DUPLICATE = 0.95;
/** Between this and NEAR_DUPLICATE, documents on the same topic may contradict each other. */
export const RELATED = 0.8;
/** Pairs compared per job run. */
const BATCH = 10;
/** Passages of each document shown to the model. */
const PASSAGES = 4;

export const ConflictCheck = z.object({
  conflicting: z.boolean(),
  summary: z.string().max(800),
  aspects: z.array(z.string().max(300)).max(6),
});

type Row = { validFrom: Date | null; validUntil: Date | null; docVersion: string | null; confirmed: boolean };

/**
 * Which of two near-identical documents is the duplicate (ADR 0512), or null: nobody can tell yet.
 * The same text: the later one. Different text: only an explicit, confirmed validity decides (one
 * has ended, or one replaces the other from a date that has begun); a later upload or date doesn't.
 */
export function duplicateOf(
  mine: { hash: string | null; createdAt: Date; validity: Validity },
  theirs: { hash: string | null; createdAt: Date; validity: Validity },
  on: string,
): "mine" | "theirs" | null {
  if (mine.hash !== null && mine.hash === theirs.hash) return theirs.createdAt <= mine.createdAt ? "mine" : "theirs";
  const which = applies(mine.validity, theirs.validity, on);
  return which === "a" ? "theirs" : which === "b" ? "mine" : null;
}

/**
 * After a document got its vectors: marks it, or its closest document, a near-duplicate where the
 * text is the same or a confirmed validity says which applies, and queues pairs of related documents
 * on the same topic, and near-identical ones nothing decides, for a contradiction check (again when
 * either changed). Two near-identical documents with different text stay both until then (RET-05).
 */
export async function compareDocument(sql: Sql, tenantId: string, documentId: string): Promise<void> {
  await withTenant(sql, { tenantId }, async (tx) => {
    const neighbours = await tx<
      {
        id: string;
        similarity: number;
        createdAt: Date;
        mine: Date;
        myHash: string | null;
        theirHash: string | null;
        sharesTopic: boolean;
        my: Row;
        their: Row;
      }[]
    >`
      select d2.id, (1 - (v2.embedding <=> v1.embedding))::float8 as similarity, d2.created_at, d1.created_at as mine,
        d1.content_hash as my_hash, d2.content_hash as their_hash,
        json_build_object('validFrom', d1.valid_from, 'validUntil', d1.valid_until, 'docVersion', d1.doc_version, 'confirmed', ${confirmedSql(tx, "d1")}) as my,
        json_build_object('validFrom', d2.valid_from, 'validUntil', d2.valid_until, 'docVersion', d2.doc_version, 'confirmed', ${confirmedSql(tx, "d2")}) as their,
        exists (select 1 from knowledge_document_topics t1 join knowledge_document_topics t2 on t2.topic_id = t1.topic_id
                where t1.document_id = d1.id and t2.document_id = d2.id) as shares_topic
      from knowledge_document_vectors v1
      join knowledge_documents d1 on d1.id = v1.document_id
      join knowledge_document_vectors v2 on v2.model = v1.model and v2.dims = v1.dims and v2.document_id <> v1.document_id
      join knowledge_documents d2 on d2.id = v2.document_id and d2.status in ('ready', 'review')
      where v1.document_id = ${documentId}
      order by v2.embedding <=> v1.embedding
      limit 3
    `;
    const top = neighbours[0];
    const near = top && top.similarity >= NEAR_DUPLICATE ? top : null;
    const dup = near
      ? duplicateOf(
          { hash: near.myHash, createdAt: near.mine, validity: validityOf(near.my) },
          { hash: near.theirHash, createdAt: near.createdAt, validity: validityOf(near.their) },
          // The organisation's today, in its own zone (ADR 0535, stage 2).
          (await tenantDay(tx, tenantId)).day,
        )
      : null;
    await tx`update knowledge_documents set near_duplicate_of = ${dup === "mine" ? near!.id : null} where id = ${documentId}`;
    if (dup === "theirs")
      await tx`update knowledge_documents set near_duplicate_of = ${documentId} where id = ${near!.id} and near_duplicate_of is null`;
    let queued = false;
    for (const n of neighbours) {
      // Near-identical documents nothing decides between are checked too: "30 days" and "60 days" differ.
      const open = n === near && dup === null;
      if (n.similarity < RELATED || (n.similarity >= NEAR_DUPLICATE && !open) || (!n.sharesTopic && !open)) continue;
      const [a, b] = documentId < n.id ? [documentId, n.id] : [n.id, documentId];
      const hashes = documentId < n.id ? `${n.myHash}:${n.theirHash}` : `${n.theirHash}:${n.myHash}`;
      const changed = await tx`
        insert into knowledge_conflicts (tenant_id, document_a, document_b, similarity, hashes)
        values (${tenantId}, ${a}, ${b}, ${n.similarity}, ${hashes})
        on conflict (document_a, document_b) do update set similarity = excluded.similarity, hashes = excluded.hashes,
          status = 'pending', summary = null, decided_by = null, decided_at = null
        where knowledge_conflicts.hashes <> excluded.hashes
        returning id
      `;
      queued ||= changed.length > 0;
    }
    if (queued) await enqueueJob(tx, tenantId, "conflicts", null);
  });
}

/**
 * Compares pending pairs: the passages of each document closest to the other, shown to the model,
 * which says whether they contradict each other. Returns whether more pairs wait.
 */
export async function checkConflicts(
  deps: { sql: Sql; keyring: Keyring; gateway: AiGateway },
  tenantId: string,
): Promise<boolean> {
  const { sql, keyring, gateway } = deps;
  const pairs = await withTenant(
    sql,
    { tenantId },
    (tx) => tx<{ id: string; documentA: string; documentB: string }[]>`
    select id, document_a, document_b from knowledge_conflicts where status = 'pending' order by created_at limit ${BATCH + 1}
  `,
  );
  for (const pair of pairs.slice(0, BATCH)) {
    const input = await withTenant(sql, { tenantId }, async (tx) => {
      const docs = [];
      for (const [mine, other] of [
        [pair.documentA, pair.documentB],
        [pair.documentB, pair.documentA],
      ] as const) {
        const [d] = await tx<({ title: string; modifiedAt: Date | null } & Row)[]>`
          select d.title, d.doc_version, d.modified_at, d.valid_from, d.valid_until, ${confirmedSql(tx)} as confirmed
          from knowledge_documents d where d.id = ${mine}
        `;
        const chunks = await tx<{ heading: string; text: string }[]>`
          select k.heading, k.text from knowledge_document_chunks k
          join knowledge_chunk_vectors v on v.chunk_id = k.id
          join knowledge_document_vectors o on o.document_id = ${other} and o.model = v.model and o.dims = v.dims
          where k.document_id = ${mine}
          order by v.embedding <=> o.embedding
          limit ${PASSAGES}
        `;
        const passages: string[] = [];
        for (const c of chunks) passages.push(`${c.heading}: ${await keyring.decrypt(tx, tenantId, F_TEXT, c.text)}`);
        docs.push({
          title: d?.title ?? "?",
          validity: d ? validityOf(d) : null,
          changed: d?.modifiedAt?.toISOString().slice(0, 10) ?? null,
          passages,
        });
      }
      return docs;
    });
    const provider = await gateway.providerFor(tenantId, "chat.knowledge");
    await gateway.admitTenant(tenantId);
    const started = Date.now();
    const result = await provider.generateJson({
      feature: "knowledge_conflict",
      system: KNOWLEDGE_CONFLICT_SYSTEM,
      prompt: conflictBlock(input[0]!, input[1]!),
      sources: [],
      schema: ConflictCheck,
    });
    await gateway.record({
      tenantId,
      userId: null,
      feature: "knowledge_conflict",
      provider: provider.name,
      model: result.model,
      usage: result.usage,
      latencyMs: Date.now() - started,
      stopReason: result.stopReason,
      servedBy: result.servedBy,
    });
    await withTenant(sql, { tenantId }, async (tx) => {
      const summary = result.value.conflicting
        ? await keyring.encrypt(
            tx,
            tenantId,
            F_SUMMARY,
            JSON.stringify({ summary: result.value.summary, aspects: result.value.aspects }),
          )
        : null;
      await tx`update knowledge_conflicts set status = ${result.value.conflicting ? "open" : "none"}, summary = ${summary} where id = ${pair.id} and status = 'pending'`;
    });
  }
  return pairs.length > BATCH;
}
