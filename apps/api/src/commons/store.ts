import type { SourceLicense, SourceTrust } from "@academy/contracts";
import { costOf } from "../ai/gateway.js";
import { fellBackRow } from "../ai/fell-back.js";
import type { FellBack, Usage } from "../ai/provider.js";
import type { Sql } from "../db/client.js";
import type { EmbeddingsClient, EmbeddingsResolver } from "../integrations/embeddings.js";
import { normalise } from "../integrations/embeddings.js";
import { contentHash, splitMarkdown } from "../knowledge/chunks.js";
import type { Docling } from "../knowledge/docling.js";
import { htmlToMarkdown, pageMeta, type PageMeta } from "./extract.js";
import {
  DEFAULT_FETCH_LIMITS,
  readPage,
  SiteRules,
  type Fetched,
  type FetchLimits,
  type ProxyFallback,
} from "./fetch.js";
import { classify, normaliseUrl, setCustomSources, type Known } from "./sources.js";

/**
 * Reading pages for the course factory (ADR 0123, 0233, 0253): a page is read under the site's rules
 * (robots.txt, TDM reservation, public addresses only) and classified; its passages are for the work
 * at hand and nothing of it is kept. The trusted sites rank the register's sources (`kit_sources`).
 */

/** How long reading one PDF (Docling) may take (ADR 0138). */
const PDF_MS = 3 * 60_000;
/** The dimensions the platform's embeddings have (e.g. Mistral Embed), for the open catalog's vectors (ADR 0149). */
export const COMMONS_DIMENSIONS = 1024;

/** The platform's own AI use (no organisation): in the usage records with its cost, for budgets. */
export async function recordPlatformUsage(
  sql: Sql,
  e: {
    feature: string;
    purpose: string;
    provider: string;
    model: string;
    inputTokens: number;
    outputTokens?: number;
    /** Input the provider read from or wrote to its cache, at its own price. */
    cache?: Pick<Usage, "cacheReadTokens" | "cacheWriteTokens" | "cacheReadShare">;
    servedBy?: {
      modelId: string;
      connectionId: string;
      inputPrice: number | null;
      outputPrice: number | null;
      cacheReadPrice?: number | null;
      cacheWritePrice?: number | null;
      /** The models given up before the answering one (ADR 0546). */
      fellBack?: FellBack[];
    };
    /** The effort the call thought with (ADR 0418). */
    effort?: string | null;
    /** How long the call took (ADR 0545); left out: 0, as before. */
    latencyMs?: number;
  },
): Promise<number> {
  const usage: Usage = {
    inputTokens: e.inputTokens,
    outputTokens: e.outputTokens ?? 0,
    cacheReadTokens: e.cache?.cacheReadTokens ?? 0,
    cacheWriteTokens: e.cache?.cacheWriteTokens ?? 0,
    cacheReadShare: e.cache?.cacheReadShare,
  };
  const cost = costOf(usage, e.servedBy);
  const fellBack = fellBackRow(e.servedBy?.fellBack);
  await sql`
    insert into ai_usage (tenant_id, user_id, feature, provider, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, latency_ms, purpose, connection_id, model_id, cost_eur, served_by_platform, effort, fell_back)
    values (null, null, ${e.feature}, ${e.provider}, ${e.model}, ${usage.inputTokens}, ${usage.outputTokens}, ${usage.cacheReadTokens}, ${usage.cacheWriteTokens}, ${Math.round(e.latencyMs ?? 0)}, ${e.purpose},
            ${e.servedBy?.connectionId ?? null}, ${e.servedBy?.modelId ?? null}, ${cost}, true, ${e.effort ?? null}, ${fellBack ? sql.json(fellBack as never) : null})
  `;
  return cost ?? 0;
}

export class CommonsStore {
  private trustReadAt = 0;
  private readonly site: SiteRules;
  /** Texts a knowledge source gave through its API (ADR 0168), by address, for an hour: read from here, not fetched. */
  private readonly given = new Map<
    string,
    { at: number; markdown: string; meta: PageMeta; trust: SourceTrust | null }
  >();

  constructor(
    private readonly deps: {
      sql: Sql;
      embeddings: EmbeddingsResolver;
      docling: Docling | null;
      log: { warn(obj: unknown, msg?: string): void; info?(obj: unknown, msg?: string): void };
      limits?: FetchLimits;
      /** Reads a page through the platform's proxy when its site blocks our address (ADR 0169). */
      proxy?: ProxyFallback;
    },
  ) {
    this.site = new SiteRules(this.limits);
  }

  private get limits(): FetchLimits {
    return this.deps.limits ?? DEFAULT_FETCH_LIMITS;
  }

  /** Keeps the texts a knowledge source gave (ADR 0168); its pages are then read from here. */
  remember(
    hits: { url: string; title: string; markdown?: string; license?: SourceLicense; trust?: SourceTrust }[],
  ): void {
    const now = Date.now();
    for (const [k, v] of this.given) if (now - v.at > 3_600_000) this.given.delete(k);
    for (const h of hits) {
      if (!h.markdown) continue;
      const url = normaliseUrl(h.url);
      this.given.set(url, {
        at: now,
        markdown: h.markdown,
        trust: h.trust ?? null,
        meta: {
          title: h.title.slice(0, 300),
          publisher: new URL(url).hostname,
          publishedAt: null,
          language: null,
          license: h.license ?? null,
        },
      });
    }
  }

  private givenText(url: string) {
    const g = this.given.get(url);
    return g && Date.now() - g.at <= 3_600_000 ? g : null;
  }

  /** The platform's own trusted sites, read again at most once a minute (and at once after a change on this node). */
  async refreshTrust(force = false): Promise<Known[]> {
    if (!force && Date.now() - this.trustReadAt < 60_000) return [];
    const rows = await this.deps.sql<
      {
        host: string;
        trust: Known["trust"];
        license: Known["license"] | null;
        groupName: string | null;
        fields: Known["fields"] | null;
        kind: Known["kind"] | null;
        refreshDays: number | null;
      }[]
    >`
      select host, trust, license, group_name, fields, kind, refresh_days from commons_trust_list order by host
    `;
    const list = rows.map((r) => ({
      host: r.host,
      trust: r.trust,
      ...(r.license ? { license: r.license } : {}),
      ...(r.groupName ? { group: r.groupName } : {}),
      ...(r.fields?.length ? { fields: r.fields } : {}),
      ...(r.kind ? { kind: r.kind } : {}),
      ...(r.refreshDays ? { refreshDays: r.refreshDays } : {}),
    }));
    setCustomSources(list);
    this.trustReadAt = Date.now();
    return list;
  }

  /**
   * The register's sources of these hosts (all with `null`) ranked again by the trusted sites (ADR 0258).
   * Their licence stays as the source agent's check found it. Returns their ids.
   */
  async reclassify(hosts: string[] | null): Promise<string[]> {
    if (hosts && !hosts.length) return [];
    await this.refreshTrust(true);
    const rows = await this.deps.sql<
      { id: string; url: string; trust: SourceTrust }[]
    >`select id, url, trust from kit_sources`;
    const hit = (url: string) => {
      if (!hosts) return true;
      const h = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
      return hosts.some((x) =>
        x.startsWith(".") ? h.endsWith(x) || h === x.slice(1) : h === x || h.endsWith(`.${x}`),
      );
    };
    const ids: string[] = [];
    for (const r of rows.filter((r) => hit(r.url))) {
      const { trust } = classify(r.url, null);
      if (trust !== r.trust) await this.deps.sql`update kit_sources set trust = ${trust} where id = ${r.id}`;
      ids.push(r.id);
    }
    return ids;
  }

  /** The platform's embeddings (the open catalog's vectors, ADR 0149), when it has a model. */
  async embedder(): Promise<EmbeddingsClient | null> {
    return this.deps.embeddings.forScope(null);
  }

  /** Vectors for texts (normalised), and their cost; null without the platform's embeddings. */
  async embed(
    texts: string[],
    feature = "commons_embedding",
  ): Promise<{ vectors: number[][]; costEur: number } | null> {
    const client = await this.embedder();
    if (!client || !texts.length) return null;
    const { vectors, tokens } = await client.embed(texts);
    if (vectors[0] && vectors[0].length !== COMMONS_DIMENSIONS) {
      throw new Error(
        `the platform's embeddings need ${COMMONS_DIMENSIONS} dimensions (e.g. Mistral Embed); ${client.model} gives ${vectors[0].length}`,
      );
    }
    const costEur = await recordPlatformUsage(this.deps.sql, {
      feature,
      purpose: "embeddings",
      provider: `platform:${client.host}`,
      model: client.model,
      inputTokens: tokens,
      servedBy: client.servedBy,
    });
    return { vectors: vectors.map(normalise), costEur };
  }

  /** A page's text as Markdown, and what it says about itself. */
  private async markdownOf(url: string, page: Fetched): Promise<{ markdown: string; meta: PageMeta }> {
    const meta: PageMeta = {
      title: null,
      publisher: new URL(page.url).hostname,
      publishedAt: null,
      language: null,
      license: null,
    };
    if (/html/.test(page.contentType)) {
      const html = page.body.toString("utf8");
      return { markdown: htmlToMarkdown(html), meta: pageMeta(html, page.url) };
    }
    if (/pdf/.test(page.contentType)) {
      if (!this.deps.docling) throw new Error("PDFs need Docling (DOCLING_URL)");
      // A run waits for one PDF at most this long; a larger one is left out as failed (ADR 0138).
      const markdown = await this.deps.docling.toMarkdown(page.body, `${contentHash(url).slice(0, 12)}.pdf`, {
        timeoutMs: PDF_MS,
      });
      return { markdown, meta: { ...meta, title: /^#\s+(.+)$/m.exec(markdown)?.[1]?.trim().slice(0, 300) ?? null } };
    }
    return { markdown: page.body.toString("utf8"), meta };
  }

  /**
   * Reads a page for the work at hand (ADR 0160, 0242): its passages, under the site rules, and
   * nothing of it stored. Null when it can't be read.
   */
  async readOnce(
    rawUrl: string,
    opts: { language?: string | null } = {},
  ): Promise<{
    url: string;
    title: string | null;
    trust: SourceTrust;
    license: SourceLicense;
    viaProxy: boolean;
    passages: { id: string; heading: string; text: string }[];
  } | null> {
    await this.refreshTrust();
    const url = normaliseUrl(rawUrl);
    const given = this.givenText(url);
    if (given) {
      const pieces = splitMarkdown(given.markdown).filter((p) => p.text.length >= 40);
      const cls = classify(url, given.meta.license);
      return {
        url,
        title: given.meta.title,
        trust: given.trust ?? cls.trust,
        license: cls.license,
        viaProxy: false,
        passages: pieces.map((p, i) => ({ id: `transient-${i}`, heading: p.heading, text: p.text })),
      };
    }
    const outcome = await readPage(url, this.site, this.limits, opts.language, this.deps.proxy);
    if (!outcome.ok) return null;
    try {
      const { markdown, meta } = await this.markdownOf(url, outcome.page);
      const pieces = splitMarkdown(markdown).filter((p) => p.text.length >= 40);
      const cls = classify(url, meta.license);
      return {
        url,
        title: meta.title,
        trust: cls.trust,
        license: cls.license,
        viaProxy: Boolean(outcome.viaProxy),
        passages: pieces.map((p, i) => ({ id: `transient-${i}`, heading: p.heading, text: p.text })),
      };
    } catch {
      return null;
    }
  }

  /**
   * What a page is now, for the topic kits' source register (ADR 0228): its title, trust and licence
   * and a hash of its text, or why it can't be read. Nothing of its text is kept.
   */
  async inspect(
    rawUrl: string,
  ): Promise<
    | { ok: true; title: string | null; trust: SourceTrust; license: SourceLicense; hash: string }
    | { ok: false; reason: string }
  > {
    await this.refreshTrust();
    const url = normaliseUrl(rawUrl);
    const outcome = await readPage(url, this.site, this.limits, null, this.deps.proxy);
    if (!outcome.ok) return { ok: false, reason: outcome.reason };
    try {
      const { markdown, meta } = await this.markdownOf(url, outcome.page);
      const cls = classify(url, meta.license);
      return { ok: true, title: meta.title, trust: cls.trust, license: cls.license, hash: contentHash(markdown) };
    } catch {
      return { ok: false, reason: "failed" };
    }
  }

  /**
   * The addresses a page links to on its own site, for a section a person gave a topic kit (ADR 0230).
   * Read under the same rules as any page; nothing of it is kept.
   */
  async links(rawUrl: string): Promise<string[]> {
    const url = normaliseUrl(rawUrl);
    const outcome = await readPage(url, this.site, this.limits, null, this.deps.proxy);
    if (!outcome.ok || !/html/.test(outcome.page.contentType)) return [];
    const base = new URL(outcome.page.url);
    const found = new Set<string>();
    for (const m of outcome.page.body.toString("utf8").matchAll(/<a\s[^>]*href\s*=\s*["']([^"'#]+)/gi)) {
      try {
        const u = new URL(m[1]!, base);
        if (u.origin === base.origin && /^https?:$/.test(u.protocol)) found.add(normaliseUrl(u.toString()));
      } catch {
        // not an address
      }
    }
    return [...found];
  }
}
