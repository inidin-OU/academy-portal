/** What a topic has in other languages and what is missing, the prices, and the DeepL key. */
import {
  KitBlockBody,
  type KitLanguage,
  type KitProjectLesson,
  type KitTranslationLanguageView,
  type KitTranslationsView,
  kitLanguages,
} from "@academy/contracts";
import type { Config } from "../config.js";
import type { Keyring } from "../crypto/keyring.js";
import type { PlatformKms } from "../crypto/kms.js";
import { withTenant, type Sql } from "../db/client.js";
import { notFound } from "../errors.js";
import { type DeepL } from "../integrations/deepl.js";
import { credentials, deeplClient } from "../integrations/settings.js";
import { teachesLanguage } from "./language.js";
import { milestoneTexts, moduleTexts, projectTexts, textHash, textKey, type TopicText } from "./store.js";
import type { StoredChecks } from "./rules.js";
import { partsOf } from "./translate-parts.js";

/**
 * Per million characters translated, in EUR: DeepL's price, the sense check (a model reads original and
 * translation) and a language course's explanations written anew by a model (ADR 0256). Kept in the
 * pricing table (pricing_costs: deeplPerMillionChars, translationCheckPerMillionChars,
 * languageAdaptPerMillionChars, Admin console → Pricing); these are the values until it says otherwise.
 */
const TRANSLATION_PRICES = { deepl: 0, check: 0, adapt: 0 } as const;

// ── What is there, what is missing ──

export interface BaseRow {
  blockId: string;
  key: string;
  title: string;
  versionId: string;
  body: KitBlockBody;
  checks: StoredChecks;
}

/** Each block's newest approved base version: the original a translation comes from. */
export async function bases(sql: Sql, topicId: string): Promise<BaseRow[]> {
  return sql<BaseRow[]>`
    select distinct on (b.id) b.id as block_id, b.key, b.title, v.id as version_id, v.body, v.checks
    from kit_blocks b join kit_block_versions v on v.block_id = b.id and v.variant = 'base' and v.status = 'approved'
    where b.topic_id = ${topicId}
    order by b.id, v.content_version desc
  `;
}

export type BlockState = "current" | "draft" | "stale" | "missing";

/** Per language and block: whether its translation is from the newest original and approved. */
export async function blockStates(
  sql: Sql,
  topicId: string,
  base: readonly BaseRow[],
): Promise<Map<KitLanguage, Map<string, { state: BlockState; draftId: string | null; checked: boolean }>>> {
  const rows = await sql<
    { blockId: string; language: KitLanguage; id: string; basedOn: string; status: string; reviewed: boolean }[]
  >`
    select v.block_id, v.language, v.id, v.based_on, v.status, (v.checks ? 'review') as reviewed
    from kit_block_versions v join kit_blocks b on b.id = v.block_id
    where b.topic_id = ${topicId} and v.variant = 'translation' and v.status <> 'blocked'
  `;
  const out = new Map<KitLanguage, Map<string, { state: BlockState; draftId: string | null; checked: boolean }>>();
  for (const b of base) {
    for (const language of new Set(rows.map((r) => r.language))) {
      const mine = rows.filter((r) => r.blockId === b.blockId && r.language === language);
      const onNewest = mine.find((r) => r.basedOn === b.versionId);
      const state: BlockState = onNewest
        ? onNewest.status === "approved"
          ? "current"
          : "draft"
        : mine.length
          ? "stale"
          : "missing";
      if (!out.has(language)) out.set(language, new Map());
      out.get(language)!.set(b.key, {
        state,
        draftId: onNewest?.status === "draft" ? onNewest.id : null,
        checked: onNewest?.reviewed ?? false,
      });
    }
  }
  return out;
}

export type TextEntry = TopicText;

/** Every text of the topic itself a learner reads, flattened by field. */
export async function topicTexts(sql: Sql, topicId: string): Promise<TextEntry[]> {
  const [topic] = await sql<
    { title: string; description: string }[]
  >`select title, description from kit_topics where id = ${topicId}`;
  if (!topic) throw notFound("topic");
  const out: TextEntry[] = [];
  const add = (kind: TextEntry["kind"], ref: string, field: string, text: unknown) => {
    if (typeof text === "string" && text.trim()) out.push({ kind, ref, field, text });
  };
  add("topic", "", "title", topic.title);
  add("topic", "", "description", topic.description);
  for (const c of await sql<
    { key: string; title: string; observable: string; evidence: string }[]
  >`select key, title, observable, evidence from kit_competencies where topic_id = ${topicId}`) {
    add("competency", c.key, "title", c.title);
    add("competency", c.key, "observable", c.observable);
    add("competency", c.key, "evidence", c.evidence);
  }
  for (const m of await sql<
    { key: string; title: string; goal: string; finalTask: { title?: string; task?: string } }[]
  >`select key, title, goal, final_task from kit_modules where topic_id = ${topicId}`) {
    out.push(...moduleTexts(m));
  }
  const projects = await sql<{ id: string; key: string; title: string; summary: string; spec: string }[]>`
    select id, key, title, summary, spec from kit_projects where topic_id = ${topicId} and account_id is null
  `;
  for (const p of projects) {
    out.push(...projectTexts(p));
    for (const m of await sql<
      { key: string; title: string; goal: string; lesson: Partial<KitProjectLesson> | null }[]
    >`select key, title, goal, lesson from kit_milestones where project_id = ${p.id}`) {
      out.push(...milestoneTexts(`${p.key}/${m.key}`, m));
    }
  }
  return out;
}

/** The topic's texts that are missing in a language, or translated from an older original. */
export async function textStates(sql: Sql, topicId: string, texts: readonly TextEntry[]) {
  const done = await sql<
    { language: KitLanguage; kind: TextEntry["kind"]; ref: string; field: string; sourceHash: string }[]
  >`
    select language, kind, ref, field, source_hash from kit_translations where topic_id = ${topicId}
  `;
  const out = new Map<KitLanguage, { current: number; stale: TextEntry[]; missing: TextEntry[] }>();
  for (const language of new Set(done.map((d) => d.language))) {
    const mine = new Map(done.filter((d) => d.language === language).map((d) => [textKey(d), d.sourceHash]));
    const s = { current: 0, stale: [] as TextEntry[], missing: [] as TextEntry[] };
    for (const e of texts) {
      const h = mine.get(textKey(e));
      if (h === undefined) s.missing.push(e);
      else if (h !== textHash(e.text)) s.stale.push(e);
      else s.current++;
    }
    out.set(language, s);
  }
  return out;
}

/** The prices per million characters from the pricing table, each with its value until it is set. */
export async function translationPrices(sql: Sql): Promise<{ deepl: number; check: number; adapt: number }> {
  const [row] = await sql<{ deeplPrice: string | null; checkPrice: string | null; adaptPrice: string | null }[]>`
    select costs->>'deeplPerMillionChars' as deepl_price, costs->>'translationCheckPerMillionChars' as check_price, costs->>'languageAdaptPerMillionChars' as adapt_price
    from pricing_costs limit 1`;
  const price = (v: string | null | undefined, fallback: number) =>
    Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : fallback;
  return {
    deepl: price(row?.deeplPrice, TRANSLATION_PRICES.deepl),
    check: price(row?.checkPrice, TRANSLATION_PRICES.check),
    adapt: price(row?.adaptPrice, TRANSLATION_PRICES.adapt),
  };
}

/** Where every other language of a topic stands, with what translating the rest would cost about. */
export async function translationsView(sql: Sql, topicId: string, deepl: boolean): Promise<KitTranslationsView> {
  const [topic] = await sql<
    { language: KitLanguage; targetLanguage: string | null; cefr: string | null }[]
  >`select language, target_language, cefr from kit_topics where id = ${topicId}`;
  if (!topic) throw notFound("topic");
  const taught = teachesLanguage(topic) ? topic.targetLanguage.slice(0, 2) : null;
  const base = await bases(sql, topicId);
  const texts = await topicTexts(sql, topicId);
  const blocks = await blockStates(sql, topicId, base);
  const done = await textStates(sql, topicId, texts);
  const running = new Set(
    (
      await sql<
        { language: KitLanguage }[]
      >`select state->'translate'->>'language' as language from kit_jobs where topic_id = ${topicId} and kind = 'translate' and status in ('queued', 'running', 'waiting')`
    ).map((r) => r.language),
  );
  const prices = await translationPrices(sql);
  const perChar = ((taught ? prices.adapt : prices.deepl) + prices.check) / 1_000_000;
  const sizeOf = (b: BaseRow) => partsOf(b.body, taught).reduce((n, p) => n + p.text.length, 0);
  const languages: KitTranslationLanguageView[] = kitLanguages
    .filter((l) => l !== topic.language && l !== taught)
    .map((language) => {
      const states = blocks.get(language);
      const count = (s: BlockState) => base.filter((b) => (states?.get(b.key)?.state ?? "missing") === s).length;
      const t = done.get(language) ?? { current: 0, stale: [], missing: [...texts] };
      const todo = base.filter(
        (b) =>
          ["missing", "stale"].includes(states?.get(b.key)?.state ?? "missing") ||
          (states?.get(b.key)?.state === "draft" && !states.get(b.key)!.checked),
      );
      const chars =
        todo.reduce((n, b) => n + sizeOf(b), 0) + [...t.stale, ...t.missing].reduce((n, e) => n + e.text.length, 0);
      return {
        language,
        blocks: { current: count("current"), draft: count("draft"), stale: count("stale"), missing: count("missing") },
        texts: { current: t.current, stale: t.stale.length, missing: t.missing.length },
        estimate: { chars, eur: Math.round(chars * perChar * 100) / 100 },
        running: running.has(language),
      };
    });
  return { language: topic.language, deepl, via: taught ? "model" : "deepl", translatable: base.length, languages };
}

/** The DeepL a topic's translation runs on: the organisation's own for its topics, the platform's for the platform's; null when there is none. */
export type KitDeepL = (tenantId: string | null) => Promise<DeepL | null>;

/**
 * Whose DeepL translates (ADR 0266): an organisation pays for its own topics' translations with
 * the DeepL account it connected under Admin → Integrations, the platform for its own topics with
 * the key in the admin console. Nobody falls back to the other's account.
 */
export function kitDeepL(deps: { sql: Sql; keyring: Keyring; kms: PlatformKms; config: Config }): KitDeepL {
  return async (tenantId) => {
    if (tenantId) {
      const creds = await withTenant(deps.sql, { tenantId }, (tx) => credentials(tx, tenantId, deps.keyring, "deepl"));
      return creds ? deeplClient(deps.config, creds.apiKey) : null;
    }
    const [p] = await deps.sql<{ apiKey: Buffer }[]>`select api_key from platform_deepl`;
    return p ? deeplClient(deps.config, deps.kms.openSecret(p.apiKey)) : null;
  };
}

/** Whether the organisation connected DeepL. */
export async function orgHasDeepL(sql: Sql, tenantId: string): Promise<boolean> {
  const rows = await withTenant(
    sql,
    { tenantId },
    (tx) => tx`select 1 from integration_settings where provider = 'deepl'`,
  );
  return rows.length > 0;
}
