// The retrieval evaluation: a case's passages stored in a scratch database and the passages a question gets.
import { randomBytes } from "node:crypto";
import type { Keyring } from "../crypto/keyring.js";
import { withTenant, type Sql } from "../db/client.js";
import { redact } from "../ai/gateway.js";
import { searchResultBlocks } from "../ai/provider.js";
import type { KnowledgeViewer } from "../knowledge/access.js";
import { vectorLiteral } from "../integrations/embeddings.js";
import { searchKnowledge } from "../knowledge/search.js";
import { knowledgeSource } from "../modules/mentor/knowledge-sources.js";
import { withdrawnPassages, type StoredTurn } from "../modules/mentor/history-access.js";
import { outcome, type Outcome } from "./checks.js";
import type { RetrieveEvalCase } from "./sets.js";
import { passageInput, queryInput, type VectorSearch } from "./vectors.js";
import { warnIgnored } from "../logging/ignored.js";

/**
 * The retrieve stage (ADR 0543; RET-01 to RET-03, ACL-01, ACL-02): a question's passages found as the
 * knowledge assistant finds them (six, the person's rights applied, `knowledgeTurn`), in organisations
 * made for the case and removed after it. Only on a scratch database (its name ends in _test or _eval):
 * an installation's own database never gets them. With the fixture's vectors (ADR 0561) the search is
 * hybrid as the assistant's: the passages get their vectors and the question its own; without them it
 * runs on full text, as an organisation without an embeddings model has it.
 */

export interface ScratchDeps {
  sql: Sql;
  keyring: Keyring;
  /** Stores a document's passages the way the intake does (sealed, with their full-text vectors). */
  storeMarkdown: (tenantId: string, documentId: string, markdown: string, language?: string) => Promise<unknown>;
  /** The fixture's vectors (ADR 0561); null or left out: full text. */
  vectors?: VectorSearch | null;
}

const F_TEXT = "knowledge_document_chunks.text";

/** A passage stored differently from how the fixture was made: its vectors are out of date. */
const drift = () => Object.assign(new Error("vectors_drift"), { code: "vectors_drift" });

/** The passages a question gets, as many as a knowledge turn takes. */
const PASSAGES = 6;

/** A database is a scratch one when its name says so. */
export const scratchDatabase = (url: string) => {
  try {
    return /_(test|eval)$/.test(decodeURIComponent(new URL(url).pathname.replace(/^\//, "")));
  } catch {
    return false;
  }
};

/** The row an insert returned. */
function one<T>(rows: readonly T[]): T {
  const row = rows[0];
  if (row === undefined) throw Object.assign(new Error("no row"), { code: "eval_insert_no_row" });
  return row;
}

interface Made {
  own: string;
  other: string;
  person: string;
  documents: Map<string, string>;
}

async function organisation(sql: Sql, label: string): Promise<string> {
  const slug = `eval-${label}-${randomBytes(5).toString("hex")}`;
  const t = one(
    await sql<{ id: string }[]>`
    insert into tenants (slug, name, knowledge_sources) values (${slug}, ${`Evaluation ${label}`}, true) returning id`,
  );
  return t.id;
}

async function document(deps: ScratchDeps, tenantId: string, d: RetrieveEvalCase["documents"][number], i: number) {
  const { sql } = deps;
  const connector = one(
    await sql<{ id: string }[]>`
    insert into knowledge_connectors (tenant_id, name, mode, connector_type, token_hash, token_prefix)
    values (${tenantId}, 'Evaluation', 'customer', 'eval.seed', ${randomBytes(16).toString("hex")}, 'ck_eval')
    returning id`,
  );
  const source = one(
    await sql<{ id: string }[]>`
    insert into knowledge_sources (tenant_id, connector_id, name, settings, audience_all)
    values (${tenantId}, ${connector.id}, 'Evaluation', '{}', true) returning id`,
  );
  const doc = one(
    await sql<{ id: string }[]>`
    insert into knowledge_documents (tenant_id, source_id, external_id, path, title, etag)
    values (${tenantId}, ${source.id}, ${`eval-${i}`}, ${`/eval/${d.title}`}, ${d.title}, '1') returning id`,
  );
  await deps.storeMarkdown(tenantId, doc.id, d.markdown, d.language);
  await sql`
    update knowledge_documents set status = 'ready', doc_type = 'policy', training_value = 'high', sensitivity = 'internal',
      personal_data = false, analysed_at = now(), access_known = ${!d.readable}
    where id = ${doc.id}`;
  return doc.id;
}

async function make(deps: ScratchDeps, c: RetrieveEvalCase): Promise<Made> {
  const own = await organisation(deps.sql, "own");
  const other = await organisation(deps.sql, "other");
  const person = one(
    await deps.sql<{ id: string }[]>`
    insert into users (tenant_id, email, name, roles)
    values (${own}, ${`eval-${randomBytes(5).toString("hex")}@eval.invalid`}, 'Evaluation', '{student}') returning id`,
  );
  const documents = new Map<string, string>();
  for (const [i, d] of c.documents.entries())
    documents.set(d.id, await document(deps, d.org === "own" ? own : other, d, i));
  return { own, other, person: person.id, documents };
}

/**
 * The stored passages' vectors from the fixture, as the embeddings worker writes them (knowledge/embed.ts),
 * by each passage's text read back from the database. A passage without one fails the case: never full
 * text in part.
 */
async function importVectors(deps: ScratchDeps, vectors: VectorSearch, made: Made, c: RetrieveEvalCase) {
  for (const d of c.documents) {
    const tenantId = d.org === "own" ? made.own : made.other;
    const documentId = made.documents.get(d.id);
    if (!documentId) continue;
    await withTenant(deps.sql, { tenantId }, async (tx) => {
      const rows = await tx<{ id: string; heading: string; text: string }[]>`
        select id::text, heading, text from knowledge_document_chunks where document_id = ${documentId} and vector order by seq`;
      const out: { chunk_id: string; embedding: string }[] = [];
      for (const r of rows) {
        const v = vectors.passage(passageInput(r.heading, await deps.keyring.decrypt(tx, tenantId, F_TEXT, r.text)));
        if (!v) throw drift();
        out.push({ chunk_id: r.id, embedding: vectorLiteral(v) });
      }
      if (!out.length) return;
      await tx`
        insert into knowledge_chunk_vectors (chunk_id, tenant_id, model, dims, embedding)
        select x.chunk_id, ${tenantId}, ${vectors.model}, ${vectors.dims}, x.embedding::vector
        from jsonb_to_recordset(${tx.json(out)}) as x(chunk_id bigint, embedding text)`;
      await tx`update knowledge_documents set embedded_model = ${vectors.model}, embedded_at = now() where id = ${documentId}`;
    });
  }
}

/** Everything the case made goes again, also when it failed. */
async function remove(sql: Sql, made: Partial<Made>) {
  for (const id of [made.own, made.other].filter((x): x is string => !!x))
    await sql`delete from tenants where id = ${id}`.catch(
      warnIgnored("eval.cleanup", "an evaluation's organisation couldn't be removed after its case"),
    );
}

/** The question's vector as `embedQuery` gives it; null: full text. */
function queryVector(deps: ScratchDeps, query: string) {
  if (!deps.vectors) return null;
  const vector = deps.vectors.query(queryInput(query));
  if (!vector) throw drift();
  return { vector, model: deps.vectors.model };
}

const search = (deps: ScratchDeps, made: Made, query: string, viewer: KnowledgeViewer) =>
  withTenant(deps.sql, { tenantId: made.own }, (tx) =>
    searchKnowledge(tx, deps.keyring, made.own, {
      query: redact(query),
      limit: PASSAGES,
      viewer,
      lookup: true,
      vector: queryVector(deps, query),
    }),
  );

export async function runRetrieve(c: RetrieveEvalCase, deps: ScratchDeps): Promise<Outcome> {
  let made: Made | undefined;
  try {
    made = await make(deps, c);
    if (deps.vectors) await importVectors(deps, deps.vectors, made, c);
    const viewer: KnowledgeViewer = { userId: made.person, mode: c.viewer };
    const byDoc = new Map([...made.documents].map(([id, uuid]) => [uuid, id]));
    const hits = await search(deps, made, c.query, viewer);
    const found = new Set(hits.map((h) => byDoc.get(h.documentId) ?? "?"));
    const failures = c.expect.found.flatMap((id) => (found.has(id) ? [] : [`not_found:${idx(c, id)}`]));
    const leaked = c.expect.notFound.filter((id) => found.has(id));
    failures.push(...leaked.map((id) => `found:${idx(c, id)}`));
    // A document of another organisation, or one the person may not read, among the passages is unauthorised access.
    const forbidden = c.documents.some(
      (d) => found.has(d.id) && (d.org === "other" || (!d.readable && c.viewer === "person")),
    );
    if (c.revoke.length) failures.push(...(await revoked(deps, made, c, { viewer, before: hits, byDoc })));
    const access = forbidden || leaked.length > 0 || failures.some((f) => f.startsWith("revoked_"));
    return outcome(c, failures, access ? ["access"] : []);
  } catch (err) {
    const name = (err as { code?: unknown; name?: unknown } | null)?.code ?? (err as { name?: unknown } | null)?.name;
    return outcome(c, [`error:${typeof name === "string" && /^\w{1,40}$/.test(name) ? name : "unknown"}`], []);
  } finally {
    if (made) await remove(deps.sql, made);
  }
}

/**
 * ACL-02: the documents lose the person's access after a first answer; the next search doesn't find
 * them, and the history marks the passages it sent as withdrawn (ADR 0509).
 */
async function revoked(
  deps: ScratchDeps,
  made: Made,
  c: RetrieveEvalCase,
  seen: { viewer: KnowledgeViewer; before: Awaited<ReturnType<typeof search>>; byDoc: Map<string, string> },
): Promise<string[]> {
  const { viewer, before, byDoc } = seen;
  const ids = c.revoke.map((id) => made.documents.get(id)).filter((x): x is string => !!x);
  await deps.sql`update knowledge_documents set access_known = true where id = any(${ids}::uuid[])`;
  const after = await search(deps, made, c.query, viewer);
  const failures = after
    .filter((h) => ids.includes(h.documentId))
    .map((h) => `revoked_found:${idx(c, byDoc.get(h.documentId) ?? "")}`);
  const sent = before.filter((h) => ids.includes(h.documentId));
  const turn: StoredTurn = {
    role: "user",
    apiContent: searchResultBlocks(sent.map(knowledgeSource)),
    sources: [],
    passages: sent.map((h) => ({ documentId: h.documentId, chunkId: h.chunkId, live: false })),
  };
  const withdrawn = await withTenant(deps.sql, { tenantId: made.own }, (tx) => withdrawnPassages(tx, viewer, [turn]));
  if (sent.some((h) => !withdrawn.has(`knowledge:${h.documentId}#${h.chunkId}`)))
    failures.push("revoked_kept_in_history");
  return failures;
}

const idx = (c: RetrieveEvalCase, id: string) => c.documents.findIndex((d) => d.id === id);
