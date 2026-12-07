/*
 * What the course factory's calls cost before they are made (ADR 0418): every call's estimate (the
 * cap is checked with it), and a block's (shown where a person starts writing). Both use the current
 * models, prices and effort, and learn from the recorded usage of past calls (`ai_usage`) where there
 * is enough of it.
 */
import { AI_EFFORTS, kitTasks, type AiEffort, type KitBlockEstimate, type KitTask } from "@academy/contracts";
import { CACHE_READ_SHARE, CACHE_WRITE_SHARE } from "../ai/gateway.js";
import type { Sql } from "../db/client.js";
import { consoleHas } from "../db/console-schema.js";
import { KIT_TASK_PROFILE, type KitModelPicker, type PickedModel } from "./models.js";
import { estimateIssues, messageOf } from "./preflight.js";

/** Characters a token is counted at for a prompt: on the safe side for code and German. */
export const CHARS_PER_TOKEN = 3;
/** Calls of a kind it takes before their recorded mean counts. */
export const MIN_CALLS = 5;
/** How far back the recorded usage counts. */
const STATS_DAYS = 60;
/** A provider keeps its cache for five minutes after the last read (Anthropic's default; OpenAI keeps it as long or longer). */
export const CACHE_WARM_MS = 5 * 60_000;
/** Below this, a prefix isn't cached at all (Anthropic's and OpenAI's minimum). */
export const CACHE_MIN_TOKENS = 1024;

/**
 * How much longer an answer (thinking included) gets with each effort, against medium: used only
 * where the recorded usage can't tell yet (fewer than MIN_CALLS calls at both levels of a feature and
 * model). Anthropic's adaptive thinking roughly halves at low and grows steeply above high.
 */
export const FALLBACK_EFFORT_FACTOR: Record<AiEffort, number> = { low: 0.5, medium: 1, high: 1.5, xhigh: 2, max: 2.6 };

interface Mean {
  mean: number;
  n: number;
}

/** What recorded usage says: output and input means, and the effort factors. */
export interface UsageStats {
  /** Output tokens per call by `feature|model` and effort. */
  output: Map<string, Map<AiEffort, Mean>>;
  /** Input tokens per call by feature: fresh, read from the cache, written to it. */
  input: Map<string, { fresh: number; read: number; write: number; n: number }>;
  /** Output against medium per effort, with where it came from. */
  factors: Record<AiEffort, { factor: number; from: "usage" | "fallback"; pairs: number }>;
}

/** The effort a kit feature thought with where its usage row doesn't say (rows before ADR 0418): its task's own, else medium. */
export const usualEffort = (feature: string): AiEffort => {
  const task = feature.replace(/^kit_/, "") as KitTask;
  return (kitTasks as readonly string[]).includes(task) ? (KIT_TASK_PROFILE[task].effort ?? "medium") : "medium";
};

const merge = (a: Mean | undefined, b: Mean): Mean =>
  a ? { n: a.n + b.n, mean: (a.mean * a.n + b.mean * b.n) / (a.n + b.n) } : b;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};

/** One row of recorded usage: a feature and model at an effort, its calls and their mean tokens. */
type UsageRow = {
  feature: string;
  model: string;
  effort: string;
  n: number;
  output: number;
  fresh: number;
  read: number;
  write: number;
};

/** From rows of recorded usage (feature, model, effort, calls, mean output, mean inputs): the means and the effort factors. Pure. */
export function usageStats(rows: UsageRow[]): UsageStats {
  const output = new Map<string, Map<AiEffort, Mean>>();
  const input = new Map<string, { fresh: number; read: number; write: number; n: number }>();
  for (const r of rows) addUsage(output, input, r);
  return { output, input, factors: effortFactors(output) };
}

/** One row merged into the output means (by feature, model and effort) and the input means (by feature). */
function addUsage(output: UsageStats["output"], input: UsageStats["input"], r: UsageRow): void {
  const effort = (AI_EFFORTS as readonly string[]).includes(r.effort) ? (r.effort as AiEffort) : usualEffort(r.feature);
  const key = `${r.feature}|${r.model}`;
  const byEffort = output.get(key) ?? new Map<AiEffort, Mean>();
  byEffort.set(effort, merge(byEffort.get(effort), { mean: r.output, n: r.n }));
  output.set(key, byEffort);
  const before = input.get(r.feature);
  const n = (before?.n ?? 0) + r.n;
  input.set(r.feature, {
    n,
    fresh: ((before?.fresh ?? 0) * (before?.n ?? 0) + r.fresh * r.n) / n,
    read: ((before?.read ?? 0) * (before?.n ?? 0) + r.read * r.n) / n,
    write: ((before?.write ?? 0) * (before?.n ?? 0) + r.write * r.n) / n,
  });
}

/** The effort factors from the output means. */
function effortFactors(output: UsageStats["output"]): UsageStats["factors"] {
  // A factor from every feature and model with enough calls at medium and at the level: the median of their ratios.
  const factors = {} as UsageStats["factors"];
  for (const e of AI_EFFORTS) {
    const ratios: number[] = [];
    if (e !== "medium") {
      for (const byEffort of output.values()) {
        const base = byEffort.get("medium");
        const at = byEffort.get(e);
        if (base && at && base.n >= MIN_CALLS && at.n >= MIN_CALLS && base.mean > 0) ratios.push(at.mean / base.mean);
      }
    }
    factors[e] =
      e === "medium"
        ? { factor: 1, from: "usage", pairs: 0 }
        : ratios.length
          ? { factor: median(ratios), from: "usage", pairs: ratios.length }
          : { factor: FALLBACK_EFFORT_FACTOR[e], from: "fallback", pairs: 0 };
  }
  return factors;
}

/** The recorded usage of the factory's calls the scope may learn from: the platform's, and an organisation's own. */
export async function loadUsageStats(sql: Sql, tenantId: string | null): Promise<UsageStats> {
  const rows = await sql<
    {
      feature: string;
      model: string;
      effort: string;
      n: number;
      output: number;
      fresh: number;
      read: number;
      write: number;
    }[]
  >`
    select feature, model, coalesce(effort, '') as effort, count(*)::int as n, avg(output_tokens)::float8 as output,
           avg(input_tokens)::float8 as fresh, avg(coalesce(cache_read_tokens, 0))::float8 as read, avg(coalesce(cache_write_tokens, 0))::float8 as write
    from ai_usage
    where feature like 'kit\\_%' and output_tokens > 0 and created_at >= now() - make_interval(days => ${STATS_DAYS})
      and (tenant_id is null or tenant_id = ${tenantId}::uuid)
    group by 1, 2, 3
  `;
  return usageStats(rows);
}

/**
 * The output tokens (thinking included) to expect from a call: what this feature and model gave at
 * this effort, else at another effort scaled by the factors, else what the feature gave on other
 * models, else the guess (made for medium) scaled.
 */
export function outputTokens(
  stats: UsageStats,
  feature: string,
  model: string,
  effort: AiEffort,
  guess: number,
): { tokens: number; from: "usage" | "scaled" | "other_models" | "guess" } {
  const f = (e: AiEffort) => stats.factors[e].factor;
  const byEffort = stats.output.get(`${feature}|${model}`);
  const exact = byEffort?.get(effort);
  if (exact && exact.n >= MIN_CALLS) return { tokens: exact.mean, from: "usage" };
  const other =
    byEffort && [...byEffort.entries()].filter(([, m]) => m.n >= MIN_CALLS).sort((a, b) => b[1].n - a[1].n)[0];
  if (other) return { tokens: (other[1].mean * f(effort)) / f(other[0]), from: "scaled" };
  // Other models of the feature, each brought to medium first.
  let n = 0;
  let sum = 0;
  for (const [key, m] of stats.output) {
    if (!key.startsWith(`${feature}|`)) continue;
    for (const [e, v] of m) {
      if (v.n < MIN_CALLS) continue;
      sum += (v.mean / f(e)) * v.n;
      n += v.n;
    }
  }
  if (n) return { tokens: (sum / n) * f(effort), from: "other_models" };
  return { tokens: guess * f(effort), from: "guess" };
}

/** What reading the provider's cache costs of the input price where the model has no price of its own for it. */
const readShare = (vendor: PickedModel["vendor"]) => (vendor === "gemini" ? 0.25 : CACHE_READ_SHARE);
/** Writing the cache: Anthropic charges a quarter more; the others cache by themselves at the input price. */
const writeShare = (vendor: PickedModel["vendor"]) => (vendor === "anthropic" ? CACHE_WRITE_SHARE : 1);

/** One call's estimate: euros, the input tokens by kind, the output tokens and the effort. */
export interface CallEstimate {
  eur: number;
  input: { fresh: number; read: number; write: number };
  output: number;
  effort: AiEffort;
}

/**
 * One call's cost before it is made (ADR 0418), per million-token prices of the picked model:
 * the prompt at the input price; the part that stays the same over a job's calls (`stable`) at the
 * cache-write price the first time and the cache-read price while the provider still has it; the
 * answer, thinking included, at the output price.
 */
export function callEstimate(
  price: NonNullable<PickedModel["price"]> & { input: number },
  vendor: PickedModel["vendor"],
  tokens: { prompt: number; stable: number; stableCached: boolean; output: number },
  effort: AiEffort,
): CallEstimate {
  const cacheable = tokens.stable >= CACHE_MIN_TOKENS;
  const read = cacheable && tokens.stableCached ? tokens.stable : 0;
  const write = cacheable && !tokens.stableCached ? tokens.stable : 0;
  const fresh = tokens.prompt + (cacheable ? 0 : tokens.stable);
  const readPrice = price.cacheRead ?? price.input * readShare(vendor);
  const writePrice = price.cacheWrite ?? price.input * writeShare(vendor);
  const eur =
    (fresh * price.input + read * readPrice + write * writePrice + tokens.output * (price.output ?? 0)) / 1_000_000;
  return { eur, input: { fresh, read, write }, output: tokens.output, effort };
}

/** The effort a factory call thinks with: the call's own, else its task's (ADR 0414), else the one set for its model or task, else the default. */
export function callEffort(
  task: KitTask,
  own: AiEffort | undefined,
  picked: Pick<PickedModel, "effort" | "vendor">,
  fallback: AiEffort,
): AiEffort {
  // OpenAI without an effort keeps its own default, medium (ADR 0416).
  return own ?? KIT_TASK_PROFILE[task].effort ?? picked.effort ?? (picked.vendor === "anthropic" ? fallback : "medium");
}

/** The answer guessed for a task where nothing is recorded (tokens at medium, thinking included). */
export const OUTPUT_GUESS: Partial<Record<KitTask, number>> = {
  checklist: 4_000,
  plan: 24_000,
  critique: 12_000,
  write: 16_000,
  repair: 16_000,
  tests: 12_000,
};
/** The answer guessed for any other task where nothing is recorded. */
export const OUTPUT_GUESS_ELSE = 8_000;
/** A call's prompt where nothing is recorded: the pages and the block take most of it. */
const INPUT_GUESS = 20_000;

/** A block's calls where there is no history yet: one draft, its research, two reviews, the checks and a repair. */
const CALLS_GUESS: Partial<Record<KitTask, number>> = {
  checklist: 1,
  write: 1,
  research: 3,
  review: 2,
  claims: 1,
  security: 1,
  repair: 1,
};
/** Tasks a check does on another provider than the writer's. */
const APART: readonly KitTask[] = ["review", "claims", "security", "consensus", "critique", "tests"];

/**
 * Writing one block with its checks and repairs (ADR 0418), with the current models, prices and
 * effort: per task the calls a block took on average (the last finished blocks), each at its call's
 * estimate, plus what the blocks spent besides the models (web searches, knowledge providers).
 */
export async function blockEstimate(
  sql: Sql,
  pick: KitModelPicker,
  tenantId: string | null,
  fallback: AiEffort,
): Promise<KitBlockEstimate> {
  const jobs = await sql<{ models: Record<string, { calls?: number; costEur?: number }>; costEur: string }[]>`
    select j.models, j.cost_eur from kit_jobs j join kit_topics t on t.id = j.topic_id
    where j.kind = 'write' and j.status = 'done' and j.finished_at >= now() - make_interval(days => ${STATS_DAYS})
      and (t.tenant_id is null or t.tenant_id = ${tenantId}::uuid)
    order by j.finished_at desc limit 200
  `;
  const stats = await loadUsageStats(sql, tenantId);
  const history = jobs.length >= 3;
  const { calls, other } = history ? averageCalls(jobs) : { calls: { ...CALLS_GUESS }, other: 0 };
  const parts: KitBlockEstimate["parts"] = [];
  let writer: string | null = null;
  let missing = false;
  // Tasks without a model, told before a run starts (ADR 0505 part 4).
  const unset: { task: KitTask; message: string }[] = [];
  for (const task of kitTasks) {
    const n = calls[task];
    if (!n) continue;
    let picked: PickedModel;
    try {
      picked = await pick(task, APART.includes(task) && writer ? [writer] : [], tenantId);
    } catch (err) {
      missing = true;
      unset.push({ task, message: messageOf(err) });
      continue;
    }
    if (task === "write") writer = picked.provider;
    const effort = callEffort(task, undefined, picked, fallback);
    const feature = `kit_${task}`;
    const seen = stats.input.get(feature);
    const out = outputTokens(stats, feature, picked.model, effort, OUTPUT_GUESS[task] ?? OUTPUT_GUESS_ELSE).tokens;
    if (picked.price?.input == null) {
      missing = true;
      parts.push({ task, calls: n, eur: null, provider: picked.provider, model: picked.model, effort });
      continue;
    }
    const price = { ...picked.price, input: picked.price.input };
    const one = oneCallEur({ seen, price, vendor: picked.vendor, out, effort });
    parts.push({
      task,
      calls: Math.round(n * 100) / 100,
      eur: Math.round(n * one * 10_000) / 10_000,
      provider: picked.provider,
      model: picked.model,
      effort,
    });
  }
  const eur = parts.reduce((s, p) => s + (p.eur ?? 0), 0) + other;
  return {
    eur: Math.round(eur * 100) / 100,
    basis: history ? "history" : "defaults",
    jobs: jobs.length,
    otherEur: Math.round(other * 10_000) / 10_000,
    parts,
    complete: !missing,
    issues: await estimateIssues(sql, pick, { tenantId, writer }, parts, unset),
    effortFactors: Object.fromEntries(
      AI_EFFORTS.map((e) => [
        e,
        { factor: Math.round(stats.factors[e].factor * 100) / 100, from: stats.factors[e].from },
      ]),
    ) as KitBlockEstimate["effortFactors"],
    computedAt: new Date().toISOString(),
  };
}

/** The calls per task a finished block took on average, and what it spent besides the models. */
function averageCalls(jobs: { models: Record<string, { calls?: number; costEur?: number }>; costEur: string }[]): {
  calls: Partial<Record<KitTask, number>>;
  other: number;
} {
  const calls: Partial<Record<KitTask, number>> = {};
  let other = 0;
  for (const j of jobs) {
    let models = 0;
    for (const [task, m] of Object.entries(j.models ?? {})) {
      if (!(kitTasks as readonly string[]).includes(task)) continue;
      calls[task as KitTask] = (calls[task as KitTask] ?? 0) + (m.calls ?? 0) / jobs.length;
      models += Number(m.costEur ?? 0);
    }
    other += Math.max(0, Number(j.costEur) - models) / jobs.length;
  }
  return { calls, other };
}

/** One call's euros: from the recorded input means where there are enough calls, else the guess. */
function oneCallEur({
  seen,
  price,
  vendor,
  out,
  effort,
}: {
  seen: { fresh: number; read: number; write: number; n: number } | undefined;
  price: NonNullable<PickedModel["price"]> & { input: number };
  vendor: PickedModel["vendor"];
  out: number;
  effort: AiEffort;
}): number {
  // Recorded calls show how much of the prompt came from the cache; without them, all of it fresh.
  return seen && seen.n >= MIN_CALLS
    ? (seen.fresh * price.input +
        seen.read * (price.cacheRead ?? price.input * readShare(vendor)) +
        seen.write * (price.cacheWrite ?? price.input * writeShare(vendor)) +
        out * (price.output ?? 0)) /
        1_000_000
    : callEstimate(price, vendor, { prompt: INPUT_GUESS, stable: 0, stableCached: false, output: out }, effort).eur;
}

/** How long a kept estimate counts before it is made again. */
const KEEP_MS = 15 * 60_000;

/**
 * A scope's block estimate, kept in `ai_cost_estimates` (the platform's in the console's table `platform.ai_cost_estimates`,
 * which the console's page reads, ADR 0467; an organisation's in the portal's), made again when older than a quarter of an hour.
 */
export async function keptBlockEstimate(
  sql: Sql,
  pick: KitModelPicker,
  tenantId: string | null,
  fallback: AiEffort,
  fresh = false,
): Promise<KitBlockEstimate> {
  // Without the console (its table) the platform's estimate is made each time and kept nowhere.
  if (!tenantId && !(await consoleHas(sql, "ai_cost_estimates"))) return blockEstimate(sql, pick, tenantId, fallback);
  const table = sql(tenantId ? "ai_cost_estimates" : "platform.ai_cost_estimates");
  if (!fresh) {
    const [row] = await sql<{ detail: KitBlockEstimate; computedAt: Date }[]>`
      select detail, computed_at from ${table} where kind = 'kit_block' and tenant_id is not distinct from ${tenantId}::uuid`;
    if (row && Date.now() - row.computedAt.getTime() < KEEP_MS && row.detail?.parts) return row.detail;
  }
  const estimate = await blockEstimate(sql, pick, tenantId, fallback);
  await sql`
    insert into ${table} (tenant_id, kind, eur, detail, computed_at) values (${tenantId}, 'kit_block', ${estimate.eur}, ${sql.json(estimate as never)}, now())
    on conflict (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), kind) do update set eur = excluded.eur, detail = excluded.detail, computed_at = excluded.computed_at
  `;
  return estimate;
}
