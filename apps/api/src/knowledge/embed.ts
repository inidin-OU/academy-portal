// Embeds knowledge documents so their organisation can find them by meaning.
import type postgres from "postgres";
import type { AiGateway } from "../ai/gateway.js";
import type { Keyring } from "../crypto/keyring.js";
import { withTenant, type Sql } from "../db/client.js";
import { HttpError } from "../errors.js";
import { nextTenantDay } from "../time/customer.js";
import { normalise, vectorLiteral, type EmbeddingsResolver } from "../integrations/embeddings.js";
import { ProviderError } from "../integrations/http.js";
import type { VectorStore } from "./vectors.js";

const F_TEXT = "knowledge_document_chunks.text";
const LEASE = "10 minutes";
/** Characters of one passage sent for embedding (headings plus text; passages are ~900). The evaluation embeds the same. */
export const EMBED_PASSAGE_CHARS = 4000;
/** Passages embedded per request and per transaction. */
const PAGE = 256;

interface Logger {
  error(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
}

interface Claimed {
  id: string;
  tenantId: string;
}

/**
 * Embeds the passages of analysed documents with the organisation's own embeddings model (ADR 0017),
 * and keeps a document vector (the mean of its passages) for near-duplicates and contradictions. A
 * new model, or new content, means embedding again. Nothing happens without pgvector or without an
 * organisation's embeddings settings.
 */
export class KnowledgeEmbedder {
  private running = false;
  private loops: Promise<void>[] = [];

  constructor(
    private readonly deps: {
      sql: Sql;
      keyring: Keyring;
      gateway: AiGateway;
      vectors: VectorStore;
      embeddings: EmbeddingsResolver;
      log: Logger;
      pollMs?: number;
      /** Called after a document got its vectors (near-duplicates, contradictions). */
      onEmbedded?: (tenantId: string, documentId: string) => Promise<void>;
    },
  ) {}

  /** Processes a due item globally or within the given organisation. */
  async processNext(tenantId?: string): Promise<boolean> {
    if (!(await this.deps.vectors.available())) return false;
    const doc = await this.claim(tenantId);
    if (!doc) return false;
    await this.run(doc);
    return true;
  }

  start(): void {
    this.running = true;
    this.loops.push(
      (async () => {
        while (this.running) {
          let worked = false;
          try {
            worked = await this.processNext();
          } catch (err) {
            this.deps.log.error({ err }, "knowledge embedding worker error");
          }
          if (!worked && this.running) await new Promise((r) => setTimeout(r, this.deps.pollMs ?? 5000));
        }
      })(),
    );
  }

  async stop(): Promise<void> {
    this.running = false;
    await Promise.all(this.loops);
    this.loops = [];
  }

  private async claim(tenantId?: string): Promise<Claimed | null> {
    // Runs as the table owner across organisations: those with the feature and embeddings set up.
    const [doc] = await this.deps.sql<Claimed[]>`
      update knowledge_documents set embed_locked_until = now() + ${LEASE}::interval
      where id = (
        select d.id from knowledge_documents d
        join tenants t on t.id = d.tenant_id and t.knowledge_sources
        join lateral (
          select m.model from ai_task_routes r join ai_models m on m.connection_id = r.connection_id and m.role = 'embeddings'
          where r.tenant_id = d.tenant_id and r.purpose = 'embeddings' order by r.position limit 1
        ) e on true
        where d.status in ('ready', 'review')
          ${tenantId === undefined ? this.deps.sql`` : this.deps.sql`and d.tenant_id = ${tenantId}`}
          and d.embedded_model is distinct from e.model
          and (d.embed_locked_until is null or d.embed_locked_until < now())
          and exists (select 1 from knowledge_document_chunks c where c.document_id = d.id and c.vector)
        order by d.updated_at limit 1 for update of d skip locked
      )
      returning id, tenant_id
    `;
    return doc ?? null;
  }

  private async run(doc: Claimed): Promise<void> {
    const { sql, keyring, gateway, embeddings, log } = this.deps;
    const ctx = { tenantId: doc.tenantId };
    try {
      const client = await embeddings.forTenant(doc.tenantId);
      if (!client) return;
      await gateway.admitTenant(doc.tenantId);
      // Page by page: a document of any size is never loaded whole, and each page is one short transaction (ADR 0472).
      await withTenant(
        sql,
        ctx,
        (tx) =>
          tx`delete from knowledge_chunk_vectors where chunk_id in (select id from knowledge_document_chunks where document_id = ${doc.id})`,
      );
      const started = Date.now();
      let tokens = 0;
      let sum: number[] | null = null;
      let count = 0;
      let after = -1;
      for (;;) {
        const page = await withTenant(sql, ctx, async (tx) => {
          const rows = await tx<{ id: string; seq: number; heading: string; text: string }[]>`
            select id, seq, heading, text from knowledge_document_chunks
            where document_id = ${doc.id} and vector and seq > ${after} order by seq limit ${PAGE}
          `;
          const out: { id: string; seq: number; text: string }[] = [];
          for (const r of rows)
            out.push({
              id: r.id,
              seq: r.seq,
              text: `${r.heading}\n${await keyring.decrypt(tx, doc.tenantId, F_TEXT, r.text)}`.slice(
                0,
                EMBED_PASSAGE_CHARS,
              ),
            });
          return out;
        });
        if (!page.length) break;
        const embedded = await client.embed(page.map((c) => c.text));
        tokens += embedded.tokens;
        const dims = embedded.vectors[0]!.length;
        sum ??= Array.from({ length: dims }, () => 0);
        for (const v of embedded.vectors) for (let i = 0; i < dims; i++) sum[i]! += v[i] ?? 0;
        count += embedded.vectors.length;
        const rows = page.map((c, i) => ({ chunk_id: c.id, embedding: vectorLiteral(embedded.vectors[i]!) }));
        await withTenant(sql, ctx, async (tx) => {
          for (let i = 0; i < rows.length; i += 100) {
            await tx`
              insert into knowledge_chunk_vectors (chunk_id, tenant_id, model, dims, embedding)
              select x.chunk_id, ${doc.tenantId}, ${client.model}, ${dims}, x.embedding::vector
              from jsonb_to_recordset(${tx.json(rows.slice(i, i + 100) as unknown as postgres.JSONValue)}) as x(chunk_id bigint, embedding text)
            `;
          }
          await tx`update knowledge_documents set embed_locked_until = now() + ${LEASE}::interval where id = ${doc.id}`;
        });
        after = page.at(-1)!.seq;
        if (page.length < PAGE) break;
      }
      if (!sum || !count) return;
      const mean = normalise(sum.map((x) => x / count));
      const dims = mean.length;
      await withTenant(sql, ctx, async (tx) => {
        await tx`
          insert into knowledge_document_vectors (document_id, tenant_id, model, dims, embedding)
          values (${doc.id}, ${doc.tenantId}, ${client.model}, ${dims}, ${vectorLiteral(mean)}::vector)
          on conflict (document_id) do update set model = excluded.model, dims = excluded.dims, embedding = excluded.embedding
        `;
        await tx`update knowledge_documents set embedded_model = ${client.model}, embedded_at = now(), embed_locked_until = null where id = ${doc.id}`;
      });
      await gateway.record({
        tenantId: doc.tenantId,
        userId: null,
        feature: "knowledge_embedding",
        provider: `embeddings:${client.host}`,
        model: client.model,
        usage: { inputTokens: tokens, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
        latencyMs: Date.now() - started,
        stopReason: null,
        servedBy: client.servedBy,
      });
      await this.deps
        .onEmbedded?.(doc.tenantId, doc.id)
        .catch((err) => log.warn({ err, documentId: doc.id }, "knowledge: comparing a document failed"));
    } catch (err) {
      // Over budget: wait for the organisation's tomorrow (ADR 0535, stage 2). A refused key: wait a day for the
      // settings to change. Else retry soon.
      const wait =
        err instanceof HttpError && err.code === "budget_exhausted"
          ? await nextTenantDay(sql, doc.tenantId)
          : new Date(Date.now() + (err instanceof ProviderError && !err.transient ? 86_400_000 : 600_000));
      if (!(err instanceof HttpError)) log.warn({ err, documentId: doc.id }, "knowledge: embedding a document failed");
      await withTenant(
        sql,
        ctx,
        (tx) => tx`update knowledge_documents set embed_locked_until = ${wait} where id = ${doc.id}`,
      );
    }
  }
}
