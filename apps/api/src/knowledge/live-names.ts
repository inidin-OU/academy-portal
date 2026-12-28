// Names of documents searched only (ADR 0495): read live from their source for a hit and never kept.
import { randomUUID } from "node:crypto";
import type { Redis } from "ioredis";
import type { KnowledgeSearchHit } from "@academy/contracts";
import { audit } from "../compliance/audit.js";
import { withTenant, type Sql } from "../db/client.js";
import { fetchKeys } from "../modules/knowledge/connector-api.js";
import type { KnowledgeIntake } from "./intake.js";
import type { ConnectorRelay } from "./relay.js";
import { debugIgnored } from "../logging/ignored.js";

/**
 * The names of documents searched only (ADR 0495), read live from their source for a hit: the
 * portal keeps their passages without people (ADR 0466, 0494); a hit shows the passage as the source
 * has it, to people who may read the original there. Nothing with the names is kept: the original
 * is fetched through the connector, read once through the intake's checks (malware scanner, file
 * type, reader) and deleted, and each passage's lines are matched in it.
 */
export interface LiveNamesDeps {
  sql: Sql;
  redis: Redis;
  relay: ConnectorRelay;
  intake: Pick<KnowledgeIntake, "readPlatformFile">;
}

/** At most this many documents are read live for one search or question: the others keep their names removed. */
const MAX_DOCUMENTS = 3;
const FETCH_MS = 30_000;
/** What the removal of people writes in a passage's place (ADR 0466). */
const PLACEHOLDER = /\[(?:Person \d+|email|phone|iban|login)\]/;
const PLACEHOLDERS = new RegExp(PLACEHOLDER.source, "g");

/** A line as it is compared: table cells without their padding, runs of spaces as one. */
const norm = (line: string) =>
  line
    .replace(/\s*\|\s*/g, "|")
    .replace(/\s+/g, " ")
    .trim();
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A passage with its names back: each line that holds a placeholder is looked for in the original,
 * the placeholders standing for any short text, and taken from there. A line not found (rows the
 * splitter wrote as labelled lines, a source changed since) keeps its placeholders.
 */
export function restoreNames(passage: string, original: string): string {
  const lines = original.split("\n").map(norm);
  const used = new Set<number>();
  return passage
    .split("\n")
    .map((line) => {
      if (!PLACEHOLDER.test(line)) return line;
      const pattern = new RegExp(`^${norm(line).split(PLACEHOLDERS).map(escape).join("(.{1,160}?)")}$`, "u");
      const at = lines.findIndex((l, i) => !used.has(i) && pattern.test(l));
      if (at < 0) return line;
      used.add(at);
      return lines[at]!;
    })
    .join("\n");
}

interface SearchOnlyDoc {
  id: string;
  accessKnown: boolean;
  /** The person may read it by the source's own permissions, whatever their role in the portal. */
  mayRead: boolean;
  externalId: string;
  sourceId: string;
  connectorId: string;
  forUploads: boolean;
  path: string;
  title: string;
}

/**
 * The hits with the names of documents searched only read live (`names: "live"`), or marked as
 * staying without them (`names: "hidden"`): when the source doesn't say who may read the document or
 * the person isn't among them (an administrator neither, unless the source lets them read it),
 * when it can't be fetched or read, or past the first documents of a search. Other hits are as they
 * were. Each document read is recorded for the person.
 */
export async function withLiveNames<T extends { documentId: string; text: string }>(
  deps: LiveNamesDeps,
  person: { tenantId: string; userId: string },
  hits: T[],
): Promise<(T & { names?: KnowledgeSearchHit["names"] })[]> {
  const ids = [...new Set(hits.map((h) => h.documentId))];
  if (!ids.length) return hits;
  const docs = await withTenant(
    deps.sql,
    { tenantId: person.tenantId },
    (tx) => tx<SearchOnlyDoc[]>`
      select d.id, d.access_known, knowledge_person_can_read(d.id, ${person.userId}) as may_read, d.external_id, d.source_id, s.connector_id, c.for_uploads, d.path, d.title
      from knowledge_documents d join knowledge_sources s on s.id = d.source_id join knowledge_connectors c on c.id = s.connector_id
      where d.id = any(${ids}::uuid[]) and d.handling = 'search_only'`,
  );
  if (!docs.length) return hits;
  // In the order of the hits: the best hits' documents are read first.
  const order = docs.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  const originals = new Map<string, string | null>();
  for (const doc of order.slice(0, MAX_DOCUMENTS))
    originals.set(doc.id, doc.accessKnown && doc.mayRead && !doc.forUploads ? await readLive(deps, person, doc) : null);
  const searchOnly = new Set(docs.map((d) => d.id));
  return hits.map((h) => {
    if (!searchOnly.has(h.documentId)) return h;
    const original = originals.get(h.documentId);
    return original
      ? { ...h, text: restoreNames(h.text, original), names: "live" as const }
      : { ...h, names: "hidden" as const };
  });
}

/** A document's original, fetched through its connector and read once as text; null when that fails. */
async function readLive(deps: LiveNamesDeps, person: { tenantId: string; userId: string }, doc: SearchOnlyDoc) {
  const requestId = randomUUID();
  const keys = fetchKeys(requestId);
  try {
    await deps.redis.set(keys.wait, doc.connectorId, "EX", 120);
    await deps.relay.call(
      doc.connectorId,
      "fetch",
      { sourceId: doc.sourceId, externalId: doc.externalId, requestId },
      FETCH_MS,
    );
    const data = await deps.redis.getBuffer(keys.data);
    if (!data) return null;
    const name = doc.path.split(/[\\/]/).pop() || doc.title;
    const read = await deps.intake.readPlatformFile(data, name);
    if (!("markdown" in read)) return null;
    await withTenant(deps.sql, { tenantId: person.tenantId }, (tx) =>
      audit(tx, {
        tenantId: person.tenantId,
        actorId: person.userId,
        action: "knowledge.live_names_read",
        target: `knowledge_document:${doc.id}`,
      }),
    );
    return read.markdown;
  } catch {
    return null;
  } finally {
    await deps.redis
      .del(keys.wait, keys.data, keys.type)
      .catch(debugIgnored("knowledge.live-names-del", "the waiting keys run out by themselves"));
  }
}

/**
 * The mentor's passages of the knowledge (ADR 0495), as it cites them (`knowledge:<document>#<passage>`),
 * with the names of documents searched only read live: the knowledge bot answers who does what.
 */
export async function liveKnowledgeSources<T extends { uri: string; text: string }>(
  deps: LiveNamesDeps | undefined,
  person: { tenantId: string; userId: string },
  sources: T[],
): Promise<T[]> {
  if (!deps) return sources;
  const items = sources.map((s) => ({ ...s, documentId: /^knowledge:([0-9a-f-]{36})#/.exec(s.uri)?.[1] ?? "" }));
  const read = await withLiveNames(
    deps,
    person,
    items.filter((i) => i.documentId),
  );
  const byUri = new Map(read.map((r) => [r.uri, r.text]));
  return sources.map((s) => (byUri.has(s.uri) ? { ...s, text: byUri.get(s.uri)! } : s));
}

/** What reading names live needs, from the app's services. */
export const liveNamesOf = (s: {
  sql: Sql;
  redis: Redis;
  connectors: ConnectorRelay;
  intake: LiveNamesDeps["intake"];
}) => ({
  sql: s.sql,
  redis: s.redis,
  relay: s.connectors,
  intake: s.intake,
});
