import type postgres from "postgres";
import { z } from "zod";
import type { AiGateway } from "../ai/gateway.js";
import { KNOWLEDGE_PEOPLE_SYSTEM, passagesBlock } from "../ai/prompts.js";
import type { LlmProvider } from "../ai/provider.js";
import type { Keyring } from "../crypto/keyring.js";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { textSearchConfig } from "../media/language.js";
import type { NameFinder } from "./names.js";
import { PeopleRemover, type Redactions } from "./people.js";

const F_TEXT = "knowledge_document_chunks.text";
/** How much text one people search reads, and how many searches one document gets at most. */
const BATCH_CHARS = 12_000;
const MAX_SEARCHES = 30;
/**
 * A document of at most this many batches is also read by the organisation's model when the local
 * finder found its names (ADR 0470): a second pair of eyes where it costs little. Larger ones rely on
 * the finder, unless only the model can tell which passages are of a special category.
 */
const SMALL_DOCUMENT = 3;

export const PeopleFound = z.object({
  names: z.array(z.string().max(120)).max(300),
  special: z.array(z.number().int()).max(200),
});

/** What the analysis says about people, as far as removing them goes. */
export interface PeopleFindings {
  people: "none" | "mentions" | "about_people";
  peopleCertain: boolean;
  specialCategories: boolean;
  sensitivity: "internal" | "confidential" | "personal";
  names: string[];
  personalColumns: string[];
  /** The document's language as the analysis read it: the finder picks its pipeline by it. */
  language?: string;
}

/**
 * What happens to a document's people (ADR 0466, 0491): a document about people is left out; one
 * that names people, or touches a special category, keeps its subject matter and loses the people,
 * whether the analysis is sure of its reading or not.
 */
export function peopleVerdict(a: PeopleFindings): { aboutPeople: boolean; remove: boolean } {
  const aboutPeople = a.people === "about_people" || a.sensitivity === "personal";
  return { aboutPeople, remove: !aboutPeople && (a.people === "mentions" || a.specialCategories) };
}

export interface PeopleRemoved {
  remover: PeopleRemover;
  counts: Redactions;
  /** Passages no search read, because the document is longer than the searches allowed: a person looks. */
  partial: boolean;
}

export interface Deps {
  sql: Sql;
  keyring: Keyring;
  gateway: AiGateway;
  /** The local name finder (ADR 0470): reads every passage, without budget. */
  names?: NameFinder | null;
  log?: { warn(obj: unknown, msg?: string): void };
}

/** Passages read and written per page: a document of any size never lies in memory whole (ADR 0472). */
const PAGE = 500;

interface Chunk {
  id: string;
  seq: number;
  heading: string;
  text: string;
}

/**
 * Finds the people in all of a document's passages and writes each passage without them (ADR
 * 0466, 0470, 0472), in two readings page by page: the first learns the names (the columns about
 * people, the local finder, the model's batches), the second replaces them. Runs outside the
 * analysis' transaction (it asks the model); the document stays unused until the analysis is
 * stored. `renew` keeps the analysis' lease while a long document is read.
 */
export async function removePeople(
  deps: Deps,
  provider: LlmProvider,
  doc: { id: string; tenantId: string; contentHash: string | null },
  a: PeopleFindings,
  opts: { renew?: () => Promise<void>; seed?: PeopleRemover } = {},
): Promise<PeopleRemoved> {
  const { renew = async () => {}, seed } = opts;
  // The names found before the analysis (ADR 0479) keep their numbers.
  const remover = seed ?? new PeopleRemover();
  remover.resetCounts();
  remover.addColumns(a.personalColumns);
  remover.learn(a.names);
  const batches = new Batches();
  let located = Boolean(deps.names);
  for await (const page of pages(deps, doc)) {
    for (const c of page) remover.learn(remover.columnValues(c.text));
    for (const c of page) batches.add(c);
    if (located) located = await findLocally(deps, { language: a.language ?? null, documentId: doc.id }, page, remover);
    await renew();
  }
  // The model reads when the finder didn't, for a small document, and where it must say which
  // passages are of a special category (the finder knows only names).
  const modelReads = !located || batches.count <= SMALL_DOCUMENT || a.specialCategories;
  const special = modelReads ? await searchWithModel(deps, provider, doc, batches.first, remover) : new Set<string>();
  const lang = textSearchConfig(a.language ?? "");
  for await (const page of pages(deps, doc)) {
    const cleaned = page.map((c) => ({
      id: c.id,
      heading: remover.text(c.heading),
      text: special.has(c.id) ? remover.dropPassage() : remover.text(c.text),
    }));
    const written = await withTenant(deps.sql, { tenantId: doc.tenantId }, (tx) =>
      writeRemoved(tx, deps.keyring, doc, cleaned, lang),
    );
    // New content came in meanwhile: it is analysed anew, this reading is over.
    if (!written) break;
    await renew();
  }
  // What the passages lost; cleaning the summary later doesn't count again.
  // Partial: passages the model didn't read, where only the model would have found what is in them.
  const partial = modelReads && batches.count > MAX_SEARCHES && (!located || a.specialCategories);
  return { remover, counts: { ...remover.counts }, partial };
}

/** A document's passages in pages of PAGE, in order, unsealed. */
export async function* pages(deps: Deps, doc: { id: string; tenantId: string }): AsyncGenerator<Chunk[]> {
  let after = -1;
  for (;;) {
    const page = await withTenant(deps.sql, { tenantId: doc.tenantId }, async (tx) => {
      const rows = await tx<Chunk[]>`
        select id::text, seq, heading, text from knowledge_document_chunks
        where document_id = ${doc.id} and seq > ${after} order by seq limit ${PAGE}
      `;
      for (const r of rows) r.text = await deps.keyring.decrypt(tx, doc.tenantId, F_TEXT, r.text);
      return rows;
    });
    if (!page.length) return;
    yield page;
    after = page.at(-1)!.seq;
    if (page.length < PAGE) return;
  }
}

/** The model's batches of about BATCH_CHARS, a long passage alone; only the first MAX_SEARCHES are kept. */
class Batches {
  readonly first: Chunk[][] = [];
  count = 0;
  private current: Chunk[] = [];
  private size = 0;

  add(c: Chunk): void {
    const n = c.heading.length + c.text.length + 1;
    if (this.current.length && this.size + n > BATCH_CHARS) {
      this.current = [];
      this.size = 0;
    }
    if (!this.current.length) {
      this.count++;
      if (this.first.length < MAX_SEARCHES) this.first.push(this.current);
    }
    // Past the batches the model reads, passages are only counted.
    if (this.count <= MAX_SEARCHES) this.current.push(c);
    this.size += n;
  }
}

/** A local hit that reads like a name: a capital first, letters, no digits or markup. */
const NAME_LIKE = /^\p{Lu}[\p{L}'’.-]*(?:\s+[\p{L}'’.-]+){0,4}$/u;

/** The names the local finder sees in every passage, learnt by the remover; false when it failed. */
export async function findLocally(
  deps: Deps,
  { language, documentId }: { language: string | null; documentId: string },
  chunks: { heading: string; text: string }[],
  remover: PeopleRemover,
): Promise<boolean> {
  try {
    const found = await deps.names!.find(
      language,
      chunks.map((c) => `${c.heading}\n${c.text}`),
    );
    remover.learn(found.flat().filter((n) => NAME_LIKE.test(n.trim())));
    return true;
  } catch (err) {
    deps.log?.warn(
      { err, documentId, step: "name_finder", passages: chunks.length },
      "knowledge: the name finder didn't answer; the organisation's model searches alone",
    );
    return false;
  }
}

/** The organisation's model reads the batches (at most MAX_SEARCHES): names, and the passages of a special category. */
async function searchWithModel(
  deps: Deps,
  provider: LlmProvider,
  doc: { id: string; tenantId: string },
  batches: Chunk[][],
  remover: PeopleRemover,
): Promise<Set<string>> {
  const { gateway } = deps;
  const special = new Set<string>();
  for (const batch of batches.slice(0, MAX_SEARCHES)) {
    await gateway.admitTenant(doc.tenantId);
    const started = Date.now();
    const result = await provider.generateJson({
      feature: "knowledge_people",
      system: KNOWLEDGE_PEOPLE_SYSTEM,
      prompt: passagesBlock(batch.map((c) => `${c.heading}\n${c.text}`)),
      sources: [],
      schema: PeopleFound,
    });
    await gateway.record({
      tenantId: doc.tenantId,
      userId: null,
      feature: "knowledge_people",
      provider: provider.name,
      model: result.model,
      usage: result.usage,
      latencyMs: Date.now() - started,
      stopReason: result.stopReason,
      servedBy: result.servedBy,
    });
    remover.learn(result.value.names);
    for (const n of result.value.special) {
      const hit = batch[n - 1];
      if (hit) special.add(hit.id);
    }
  }
  return special;
}

/**
 * Writes passages without their people, sealed, with their full-text vector from the new text;
 * false (and nothing written) when the document's content changed since it was analysed.
 */
export async function writeRemoved(
  tx: Tx,
  keyring: Keyring,
  doc: { id: string; tenantId: string; contentHash: string | null },
  chunks: { id: string; heading: string; text: string }[],
  lang: string,
): Promise<boolean> {
  const [current] = await tx<{ contentHash: string | null }[]>`
    select content_hash from knowledge_documents where id = ${doc.id}
  `;
  if (!current || current.contentHash !== doc.contentHash) return false;
  const rows = [];
  for (const c of chunks)
    rows.push({
      id: c.id,
      heading: c.heading,
      sealed: await keyring.encrypt(tx, doc.tenantId, F_TEXT, c.text),
      plain: `${c.heading} ${c.text}`,
    });
  for (let i = 0; i < rows.length; i += 200) {
    await tx`
      update knowledge_document_chunks k set heading = x.heading, text = x.sealed, lang = ${lang}::regconfig,
        tsv = to_tsvector(${lang}::regconfig, x.plain)
      from jsonb_to_recordset(${tx.json(rows.slice(i, i + 200) as unknown as postgres.JSONValue)}) as x(id bigint, heading text, sealed text, plain text)
      where k.id = x.id
    `;
  }
  return true;
}
