import type { SearchVendor } from "@academy/contracts";
import type { PlatformKms } from "../crypto/kms.js";
import type { Sql } from "../db/client.js";
import { ProviderError, providerCall } from "../integrations/http.js";
import { operationPeriod } from "../time/operation.js";
import { inPeriodSql } from "../time/sql.js";

/**
 * Web search for the course factory (ADR 0123): providers with an index of their own, behind one
 * interface, in an order like the AI providers. Mojeek first (British, its own index, allows use
 * with AI), Brave as fallback (larger index). Queries carry no personal data.
 */

export interface SearchHit {
  url: string;
  title: string;
  snippet: string;
  /** When the page was last changed or published, where the provider says. */
  date: string | null;
}

export interface SearchOptions {
  /** Two letters (de, en …): pages in this language first. */
  language?: string;
  count?: number;
}

export interface SearchProvider {
  readonly vendor: SearchVendor;
  search(query: string, opts?: SearchOptions): Promise<SearchHit[]>;
}

export const SEARCH_NAMES: Record<SearchVendor, string> = { mojeek: "Mojeek", brave: "Brave Search" };

/** Where the providers' APIs are (tests point them to local servers). */
export interface SearchUrls {
  mojeekUrl: string;
  braveUrl: string;
}

const isoDate = (v: unknown): string | null => {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) return new Date(v * 1000).toISOString().slice(0, 10);
  if (typeof v === "string" && v && !Number.isNaN(Date.parse(v))) return new Date(v).toISOString().slice(0, 10);
  return null;
};
const text = (v: unknown) =>
  typeof v === "string"
    ? v
        .replace(/<[^>]+>/g, "")
        .replace(/\s+/g, " ")
        .trim()
    : "";

/** Mojeek's search API: `GET /search?q=…&fmt=json&api_key=…`, results in `response.results`. */
export class MojeekSearch implements SearchProvider {
  readonly vendor = "mojeek" as const;
  constructor(private readonly opts: { url: string; apiKey: string }) {}

  async search(query: string, o: SearchOptions = {}): Promise<SearchHit[]> {
    const params = new URLSearchParams({
      q: query,
      fmt: "json",
      api_key: this.opts.apiKey,
      t: String(Math.min(o.count ?? 10, 20)),
    });
    // Boosts pages in the language rather than leaving out the rest (Mojeek recommends lbb=100).
    if (o.language) {
      params.set("lb", o.language.toUpperCase());
      params.set("lbb", "100");
    }
    const r = await providerCall<{ response?: { status?: unknown; results?: unknown } }>(
      SEARCH_NAMES.mojeek,
      `${this.opts.url}/search?${params}`,
      {},
      { timeoutMs: 20_000 },
    );
    const status = typeof r?.response?.status === "string" ? r.response.status : "OK";
    if (status !== "OK")
      throw new ProviderError(
        SEARCH_NAMES.mojeek,
        /key|auth/i.test(status) ? 401 : /limit/i.test(status) ? 429 : 502,
        status,
      );
    const results = Array.isArray(r?.response?.results) ? (r.response.results as Record<string, unknown>[]) : [];
    return results
      .filter((x) => typeof x.url === "string")
      .map((x) => ({
        url: x.url as string,
        title: text(x.title),
        snippet: text(x.desc),
        date: isoDate(x.pdate) ?? isoDate(x.timestamp),
      }));
  }
}

/** Brave's web search API: `GET /res/v1/web/search`, the key in `X-Subscription-Token`, results in `web.results`. */
export class BraveSearch implements SearchProvider {
  readonly vendor = "brave" as const;
  constructor(private readonly opts: { url: string; apiKey: string }) {}

  async search(query: string, o: SearchOptions = {}): Promise<SearchHit[]> {
    const params = new URLSearchParams({ q: query, count: String(Math.min(o.count ?? 10, 20)) });
    if (o.language) params.set("search_lang", o.language);
    const r = await providerCall<{ web?: { results?: unknown } }>(
      SEARCH_NAMES.brave,
      `${this.opts.url}/res/v1/web/search?${params}`,
      { "x-subscription-token": this.opts.apiKey },
      { timeoutMs: 20_000 },
    );
    const results = Array.isArray(r?.web?.results) ? (r.web.results as Record<string, unknown>[]) : [];
    return results
      .filter((x) => typeof x.url === "string")
      .map((x) => ({
        url: x.url as string,
        title: text(x.title),
        snippet: text(x.description),
        date: isoDate(x.page_age),
      }));
  }
}

export function searchClient(urls: SearchUrls, vendor: SearchVendor, apiKey: string): SearchProvider {
  return vendor === "mojeek"
    ? new MojeekSearch({ url: urls.mojeekUrl, apiKey })
    : new BraveSearch({ url: urls.braveUrl, apiKey });
}

interface ConnectionRow {
  id: string;
  name: string;
  vendor: SearchVendor;
  apiKey: string;
  keyHint: string | null;
  position: number;
  pricePer1000: string | null;
  monthlyBudgetEur: string | null;
  checkedAt: Date | null;
  checkError: string | null;
}

/** The platform's search accounts in their order. */
export const searchConnections = (sql: Sql) => sql<ConnectionRow[]>`
  select id, name, vendor, api_key, key_hint, position, price_per_1000, monthly_budget_eur, checked_at, check_error
  from search_connections where tenant_id is null order by position, created_at
`;

/** This month's queries and cost per search account: the platform's accounts, in the platform's month (ADR 0535, stage 1). */
export async function searchSpent(sql: Sql): Promise<Map<string, { queries: number; eur: number }>> {
  const rows = await sql<{ connectionId: string; queries: number; eur: number }[]>`
    select connection_id, coalesce(sum(queries), 0)::int as queries, coalesce(sum(cost_eur), 0)::float8 as eur from search_usage
    where connection_id is not null and ${inPeriodSql(sql, "created_at", operationPeriod("month"))}
    group by connection_id
  `;
  return new Map(rows.map((r) => [r.connectionId, { queries: r.queries, eur: r.eur }]));
}

/** What a search found, and who found it. */
export interface Found {
  hits: SearchHit[];
  connectionId: string | null;
  vendor: SearchVendor | null;
  queries: number;
  costEur: number;
}

/**
 * The platform's search accounts behind one search: the first not over its budget answers; when it
 * fails or finds fewer than `enough`, the next one is asked too. Every query is recorded with its cost.
 */
export class PlatformSearch {
  constructor(private readonly deps: { sql: Sql; kms: PlatformKms; urls: SearchUrls }) {}

  /** Whether any search account is set up. */
  async available(): Promise<boolean> {
    return (await searchConnections(this.deps.sql)).length > 0;
  }

  async search(query: string, opts: SearchOptions & { enough?: number } = {}): Promise<Found> {
    const rows = await searchConnections(this.deps.sql);
    if (!rows.length)
      throw new ProviderError("Web search", 409, "no search account is set up (Admin console → Courses → Web search)");
    const spent = await searchSpent(this.deps.sql);
    const over = (c: ConnectionRow) =>
      c.monthlyBudgetEur !== null && (spent.get(c.id)?.eur ?? 0) >= Number(c.monthlyBudgetEur);
    const order = [...rows.filter((c) => !over(c)), ...rows.filter(over)];
    const enough = opts.enough ?? 3;
    const out: Found = { hits: [], connectionId: null, vendor: null, queries: 0, costEur: 0 };
    let last: unknown;
    for (const c of order) {
      const client = searchClient(this.deps.urls, c.vendor, this.deps.kms.openSecret(Buffer.from(c.apiKey, "base64")));
      try {
        const hits = await client.search(query, opts);
        const cost = c.pricePer1000 === null ? null : Number(c.pricePer1000) / 1000;
        await this.deps.sql`insert into search_usage (connection_id, queries, cost_eur) values (${c.id}, 1, ${cost})`;
        out.queries += 1;
        out.costEur += cost ?? 0;
        out.connectionId ??= c.id;
        out.vendor ??= c.vendor;
        for (const h of hits) if (!out.hits.some((x) => x.url === h.url)) out.hits.push(h);
        if (out.hits.length >= enough) return out;
      } catch (err) {
        last = err;
      }
    }
    if (!out.queries) throw last;
    return out;
  }
}
