import type { KnowledgeProviderTest, KnowledgeProviderView, SaveKnowledgeProviderRequest } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";
import { withTenant } from "../db/client.js";
import { consoleHas } from "../db/console-schema.js";
import type { Keyring } from "../crypto/keyring.js";
import { HttpError, notFound } from "../errors.js";
import { outboundFetch } from "../integrations/http.js";
import type { PlatformKms } from "../crypto/kms.js";
import { tenantPeriodStartSql } from "../time/customer.js";
import { operationPeriod } from "../time/operation.js";
import { inPeriodSql } from "../time/sql.js";

/**
 * Knowledge providers by API (ADR 0232): sources the platform or an organisation buys or subscribes
 * to, asked through their own interface: REST (a GET or POST search, the answer's fields by dot
 * path) or an MCP server (a search tool, optionally a fetch tool). The platform's providers are its
 * own (no tenant, the owner connection); an organisation's are behind row security and their keys
 * under its keyring. Content is read for the work at hand and never kept; each call's cost is
 * recorded for the month's cap.
 */

const SECRET_FIELD = "knowledge_providers.secret";
/**
 * Where a scope's providers and their calls are: the platform's in the console's tables (ADR 0467), an
 * organisation's in the portal's tables of the same names (behind row security).
 */
const providersOf = (tenantId: string | null) => (tenantId ? "knowledge_providers" : "platform.knowledge_providers");
const callsOf = (tenantId: string | null) =>
  tenantId ? "knowledge_provider_calls" : "platform.knowledge_provider_calls";
const MAX_HITS = 8;
const TEXT_CHARS = 30_000;
const TIMEOUT_MS = 30_000;

interface Row {
  id: string;
  tenantId: string | null;
  name: string;
  protocol: "rest" | "mcp";
  endpoint: string;
  authHeader: string | null;
  secret: string | null;
  config: Record<string, unknown>;
  rights: string;
  duties: string[];
  cautions: string | null;
  termsUrl: string | null;
  contract: string | null;
  trust: string;
  languages: string[];
  enabled: boolean;
  costPerCall: string;
  monthlyEur: string | null;
  calls: number;
  spentEur: string;
  updatedAt: Date;
}

/** A provider's result for the work at hand, with what its contract allows and asks. */
export interface ProviderHit {
  url: string;
  title: string;
  text: string;
  provider: {
    id: string;
    name: string;
    rights: string;
    duties: string[];
    cautions: string | null;
    termsUrl: string | null;
    trust: string;
  };
}

/** A value at a dot path ("data.items", "0.title"); "" is the value itself. */
export function pick(value: unknown, path: string): unknown {
  if (!path) return value;
  let at: unknown = value;
  for (const part of path.split(".")) {
    if (at === null || typeof at !== "object") return undefined;
    at = (at as Record<string, unknown>)[part];
  }
  return at;
}

const asText = (v: unknown): string =>
  typeof v === "string" ? v : typeof v === "number" ? String(v) : v && typeof v === "object" ? JSON.stringify(v) : "";

/** A provider's answer as hits: its list, each with title, address and text. */
export function hitsOf(
  answer: unknown,
  map: { resultsPath: string; titlePath: string; urlPath: string; textPath: string },
): { url: string; title: string; text: string }[] {
  const list = pick(answer, map.resultsPath);
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => ({
      url: asText(pick(item, map.urlPath)).trim(),
      title: asText(pick(item, map.titlePath)).trim().slice(0, 300),
      text: asText(pick(item, map.textPath)).slice(0, TEXT_CHARS),
    }))
    .filter((h) => /^https?:\/\//.test(h.url) && h.text.trim().length > 0)
    .slice(0, MAX_HITS);
}

type Scope = { tenantId: string; tx: Tx } | null;

export class KnowledgeProviders {
  constructor(
    private readonly deps: {
      sql: Sql;
      kms: PlatformKms;
      keyring: Keyring;
      log?: { warn(obj: unknown, msg?: string): void };
      /** Public addresses only (outboundFetch); tests give their own. */
      fetch?: typeof outboundFetch;
    },
  ) {}

  private get fetch(): typeof outboundFetch {
    return this.deps.fetch ?? outboundFetch;
  }

  private async rows(
    db: Sql | Tx,
    tenantId: string | null,
    where: { id?: string; enabled?: boolean } = {},
  ): Promise<Row[]> {
    // The platform's providers are the console's: none without it.
    if (!tenantId && !(await consoleHas(db, "knowledge_providers"))) return [];
    // The platform's providers count the platform's month (ADR 0535, stage 1); an organisation's its own (stage 2).
    const month = tenantId
      ? db`k.at >= ${tenantPeriodStartSql(db, "month", tenantId)}`
      : inPeriodSql(db, "k.at", operationPeriod("month"));
    return db<Row[]>`
      select p.*, coalesce(c.calls, 0)::int as calls, coalesce(c.spent, 0) as spent_eur
      from ${db(providersOf(tenantId))} p
      left join lateral (select count(*) as calls, sum(cost_eur) as spent from ${db(callsOf(tenantId))} k where k.provider_id = p.id and ${month}) c on true
      where ${tenantId ? db`p.tenant_id = ${tenantId}` : db`p.tenant_id is null`}
        and ${where.id ? db`p.id = ${where.id}` : db`true`} and ${where.enabled ? db`p.enabled` : db`true`}
      order by p.name
    `;
  }

  private view(r: Row): KnowledgeProviderView {
    const config = r.config as never;
    return {
      id: r.id,
      name: r.name,
      protocol: r.protocol,
      endpoint: r.endpoint,
      authHeader: r.authHeader,
      hasSecret: Boolean(r.secret),
      rest: r.protocol === "rest" ? config : null,
      mcp: r.protocol === "mcp" ? config : null,
      rights: r.rights,
      duties: r.duties,
      cautions: r.cautions,
      termsUrl: r.termsUrl,
      contract: r.contract,
      trust: r.trust,
      languages: r.languages,
      enabled: r.enabled,
      costPerCall: Number(r.costPerCall),
      monthlyEur: r.monthlyEur === null ? null : Number(r.monthlyEur),
      calls: r.calls,
      spentEur: Number(r.spentEur),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  /** In the platform's scope (null) on the owner connection, or in an organisation's transaction. */
  private within<T>(tenantId: string | null, fn: (db: Sql | Tx, scope: Scope) => Promise<T>): Promise<T> {
    return tenantId
      ? withTenant(this.deps.sql, { tenantId }, (tx) => fn(tx, { tenantId, tx }))
      : fn(this.deps.sql, null);
  }

  /** Only an organisation's key is sealed here: the platform's providers are kept by the admin console. */
  private async seal(scope: NonNullable<Scope>, plain: string): Promise<string> {
    return this.deps.keyring.encrypt(scope.tx, scope.tenantId, SECRET_FIELD, plain);
  }

  private async open(scope: Scope, stored: string): Promise<string> {
    return scope
      ? this.deps.keyring.decrypt(scope.tx, scope.tenantId, SECRET_FIELD, stored)
      : this.deps.kms.openSecret(Buffer.from(stored, "base64"));
  }

  async list(tenantId: string | null): Promise<KnowledgeProviderView[]> {
    return this.within(tenantId, async (db) => (await this.rows(db, tenantId)).map((r) => this.view(r)));
  }

  /** An organisation's provider; the platform's are kept by the admin console. */
  async save(
    tenantId: string,
    id: string | null,
    body: SaveKnowledgeProviderRequest,
    by: string | null,
  ): Promise<KnowledgeProviderView> {
    return withTenant(this.deps.sql, { tenantId }, async (db) => {
      const scope = { tenantId, tx: db };
      const config = body.protocol === "rest" ? body.rest! : body.mcp!;
      const secret = body.secret === undefined ? undefined : body.secret ? await this.seal(scope, body.secret) : null;
      const values = {
        name: body.name,
        protocol: body.protocol,
        endpoint: body.endpoint,
        auth_header: body.authHeader ?? null,
        config: db.json(config as never),
        rights: body.rights,
        duties: body.duties,
        cautions: body.cautions ?? null,
        terms_url: body.termsUrl ?? null,
        contract: body.contract ?? null,
        trust: body.trust,
        languages: body.languages,
        enabled: body.enabled,
        cost_per_call: body.costPerCall,
        monthly_eur: body.monthlyEur ?? null,
      };
      let saved: string | undefined;
      if (id) {
        const [r] = await db<{ id: string }[]>`
          update knowledge_providers set ${db(values)}, ${secret === undefined ? db`updated_at = now()` : db`secret = ${secret}, updated_at = now()`}
          where id = ${id} and tenant_id = ${tenantId}
          returning id
        `;
        if (!r) throw notFound("knowledge provider");
        saved = r.id;
      } else {
        const [r] = await db<{ id: string }[]>`
          insert into knowledge_providers ${db({ ...values, tenant_id: tenantId, secret: secret ?? null, created_by: by })} returning id
        `;
        saved = r!.id;
      }
      return this.view((await this.rows(db, tenantId, { id: saved }))[0]!);
    });
  }

  async remove(tenantId: string, id: string): Promise<void> {
    await withTenant(this.deps.sql, { tenantId }, async (db) => {
      const gone = await db`delete from knowledge_providers where id = ${id} and tenant_id = ${tenantId}`;
      if (!gone.count) throw notFound("knowledge provider");
    });
  }

  /** A test search: what comes back, or why nothing does; recorded like any call, nothing of it kept. */
  async test(tenantId: string | null, id: string, query: string): Promise<KnowledgeProviderTest> {
    return this.within(tenantId, async (db, scope) => {
      const [row] = await this.rows(db, tenantId, { id });
      if (!row) throw notFound("knowledge provider");
      try {
        const hits = await this.ask(db, scope, row, query);
        return { ok: true, error: null, hits: hits.map((h) => ({ title: h.title, url: h.url, chars: h.text.length })) };
      } catch (err) {
        return { ok: false, error: (err instanceof Error ? err.message : String(err)).slice(0, 500), hits: [] };
      }
    });
  }

  /**
   * Asks the switched-on providers of a scope for a question, each within its month's cap and
   * language; what fails is logged and left out.
   */
  async search(tenantId: string | null, query: string, language: string | null): Promise<ProviderHit[]> {
    return this.within(tenantId, async (db, scope) => {
      const out: ProviderHit[] = [];
      for (const row of await this.rows(db, tenantId, { enabled: true })) {
        if (row.languages.length && language && !row.languages.includes(language)) continue;
        if (row.monthlyEur !== null && Number(row.spentEur) + Number(row.costPerCall) > Number(row.monthlyEur))
          continue;
        try {
          const provider = {
            id: row.id,
            name: row.name,
            rights: row.rights,
            duties: row.duties,
            cautions: row.cautions,
            termsUrl: row.termsUrl,
            trust: row.trust,
          };
          for (const h of await this.ask(db, scope, row, query)) out.push({ ...h, provider });
        } catch (err) {
          this.deps.log?.warn(
            { err: err instanceof Error ? err.message : err, provider: row.name },
            "knowledge provider failed",
          );
        }
      }
      return out;
    });
  }

  private async ask(
    db: Sql | Tx,
    scope: Scope,
    row: Row,
    query: string,
  ): Promise<{ url: string; title: string; text: string }[]> {
    const headers: Record<string, string> = {
      accept: "application/json, text/event-stream",
      "user-agent": "Academy-Knowledge/1",
    };
    if (row.authHeader && row.secret) headers[row.authHeader] = await this.open(scope, row.secret);
    let hits: { url: string; title: string; text: string }[] = [];
    try {
      hits = row.protocol === "rest" ? await this.rest(row, headers, query) : await this.mcp(row, headers, query);
      return hits;
    } finally {
      // Every call counts against the month's cap, a failed one too.
      await db`insert into ${db(callsOf(row.tenantId))} (provider_id, tenant_id, cost_eur, hits) values (${row.id}, ${row.tenantId}, ${row.costPerCall}, ${hits.length})`;
    }
  }

  private async rest(
    row: Row,
    headers: Record<string, string>,
    query: string,
  ): Promise<{ url: string; title: string; text: string }[]> {
    const c = row.config as {
      method: "GET" | "POST";
      queryParam: string;
      params: Record<string, string>;
      resultsPath: string;
      titlePath: string;
      urlPath: string;
      textPath: string;
    };
    const url = new URL(row.endpoint);
    let body: string | undefined;
    if (c.method === "GET") {
      for (const [k, v] of Object.entries(c.params ?? {})) url.searchParams.set(k, v);
      url.searchParams.set(c.queryParam, query);
    } else {
      body = JSON.stringify({ ...c.params, [c.queryParam]: query });
      headers["content-type"] = "application/json";
    }
    const res = await this.fetch(url, {
      method: c.method,
      headers,
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "error",
    });
    if (!res.ok) throw new HttpError(502, "knowledge_provider_failed", `${row.name} answered ${res.status}`);
    return hitsOf(await res.json(), c);
  }

  /** An MCP server over streamable HTTP: initialize, the search tool, and the fetch tool for each result's text where there is one. */
  private async mcp(
    row: Row,
    headers: Record<string, string>,
    query: string,
  ): Promise<{ url: string; title: string; text: string }[]> {
    const c = row.config as {
      searchTool: string;
      queryArg: string;
      fetchTool?: string;
      urlArg: string;
      resultsPath: string;
      titlePath: string;
      urlPath: string;
      textPath: string;
    };
    let session: string | null = null;
    let next = 0;
    const post = async (body: Record<string, unknown>): Promise<unknown> => {
      const res = await this.fetch(row.endpoint, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json", ...(session ? { "mcp-session-id": session } : {}) },
        body: JSON.stringify({ jsonrpc: "2.0", ...body }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: "error",
      });
      if (!res.ok) throw new HttpError(502, "knowledge_provider_failed", `${row.name} answered ${res.status}`);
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
      if (!answer) throw new HttpError(502, "knowledge_provider_failed", `${row.name} didn't answer`);
      if (answer.error) throw new HttpError(502, "knowledge_provider_failed", `${row.name}: ${answer.error.message}`);
      return answer.result;
    };
    const textOf = (result: unknown) =>
      ((result as { content?: { type: string; text?: string }[] })?.content ?? [])
        .filter((p) => p.type === "text")
        .map((p) => p.text ?? "")
        .join("\n");
    await post({
      id: ++next,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "academy-knowledge", version: "1" },
      },
    });
    await post({ method: "notifications/initialized" });
    const found = textOf(
      await post({
        id: ++next,
        method: "tools/call",
        params: { name: c.searchTool, arguments: { [c.queryArg]: query } },
      }),
    );
    let parsed: unknown;
    try {
      parsed = JSON.parse(found);
    } catch {
      return [];
    }
    const hits = hitsOf(parsed, c);
    if (c.fetchTool) {
      for (const h of hits) {
        try {
          const full = textOf(
            await post({
              id: ++next,
              method: "tools/call",
              params: { name: c.fetchTool, arguments: { [c.urlArg]: h.url } },
            }),
          );
          if (full.trim()) h.text = full.slice(0, TEXT_CHARS);
        } catch {
          // The search's text stays.
        }
      }
    }
    return hits;
  }
}
