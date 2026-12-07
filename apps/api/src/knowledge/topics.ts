// Classifies documents and checks conflicts in each organisation’s knowledge base.
import type postgres from "postgres";
import { z } from "zod";
import { redact, type AiGateway } from "../ai/gateway.js";
import { KNOWLEDGE_CLASSIFY_SYSTEM, KNOWLEDGE_TAXONOMY_SYSTEM } from "../ai/prompts.js";
import { RefusalError } from "../ai/provider.js";
import type { Keyring } from "../crypto/keyring.js";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { enqueueJob } from "./job-queue.js";
import { checkConflicts } from "./compare.js";
import { HttpError } from "../errors.js";
import { nextTenantDay } from "../time/customer.js";
import { inRegionOf } from "../ai/region.js";

const F_SUMMARY = "knowledge_documents.summary";
const SAMPLE = 400;
const CLASSIFY_BATCH = 40;
const LEASE = "15 minutes";
const MAX_ATTEMPTS = 5;
/** Proposed topics stop growing here; the analysis then only uses existing ones. */
const MAX_PROPOSED_TOPICS = 200;

export const Taxonomy = z.object({
  topics: z
    .array(
      z.object({ name: z.string().max(80), description: z.string().max(400), parent: z.string().max(80).nullable() }),
    )
    .max(40),
});
export const Classification = z.object({
  documents: z
    .array(z.object({ id: z.string().max(64), topics: z.array(z.string().max(80)).max(3) }))
    .max(CLASSIFY_BATCH),
});

/** "Reisekosten & Spesen" → "reisekosten-spesen": topics become skills under such keys. */
export function skillKey(name: string): string {
  const folded = name
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "");
  return (
    folded
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "topic"
  );
}

const clean = (s: string) => redact(s).replace(/[<>]/g, " ");

/** Topic names compare without case and extra spaces. */
export const topicKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** Links a document to topics by name, proposing those the organisation doesn't have yet. */
export async function linkTopics(tx: Tx, tenantId: string, documentId: string, names: string[]): Promise<void> {
  await tx`delete from knowledge_document_topics where document_id = ${documentId}`;
  const wanted = [...new Map(names.map((n) => [topicKey(n), n.trim().replace(/\s+/g, " ")])).entries()].filter(
    ([k]) => k.length > 1,
  );
  if (!wanted.length) return;
  const existing = await tx<
    { id: string; key: string }[]
  >`select id, lower(name) as key from knowledge_topics where lower(name) = any(${wanted.map(([k]) => k)})`;
  const ids = new Map(existing.map((t) => [t.key, t.id]));
  const [count] = await tx<
    { proposed: number }[]
  >`select count(*)::int as proposed from knowledge_topics where status = 'proposed'`;
  let room = MAX_PROPOSED_TOPICS - count!.proposed;
  for (const [key, name] of wanted) {
    if (!ids.has(key) && room > 0) {
      const [t] = await tx<{ id: string }[]>`
        insert into knowledge_topics (tenant_id, name) values (${tenantId}, ${name})
        on conflict (tenant_id, lower(name)) do update set updated_at = now() returning id
      `;
      ids.set(key, t!.id);
      room--;
    }
    const id = ids.get(key);
    if (id)
      await tx`insert into knowledge_document_topics (tenant_id, document_id, topic_id) values (${tenantId}, ${documentId}, ${id}) on conflict do nothing`;
  }
}

/**
 * Confirms topics: each becomes (or joins) a skill, so lessons and adaptive learning use it, and
 * documents are then filed under the confirmed structure again.
 */
export async function confirmTopics(tx: Tx, tenantId: string, ids: string[] | null, actorId: string): Promise<number> {
  const topics = await tx<{ id: string; name: string }[]>`
    select id, name from knowledge_topics where status = 'proposed' ${ids ? tx`and id = any(${ids})` : tx``}
  `;
  for (const t of topics) {
    const [skill] = await tx<{ id: string }[]>`
      insert into skills (tenant_id, key, name) values (${tenantId}, ${skillKey(t.name)}, ${t.name})
      on conflict (tenant_id, key) do update set name = excluded.name returning id
    `;
    await tx`update knowledge_topics set status = 'confirmed', skill_id = ${skill!.id}, updated_at = now() where id = ${t.id}`;
  }
  if (topics.length) await enqueueJob(tx, tenantId, "classify", actorId);
  return topics.length;
}

interface Job {
  id: string;
  tenantId: string;
  kind: "taxonomy" | "classify" | "conflicts";
  attempts: number;
  state: { after?: string };
}

interface Logger {
  error(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
}

/** Organisation-wide work on knowledge: proposing the topic structure and filing documents under it. */
export class KnowledgeJobRunner {
  private running = false;
  private loops: Promise<void>[] = [];

  constructor(
    private readonly deps: { sql: Sql; keyring: Keyring; gateway: AiGateway; log: Logger; pollMs?: number },
  ) {}

  /** Processes a due item globally or within the given organisation. */
  async processNext(tenantId?: string): Promise<boolean> {
    const job = await this.claim(tenantId);
    if (!job) return false;
    await inRegionOf(this.deps.sql, job.tenantId, () => this.run(job));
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
            this.deps.log.error({ err }, "knowledge job worker error");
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

  private async claim(tenantId?: string): Promise<Job | null> {
    const [job] = await this.deps.sql<Job[]>`
      update knowledge_jobs set status = 'running', attempts = attempts + 1, locked_until = now() + ${LEASE}::interval, updated_at = now()
      where id = (
        select j.id from knowledge_jobs j join tenants t on t.id = j.tenant_id
        where t.knowledge_sources and ((j.status = 'queued' and j.run_after <= now()) or (j.status = 'running' and j.locked_until < now()))
          ${tenantId === undefined ? this.deps.sql`` : this.deps.sql`and j.tenant_id = ${tenantId}`}
        order by j.run_after limit 1 for update of j skip locked
      )
      returning id, tenant_id, kind, attempts, state
    `;
    return job ?? null;
  }

  private async run(job: Job): Promise<void> {
    const { sql, log } = this.deps;
    const ctx = { tenantId: job.tenantId };
    try {
      const done =
        job.kind === "taxonomy"
          ? await this.taxonomy(job)
          : job.kind === "classify"
            ? await this.classify(job)
            : await this.conflicts(job);
      if (done)
        await withTenant(
          sql,
          ctx,
          (tx) =>
            tx`update knowledge_jobs set status = 'done', error = null, locked_until = null, updated_at = now() where id = ${job.id}`,
        );
    } catch (err) {
      if (err instanceof HttpError && err.code === "budget_exhausted") {
        // The organisation's budget starts again with its next day (ADR 0535, stage 2).
        const tomorrow = await nextTenantDay(sql, ctx.tenantId);
        await withTenant(
          sql,
          ctx,
          (tx) => tx`
          update knowledge_jobs set status = 'queued', attempts = greatest(attempts - 1, 0), locked_until = null,
            run_after = ${tomorrow}, updated_at = now()
          where id = ${job.id}
        `,
        );
        return;
      }
      // No language model connected: wait for one without counting it as an attempt, and say why.
      if (err instanceof HttpError && err.code === "ai_not_connected") {
        await withTenant(
          sql,
          ctx,
          (tx) => tx`
          update knowledge_jobs set status = 'queued', attempts = greatest(attempts - 1, 0), locked_until = null, error = ${err.message},
            run_after = now() + interval '15 minutes', updated_at = now()
          where id = ${job.id}
        `,
        );
        return;
      }
      const final = err instanceof RefusalError || job.attempts >= MAX_ATTEMPTS;
      log.warn(
        { err, jobId: job.id },
        final ? "knowledge job failed for good" : "knowledge job failed; trying again later",
      );
      await withTenant(sql, ctx, (tx) =>
        final
          ? tx`update knowledge_jobs set status = 'failed', error = ${err instanceof Error ? err.message.slice(0, 500) : String(err)}, locked_until = null, updated_at = now() where id = ${job.id}`
          : tx`update knowledge_jobs set status = 'queued', locked_until = null, run_after = now() + make_interval(secs => ${Math.min(1800, 60 * 2 ** job.attempts)}), updated_at = now() where id = ${job.id}`,
      );
    }
  }

  private async ask<T>(
    job: Job,
    feature: "knowledge_taxonomy" | "knowledge_classify",
    system: string,
    prompt: string,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const { gateway } = this.deps;
    const provider = await gateway.providerFor(job.tenantId, "chat.knowledge");
    await gateway.admitTenant(job.tenantId);
    const started = Date.now();
    const result = await provider.generateJson({ feature, system, prompt, sources: [], schema });
    await gateway.record({
      tenantId: job.tenantId,
      userId: null,
      feature,
      provider: provider.name,
      model: result.model,
      usage: result.usage,
      latencyMs: Date.now() - started,
      stopReason: result.stopReason,
      servedBy: result.servedBy,
    });
    return result.value;
  }

  /** Compares pending pairs of related documents for contradictions, a batch at a time. */
  private async conflicts(job: Job): Promise<boolean> {
    const more = await checkConflicts(this.deps, job.tenantId);
    if (!more) return true;
    await withTenant(
      this.deps.sql,
      { tenantId: job.tenantId },
      (tx) => tx`
      update knowledge_jobs set status = 'queued', attempts = 0, locked_until = null, run_after = now(), updated_at = now() where id = ${job.id}
    `,
    );
    return false;
  }

  /** Proposes a structure from a sample of summaries; existing topics keep their place. */
  private async taxonomy(job: Job): Promise<boolean> {
    const { sql, keyring } = this.deps;
    const sample = await withTenant(sql, { tenantId: job.tenantId }, async (tx) => {
      // Spread over the sources: each source's documents in turn.
      const rows = await tx<{ title: string; docType: string | null; summary: string }[]>`
        select title, doc_type, summary from (
          select d.*, row_number() over (partition by d.source_id order by d.training_value = 'high' desc, d.updated_at desc) as n
          from knowledge_documents d where d.summary is not null and d.status in ('ready', 'review')
        ) d order by n, source_id limit ${SAMPLE}
      `;
      const out: string[] = [];
      for (const r of rows)
        out.push(
          `- [${r.docType ?? "other"}] ${clean(r.title)}: ${clean(await keyring.decryptOr(tx, job.tenantId, F_SUMMARY, r.summary, ""))}`,
        );
      return out;
    });
    if (!sample.length) return true;
    const proposal = await this.ask(
      job,
      "knowledge_taxonomy",
      KNOWLEDGE_TAXONOMY_SYSTEM,
      `<documents>\n${sample.join("\n")}\n</documents>`,
      Taxonomy,
    );
    await withTenant(sql, { tenantId: job.tenantId }, async (tx) => {
      const ids = new Map<string, string>();
      for (const t of proposal.topics) {
        const name = t.name.trim().replace(/\s+/g, " ");
        if (topicKey(name).length < 2) continue;
        const [row] = await tx<{ id: string }[]>`
          insert into knowledge_topics (tenant_id, name, description) values (${job.tenantId}, ${name}, ${t.description})
          on conflict (tenant_id, lower(name)) do update set description = case when knowledge_topics.description = '' then excluded.description else knowledge_topics.description end, updated_at = now()
          returning id
        `;
        ids.set(topicKey(name), row!.id);
      }
      for (const t of proposal.topics) {
        const id = ids.get(topicKey(t.name));
        const parent = t.parent ? ids.get(topicKey(t.parent)) : undefined;
        // Only proposals get a parent here: a confirmed structure is the administrators'.
        if (id && parent && parent !== id)
          await tx`update knowledge_topics set parent_id = ${parent} where id = ${id} and status = 'proposed'`;
      }
    });
    return true;
  }

  /** Files documents under the confirmed topics, a batch at a time, resuming where it stopped. */
  private async classify(job: Job): Promise<boolean> {
    const { sql, keyring } = this.deps;
    const batch = await withTenant(sql, { tenantId: job.tenantId }, async (tx) => {
      const topics = await tx<
        { name: string }[]
      >`select name from knowledge_topics where status = 'confirmed' order by name`;
      const docs = await tx<{ id: string; title: string; summary: string }[]>`
        select id, title, summary from knowledge_documents
        where summary is not null and status in ('ready', 'review') and id::text > ${job.state.after ?? ""}
        order by id::text limit ${CLASSIFY_BATCH}
      `;
      const lines: string[] = [];
      for (const d of docs)
        lines.push(
          `${d.id}: ${clean(d.title)} — ${clean(await keyring.decryptOr(tx, job.tenantId, F_SUMMARY, d.summary, ""))}`,
        );
      return { topics: topics.map((t) => t.name), docs, lines };
    });
    if (!batch.docs.length || !batch.topics.length) return true;
    const result = await this.ask(
      job,
      "knowledge_classify",
      KNOWLEDGE_CLASSIFY_SYSTEM,
      `<topics>\n${batch.topics.map(clean).join("\n")}\n</topics>\n\n<documents>\n${batch.lines.join("\n")}\n</documents>`,
      Classification,
    );
    const allowed = new Set(batch.topics.map(topicKey));
    const byId = new Map(result.documents.map((d) => [d.id, d.topics.filter((t) => allowed.has(topicKey(t)))]));
    await withTenant(sql, { tenantId: job.tenantId }, async (tx) => {
      for (const d of batch.docs) await linkTopics(tx, job.tenantId, d.id, byId.get(d.id) ?? []);
      await tx`
        update knowledge_jobs set state = ${tx.json({ after: batch.docs.at(-1)!.id } as postgres.JSONValue)}, status = 'queued', attempts = 0,
          locked_until = null, run_after = now(), updated_at = now()
        where id = ${job.id}
      `;
    });
    // More may follow: the job runs again from where this batch ended.
    return false;
  }
}
