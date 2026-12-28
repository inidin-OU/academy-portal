// Knowledge APIs of open sources (Wikipedia, EUR-Lex, OpenAlex, Microsoft Learn and others): hits with their licence.
import type { KnowledgeApiKind, SourceLicense, SourceTrust, TopicDomain } from "@academy/contracts";
import type { PlatformKms } from "../crypto/kms.js";
import type { Sql } from "../db/client.js";
import { htmlToMarkdown } from "./extract.js";
import { FETCH_AGENT } from "./fetch.js";
import { KNOWLEDGE_APIS } from "./api-catalogue.js";
import { DEFAULT_API_URLS, EU3, keywords, textOf, type KnowledgeApiUrls, type Row } from "./api-urls.js";
import { warnIgnored } from "../logging/ignored.js";
/** A Learn article whose page or licence can't be checked: it is left out, not the whole source. */
const licenceUnchecked = warnIgnored("commons.learn-licence", "a Learn article left out, unchecked", false);

/**
 * Knowledge sources by API (ADR 0168). Some sources answer through an interface of their own, under
 * terms that allow our use, and better than a web search finds them: Wikipedia, EUR-Lex (Cellar),
 * federal law, OpenAlex, CISA's catalogue of exploited vulnerabilities, Europe PMC. Each is switched
 * on by the platform's team, with its key or contact, languages, fields, trust and rate. A source
 * answers a question with pages: with their text (kept for the run, so the page isn't fetched again)
 * or as addresses to read as any page. The catalogue also lists the sources a review of such APIs
 * found, with their verdict and conditions, so the team sees what comes next and what is barred.
 */

/** A page a source found: its text when the source gave it, its licence and trust as the source states them. */
export interface ApiHit {
  url: string;
  title: string;
  markdown?: string;
  license?: SourceLicense;
  trust?: SourceTrust;
}

export { KNOWLEDGE_APIS } from "./api-catalogue.js";
export { DEFAULT_API_URLS, type KnowledgeApiUrls } from "./api-urls.js";

/** The open sources' APIs the platform has switched on: searched for a question, with their licences checked. */
export class KnowledgeApis {
  private rows: { at: number; list: Row[] } | null = null;
  private last = new Map<KnowledgeApiKind, number>();
  /** A public repository's licence (SPDX id or null), checked once a day. */
  private repoLicense = new Map<string, { at: number; spdx: string | null }>();
  private kev: {
    at: number;
    list: {
      cveID: string;
      vendorProject: string;
      product: string;
      vulnerabilityName: string;
      shortDescription: string;
      requiredAction: string;
      dateAdded: string;
      notes?: string;
    }[];
  } | null = null;

  constructor(
    private readonly deps: {
      sql: Sql;
      kms: PlatformKms;
      urls?: KnowledgeApiUrls;
      log?: { warn(obj: unknown, msg?: string): void };
    },
  ) {}

  private get urls(): KnowledgeApiUrls {
    return this.deps.urls ?? DEFAULT_API_URLS;
  }

  private async settings(): Promise<Row[]> {
    if (this.rows && Date.now() - this.rows.at < 60_000) return this.rows.list;
    const list = await this.deps.sql<
      Row[]
    >`select kind, enabled, api_key, contact, settings, updated_at from commons_api_sources`;
    this.rows = { at: Date.now(), list };
    return list;
  }

  /**
   * The switched-on sources for a run's field and language, each asked once for a question, within
   * its rate; what fails is logged and left out. Their pages come first: they are chosen, not ranked.
   */
  async search(query: string, opts: { domain: string; language: string; limit?: number }): Promise<ApiHit[]> {
    const rows = await this.settings();
    const out: ApiHit[] = [];
    for (const e of KNOWLEDGE_APIS.filter((x) => x.status === "available")) {
      const r = rows.find((x) => x.kind === e.kind);
      if (!r?.enabled) continue;
      const fields = r.settings.fields ?? e.fields;
      const languages = r.settings.languages ?? e.languages;
      if (fields && !fields.includes(opts.domain as TopicDomain)) continue;
      // A source in other languages still serves, in its first language (English sources for German courses).
      const language = languages.includes(opts.language) ? opts.language : languages[0]!;
      const perMinute = r.settings.perMinute ?? e.perMinute;
      const wait = (this.last.get(e.kind) ?? 0) + 60_000 / perMinute - Date.now();
      if (wait > 0) await new Promise((res) => setTimeout(res, Math.min(wait, 5000)));
      this.last.set(e.kind, Date.now());
      try {
        const key = r.apiKey ? this.deps.kms.openSecret(r.apiKey) : null;
        const hits = await this.ask(e.kind, query, { language, key, contact: r.contact, limit: opts.limit ?? 2 });
        const trust = r.settings.trust ?? e.trust;
        out.push(...hits.map((h) => ({ ...h, trust: h.trust ?? trust })));
      } catch (err) {
        this.deps.log?.warn(
          { source: e.kind, err: err instanceof Error ? err.message : String(err) },
          "knowledge api failed",
        );
      }
    }
    return out;
  }

  private agent(contact: string | null) {
    return contact ? `${FETCH_AGENT.replace(/\)$/, "")}; ${contact})` : FETCH_AGENT;
  }

  private async get(
    url: string,
    contact: string | null,
    accept = "application/json",
    extra: Record<string, string> = {},
  ): Promise<Response> {
    const res = await fetch(url, {
      headers: { "user-agent": this.agent(contact), accept, ...extra },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status}`);
    return res;
  }

  private async ask(
    kind: KnowledgeApiKind,
    query: string,
    o: { language: string; key: string | null; contact: string | null; limit: number },
  ): Promise<ApiHit[]> {
    switch (kind) {
      case "wikipedia":
        return this.wikipedia(query, o);
      case "eurlex":
        return this.eurlex(query, o);
      case "gesetze":
        return this.gesetze(query, o);
      case "openalex":
        return this.openalex(query, o);
      case "cisa_kev":
        return this.cisaKev(query, o);
      case "europepmc":
        return this.europepmc(query, o);
      case "google_devknowledge":
        return this.googleKnowledge(query, o);
      case "microsoft_learn":
        return this.microsoftLearn(query, o);
      default:
        return [];
    }
  }

  /** Wikipedia's REST search in the course's language, each page's text as HTML made Markdown (CC BY-SA). */
  private async wikipedia(
    query: string,
    o: { language: string; contact: string | null; limit: number },
  ): Promise<ApiHit[]> {
    const base = this.urls.wikipedia(o.language);
    const found = (await (
      await this.get(`${base}/w/rest.php/v1/search/page?q=${encodeURIComponent(query)}&limit=${o.limit}`, o.contact)
    ).json()) as { pages?: { key: string; title: string }[] };
    const out: ApiHit[] = [];
    for (const p of (found.pages ?? []).slice(0, o.limit)) {
      const html = await (
        await this.get(`${base}/w/rest.php/v1/page/${encodeURIComponent(p.key)}/html`, o.contact, "text/html")
      ).text();
      out.push({
        url: `${base}/wiki/${encodeURIComponent(p.key)}`,
        title: p.title,
        markdown: htmlToMarkdown(html),
        license: "cc_by_sa",
      });
    }
    return out;
  }

  /** EUR-Lex through Cellar: regulations and directives whose title has the query's words, as XHTML in the language. */
  private async eurlex(
    query: string,
    o: { language: string; contact: string | null; limit: number },
  ): Promise<ApiHit[]> {
    const words = keywords(query, 2);
    if (!words.length) return [];
    const lang = EU3[o.language] ?? "ENG";
    const contains = words.map((w) => `"${w.replace(/["\\]/g, "")}"`).join(" AND ");
    const sparql = `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT DISTINCT ?celex ?title WHERE {
  ?work cdm:resource_legal_id_celex ?celex .
  ?exp cdm:expression_belongs_to_work ?work ; cdm:expression_title ?title ; cdm:expression_uses_language <http://publications.europa.eu/resource/authority/language/${lang}> .
  ?title bif:contains '${contains.replace(/'/g, "")}' .
  FILTER(REGEX(STR(?celex), "^3[0-9]{4}[RL]"))
} ORDER BY DESC(?celex) LIMIT ${o.limit}`;
    const res = (await (
      await this.get(
        `${this.urls.cellarSparql}?query=${encodeURIComponent(sparql)}`,
        o.contact,
        "application/sparql-results+json",
      )
    ).json()) as {
      results?: { bindings?: { celex: { value: string }; title: { value: string } }[] };
    };
    const out: ApiHit[] = [];
    for (const b of res.results?.bindings ?? []) {
      const celex = b.celex.value;
      const xhtml = await (
        await this.get(`${this.urls.cellarResource}/celex/${celex}`, o.contact, "application/xhtml+xml", {
          "accept-language": lang.toLowerCase(),
        })
      ).text();
      out.push({
        url: `https://eur-lex.europa.eu/legal-content/${o.language.toUpperCase()}/TXT/?uri=CELEX:${celex}`,
        title: b.title.value.slice(0, 300),
        markdown: htmlToMarkdown(xhtml),
        license: "official_work",
        trust: "official",
      });
    }
    return out;
  }

  /** Federal law: the laws whose title has the query's words, by their full text page (read as any page). */
  private async gesetze(query: string, o: { contact: string | null; limit: number }): Promise<ApiHit[]> {
    const words = keywords(query, 3);
    if (!words.length) return [];
    const toc = await (await this.get(`${this.urls.gesetze}/gii-toc.xml`, o.contact, "application/xml")).text();
    const items = [...toc.matchAll(/<item>\s*<title>([^<]+)<\/title>\s*<link>([^<]+)<\/link>/g)].map((m) => ({
      title: m[1]!.replace(/&quot;/g, '"').replace(/&amp;/g, "&"),
      link: m[2]!,
    }));
    const scored = items
      .map((it) => ({ it, score: words.filter((w) => it.title.toLowerCase().includes(w)).length }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.it.title.length - b.it.title.length)
      .slice(0, o.limit);
    const out: ApiHit[] = [];
    for (const { it } of scored) {
      const dir = it.link
        .replace(/^http:/, "https:")
        .replace(/\/xml\.zip$/, "/")
        .replace(/^https:\/\/www\.gesetze-im-internet\.de/, this.urls.gesetze);
      const index = await (await this.get(dir, o.contact, "text/html")).text();
      const full = /href="(BJNR[0-9A-Z]+\.html)"/.exec(index)?.[1];
      if (full) out.push({ url: `${dir}${full}`, title: it.title, license: "official_work", trust: "official" });
    }
    return out;
  }

  /** OpenAlex: open works under CC BY or CC0, by their open location (read as any page). */
  private async openalex(
    query: string,
    o: { key: string | null; contact: string | null; limit: number },
  ): Promise<ApiHit[]> {
    const params = new URLSearchParams({
      search: query,
      filter: "open_access.is_oa:true,best_oa_location.license:cc-by|cc0",
      per_page: String(o.limit),
      select: "id,title,best_oa_location",
    });
    if (o.key) params.set("api_key", o.key);
    if (o.contact) params.set("mailto", o.contact);
    const res = (await (await this.get(`${this.urls.openalex}/works?${params}`, o.contact)).json()) as {
      results?: {
        title: string;
        best_oa_location?: {
          landing_page_url?: string | null;
          pdf_url?: string | null;
          license?: string | null;
        } | null;
      }[];
    };
    return (res.results ?? []).flatMap((w) => {
      const loc = w.best_oa_location;
      const url = loc?.landing_page_url ?? loc?.pdf_url;
      return url
        ? [
            {
              url,
              title: w.title,
              license: loc?.license === "cc0" ? ("cc0" as const) : ("cc_by" as const),
              trust: "expert" as const,
            },
          ]
        : [];
    });
  }

  /** CISA's catalogue of exploited vulnerabilities (CC0), read once a day; the entries matching the query as one text. */
  private async cisaKev(query: string, o: { contact: string | null; limit: number }): Promise<ApiHit[]> {
    if (!this.kev || Date.now() - this.kev.at > 86_400_000) {
      const data = (await (await this.get(this.urls.cisaKev, o.contact)).json()) as {
        vulnerabilities?: NonNullable<KnowledgeApis["kev"]>["list"];
      };
      this.kev = { at: Date.now(), list: data.vulnerabilities ?? [] };
    }
    const words = keywords(query, 4);
    const matching = this.kev.list
      .filter((v) =>
        words.some((w) =>
          `${v.vendorProject} ${v.product} ${v.vulnerabilityName} ${v.shortDescription}`.toLowerCase().includes(w),
        ),
      )
      .slice(0, 10 * o.limit);
    return matching.slice(0, o.limit).map((v) => ({
      url: `https://www.cisa.gov/known-exploited-vulnerabilities-catalog?search_api_fulltext=${v.cveID}`,
      title: `${v.cveID}: ${v.vulnerabilityName}`,
      markdown: `# ${v.cveID}: ${v.vulnerabilityName}\n\n${v.vendorProject} ${v.product}. ${v.shortDescription}\n\nRequired action: ${v.requiredAction} (added to the catalogue on ${v.dateAdded}).`,
      license: "cc0" as const,
      trust: "official" as const,
    }));
  }

  /**
   * Google's developer documentation (Firebase, Android, Google Cloud, Chrome …) through the Developer
   * Knowledge API: the chunks a query finds, each page once with its whole Markdown (CC BY 4.0).
   */
  private async googleKnowledge(
    query: string,
    o: { key: string | null; contact: string | null; limit: number },
  ): Promise<ApiHit[]> {
    if (!o.key) throw new Error("Google Developer Knowledge needs a key");
    const base = this.urls.googleKnowledge;
    const key = { "x-goog-api-key": o.key };
    const found = (await (
      await this.get(
        `${base}/v1/documents:searchDocumentChunks?query=${encodeURIComponent(query.slice(0, 500))}&pageSize=10`,
        o.contact,
        "application/json",
        key,
      )
    ).json()) as {
      results?: { parent: string }[];
    };
    const parents = [...new Set((found.results ?? []).map((r) => r.parent))].slice(0, o.limit);
    const out: ApiHit[] = [];
    for (const name of parents) {
      const doc = (await (
        await this.get(
          `${base}/v1/${name.split("/").map(encodeURIComponent).join("/")}`,
          o.contact,
          "application/json",
          key,
        )
      ).json()) as { uri?: string; title?: string; content?: string };
      if (doc.uri && doc.content)
        out.push({
          url: doc.uri,
          title: doc.title ?? doc.uri,
          markdown: doc.content,
          license: "cc_by",
          trust: "official",
        });
    }
    return out;
  }

  /**
   * Microsoft Learn through its MCP server (streamable HTTP; no API, its tools may change, so they are
   * listed first). Only articles published in a public MicrosoftDocs repository under CC BY 4.0 are
   * taken: the Learn terms otherwise allow personal, non-commercial use only.
   */
  private async microsoftLearn(query: string, o: { contact: string | null; limit: number }): Promise<ApiHit[]> {
    const mcp = await this.mcpSession(this.urls.learnMcp, o.contact);
    const tools =
      ((await mcp.call("tools/list", {})) as { tools?: { name: string }[] }).tools?.map((t) => t.name) ?? [];
    if (!tools.includes("microsoft_docs_search")) throw new Error("the Learn MCP server has no microsoft_docs_search");
    const found = textOf(
      await mcp.call("tools/call", { name: "microsoft_docs_search", arguments: { query: query.slice(0, 500) } }),
    );
    let results: { title?: string; contentUrl?: string; url?: string }[] = [];
    try {
      const parsed = JSON.parse(found) as { results?: typeof results } | typeof results;
      results = Array.isArray(parsed) ? parsed : (parsed.results ?? []);
    } catch {
      results = [...found.matchAll(/https:\/\/learn\.microsoft\.com\/[^\s)"']+/g)].map((m) => ({ contentUrl: m[0] }));
    }
    const urls = [...new Set(results.map((r) => (r.contentUrl ?? r.url ?? "").split("#")[0]!).filter(Boolean))];
    const out: ApiHit[] = [];
    for (const url of urls) {
      if (out.length >= o.limit) break;
      // An article whose page or licence can't be checked is left out, not the whole source.
      if (!(await this.learnIsFree(url, o.contact).catch(licenceUnchecked))) continue;
      const title = results.find((r) => (r.contentUrl ?? r.url ?? "").startsWith(url))?.title ?? url;
      let markdown: string | undefined;
      if (tools.includes("microsoft_docs_fetch"))
        markdown =
          textOf(await mcp.call("tools/call", { name: "microsoft_docs_fetch", arguments: { url } })) || undefined;
      out.push({ url, title, markdown, license: "cc_by", trust: "official" });
    }
    return out;
  }

  /**
   * Whether a Learn article is published under CC BY 4.0: the page names its source file; the public
   * MicrosoftDocs repository (without "-pr") must have the file and the licence CC-BY-4.0.
   */
  private async learnIsFree(url: string, contact: string | null): Promise<boolean> {
    const res = await this.get(url, contact, "text/html");
    const head = (await res.text()).slice(0, 200_000);
    const git =
      /<meta\s+name="original_content_git_url"\s+content="https:\/\/github\.com\/(MicrosoftDocs)\/([\w.-]+?)(?:-pr)?\/blob\/[^/]+\/([^"]+)"/i.exec(
        head,
      );
    if (!git) return false;
    const repo = `${git[1]}/${git[2]}`;
    let known = this.repoLicense.get(repo);
    if (!known || Date.now() - known.at > 86_400_000) {
      const r = await fetch(`${this.urls.githubApi}/repos/${repo}/license`, {
        headers: { "user-agent": this.agent(contact), accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(20_000),
      });
      const spdx = r.ok ? (((await r.json()) as { license?: { spdx_id?: string } }).license?.spdx_id ?? null) : null;
      known = { at: Date.now(), spdx };
      this.repoLicense.set(repo, known);
    }
    if (known.spdx !== "CC-BY-4.0") return false;
    const file = await fetch(`${this.urls.githubRaw}/${repo}/HEAD/${git[3]}`, {
      method: "HEAD",
      headers: { "user-agent": this.agent(contact) },
      signal: AbortSignal.timeout(20_000),
    });
    return file.ok;
  }

  /** A session with an MCP server over streamable HTTP: initialize, then JSON-RPC calls (answers as JSON or as an event stream). */
  private async mcpSession(
    url: string,
    contact: string | null,
  ): Promise<{ call(method: string, params: unknown): Promise<unknown> }> {
    let session: string | null = null;
    let id = 0;
    const post = async (body: Record<string, unknown>): Promise<unknown> => {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "user-agent": this.agent(contact),
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...(session ? { "mcp-session-id": session } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", ...body }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status}`);
      session = res.headers.get("mcp-session-id") ?? session;
      if (!("id" in body)) return null;
      const text = await res.text();
      const messages = /event-stream/.test(res.headers.get("content-type") ?? "")
        ? text
            .split(/\r?\n/)
            .filter((l) => l.startsWith("data:"))
            .map((l) => JSON.parse(l.slice(5)) as { id?: number; result?: unknown; error?: { message: string } })
        : [JSON.parse(text) as { id?: number; result?: unknown; error?: { message: string } }];
      const answer = messages.find((m) => m.id === body.id);
      if (!answer) throw new Error("the MCP server didn't answer");
      if (answer.error) throw new Error(`MCP: ${answer.error.message}`);
      return answer.result;
    };
    await post({
      id: ++id,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "academy-knowledge", version: "1" },
      },
    });
    await post({ method: "notifications/initialized" });
    return { call: (method, params) => post({ id: ++id, method, params }) };
  }

  /** Europe PMC: open-access articles under CC BY or CC0, with their full text. */
  private async europepmc(query: string, o: { contact: string | null; limit: number }): Promise<ApiHit[]> {
    const q = `(${query}) AND OPEN_ACCESS:y AND (LICENSE:"cc by" OR LICENSE:"cc0")`;
    const res = (await (
      await this.get(
        `${this.urls.europepmc}/search?query=${encodeURIComponent(q)}&format=json&pageSize=${o.limit}&resultType=lite`,
        o.contact,
      )
    ).json()) as {
      resultList?: { result?: { pmcid?: string; title: string; license?: string }[] };
    };
    const out: ApiHit[] = [];
    for (const r of (res.resultList?.result ?? []).filter((x) => x.pmcid)) {
      const xml = await (
        await this.get(`${this.urls.europepmc}/${r.pmcid}/fullTextXML`, o.contact, "application/xml")
      ).text();
      out.push({
        url: `https://europepmc.org/article/PMC/${r.pmcid}`,
        title: r.title,
        markdown: htmlToMarkdown(xml),
        license: /cc0/i.test(r.license ?? "") ? "cc0" : "cc_by",
        trust: "expert",
      });
    }
    return out;
  }
}
