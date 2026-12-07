import type postgres from "postgres";
import { z } from "zod";
import { textLocale, type TextLocale } from "@academy/contracts";
import { splitText } from "../ai/split-text.js";
import { KNOWLEDGE_STRUCTURE_SYSTEM, skeletonBlock } from "../ai/prompts.js";
import type { LlmProvider } from "../ai/provider.js";
import { withTenant } from "../db/client.js";
import { textSearchConfig } from "../media/language.js";
import { findLocally, pages, type Deps } from "./people-pass.js";
import type { PeopleRemover } from "./people.js";
import { layoutByReview, reviewIdentifies, reviewSkeleton } from "./review-pass.js";
import { SkeletonBuilder, leaks } from "./skeleton.js";

const F_TEXT = "knowledge_document_chunks.text";
/** How much of the skeleton the model reads: rows of the same shape are counted, so this is plenty. */
const SKELETON_CHARS = 12_000;
/** Old passages deleted per transaction. */
const PAGE = 5000;

export const StructureDescription = z.object({
  title: z.string().max(160),
  summary: z.string().max(1200),
  sections: z.array(z.object({ heading: z.string().max(160), text: z.string().max(2000) })).max(12),
  rules: z.array(z.string().max(400)).max(20),
  patterns: z.array(z.string().max(400)).max(20),
});
export type StructureDescription = z.infer<typeof StructureDescription>;

/**
 * The rules a structure description took from the document: read by the AI, a proposal until a person
 * confirms them (ADR 0512, quality strategy rule 4), and said so where they are found and cited.
 */
const RULES: Record<TextLocale, string> = {
  en: "Rules it states (read by AI, not confirmed)",
  de: "Ausdrückliche Regeln (von der KI gelesen, nicht bestätigt)",
  fr: "Règles énoncées (lues par l'IA, non confirmées)",
  es: "Reglas indicadas (leídas por la IA, sin confirmar)",
  it: "Regole indicate (lette dall'IA, non confermate)",
  et: "Sõnaselged reeglid (tehisintellekti loetud, kinnitamata)",
};
const PATTERNS: Record<TextLocale, string> = {
  en: "What it shows (observed)",
  de: "Was der Aufbau zeigt (beobachtet)",
  fr: "Ce que montre la structure (observé)",
  es: "Lo que muestra la estructura (observado)",
  it: "Cosa mostra la struttura (osservato)",
  et: "Mida ülesehitus näitab (täheldatud)",
};

export type StructureOutcome =
  | { kind: "unrecognised" }
  | { kind: "stale" }
  | { kind: "described" | "leaked"; title: string; summary: string; leaks: string[] };

/**
 * The structure path (ADR 0479) for a document about people whose layout is worth knowing (a
 * payslip, a shift plan): the skeleton is built from every passage without a model, the
 * organisation's model explains it, the explanation is checked against the original's values, and
 * the document's passages are replaced by the explanation. Nothing of the person is kept: neither
 * the passages nor the skeleton. A layout the skeleton doesn't understand keeps nothing, unless the
 * organisation's review model (ADR 0482) writes the skeleton; where it is set it also checks the
 * skeleton before the description and the description before it is kept.
 */
export async function describeStructure(
  deps: Deps,
  provider: LlmProvider,
  doc: { id: string; tenantId: string; contentHash: string | null },
  a: { docType: string; language: string; personalColumns: string[]; names: string[] },
  opts: { remover: PeopleRemover; renew?: () => Promise<void>; review?: LlmProvider | null },
): Promise<StructureOutcome> {
  const { remover, renew = async () => {}, review = null } = opts;
  remover.addColumns(a.personalColumns);
  remover.learn(a.names);
  // First reading: the names (columns about people, the local finder); second: the skeleton.
  for await (const page of pages(deps, doc)) {
    for (const c of page) remover.learn(remover.columnValues(c.text));
    if (deps.names) await findLocally(deps, { language: a.language, documentId: doc.id }, page, remover);
    await renew();
  }
  const builder = new SkeletonBuilder(remover);
  for await (const page of pages(deps, doc)) for (const c of page) builder.add(c);
  const skeleton = builder.result(SKELETON_CHARS);
  const text = await reviewed(deps, doc, skeleton, review);
  if (text === null) return { kind: "unrecognised" };
  const d = await describe(deps, provider, doc, a.docType, text);
  const all = [d.title, d.summary, ...d.sections.flatMap((s) => [s.heading, s.text]), ...d.rules, ...d.patterns];
  const found = leaks(all.join("\n"), skeleton.secrets, text);
  if (!found.length && review && (await reviewIdentifies(review, all.join("\n")))) found.push("review");
  const written = await replacePassages(deps, doc, passagesOf(d, textLocale(a.language)), a.language);
  if (!written) return { kind: "stale" };
  return { kind: found.length ? "leaked" : "described", title: d.title, summary: d.summary, leaks: found };
}

/**
 * The skeleton the description is written from: the one built, checked by the review model where
 * it is set; where the layout wasn't understood, the review model's own, if it repeats no value of
 * the original; else null.
 */
async function reviewed(
  deps: Deps,
  doc: { id: string; tenantId: string },
  skeleton: { text: string; recognised: boolean; secrets: Set<string> },
  review: LlmProvider | null,
): Promise<string | null> {
  if (skeleton.recognised) return review ? reviewSkeleton(review, skeleton.text) : skeleton.text;
  if (!review) return null;
  const made = await layoutByReview(deps, review, doc, SKELETON_CHARS);
  return made && !leaks(made, skeleton.secrets).length ? made : null;
}

async function describe(
  deps: Deps,
  provider: LlmProvider,
  doc: { tenantId: string },
  kind: string,
  skeleton: string,
): Promise<StructureDescription> {
  await deps.gateway.admitTenant(doc.tenantId);
  const started = Date.now();
  const result = await provider.generateJson({
    feature: "knowledge_structure",
    system: KNOWLEDGE_STRUCTURE_SYSTEM,
    prompt: skeletonBlock({ kind, skeleton }),
    sources: [],
    schema: StructureDescription,
  });
  await deps.gateway.record({
    tenantId: doc.tenantId,
    userId: null,
    feature: "knowledge_structure",
    provider: provider.name,
    model: result.model,
    usage: result.usage,
    latencyMs: Date.now() - started,
    stopReason: result.stopReason,
    servedBy: result.servedBy,
  });
  return result.value;
}

/** The description as passages: the summary, each section, the stated rules, what is only observed. */
export function passagesOf(d: StructureDescription, locale: TextLocale): { heading: string; text: string }[] {
  const title = d.title.trim() || "—";
  const parts = [
    { heading: title, text: d.summary },
    ...d.sections.map((s) => ({ heading: `${title} › ${s.heading.trim()}`, text: s.text })),
    ...(d.rules.length ? [{ heading: `${title} › ${RULES[locale]}`, text: d.rules.join("\n") }] : []),
    ...(d.patterns.length ? [{ heading: `${title} › ${PATTERNS[locale]}`, text: d.patterns.join("\n") }] : []),
  ];
  return parts.flatMap((p) => splitText(p.text).map((text) => ({ heading: p.heading, text })));
}

/**
 * Puts the description's passages in place of the document's, sealed: written first (numbered below
 * the old ones), then the old ones deleted in pages, then renumbered, so the document always has
 * passages. False (and nothing changed) when its content changed since it was analysed.
 */
async function replacePassages(
  deps: Deps,
  doc: { id: string; tenantId: string; contentHash: string | null },
  passages: { heading: string; text: string }[],
  language: string,
): Promise<boolean> {
  const lang = textSearchConfig(language);
  const n = passages.length;
  const written = await withTenant(deps.sql, { tenantId: doc.tenantId }, async (tx) => {
    const [d] = await tx<{ contentHash: string | null }[]>`
      select content_hash from knowledge_documents where id = ${doc.id} for update
    `;
    if (d?.contentHash !== doc.contentHash) return false;
    const rows = [];
    for (const [i, p] of passages.entries())
      rows.push({
        seq: i - n,
        heading: p.heading,
        sealed: await deps.keyring.encrypt(tx, doc.tenantId, F_TEXT, p.text),
        plain: `${p.heading} ${p.text}`,
      });
    if (rows.length)
      await tx`
        insert into knowledge_document_chunks (tenant_id, document_id, seq, heading, text, lang, tsv)
        select ${doc.tenantId}, ${doc.id}, x.seq, x.heading, x.sealed, ${lang}::regconfig, to_tsvector(${lang}::regconfig, x.plain)
        from jsonb_to_recordset(${tx.json(rows as unknown as postgres.JSONValue)}) as x(seq int, heading text, sealed text, plain text)
      `;
    return true;
  });
  if (!written) return false;
  for (;;) {
    const gone = await withTenant(
      deps.sql,
      { tenantId: doc.tenantId },
      (tx) => tx`
        delete from knowledge_document_chunks where id in (
          select id from knowledge_document_chunks where document_id = ${doc.id} and seq >= 0 limit ${PAGE}
        )
      `,
    );
    if (gone.count < PAGE) break;
  }
  await withTenant(
    deps.sql,
    { tenantId: doc.tenantId },
    (tx) => tx`update knowledge_document_chunks set seq = seq + ${n} where document_id = ${doc.id} and seq < 0`,
  );
  return true;
}
