import type { ProxyFallback, ProxyRoute } from "../commons/fetch.js";
import type { PlatformKms } from "../crypto/kms.js";
import type { Sql } from "../db/client.js";
import { operationPeriod } from "../time/operation.js";
import { inPeriodSql } from "../time/sql.js";

/**
 * Where the platform may read through a proxy after a block: the course factory's knowledge base,
 * reading a shop's page and picture for a material, and link previews on the community board.
 */
export type ProxyArea = "commons" | "materials" | "previews";

/** At most one read of a host through a proxy in this many milliseconds: slowly, as a guest. */
const HOST_GAP_MS = 10_000;

interface Entry {
  id: string;
  name: string;
  enabled: boolean;
  proxyUrl: Buffer;
  proxyHost: string;
  monthlyRequests: number;
}

/**
 * The platform's proxies for sites that block the server's address (ADR 0169, 0207). Any provider
 * with an http(s) proxy address; several of them, tried in order, each within its own monthly
 * number of requests. Only the areas switched on use them, only after a block, one read per host
 * every ten seconds, every use logged with its area and proxy.
 */
export class PlatformProxies {
  private kept: { at: number; entries: Entry[]; areas: ProxyArea[] } | null = null;
  private last = new Map<string, number>();

  constructor(private readonly deps: { sql: Sql; kms: PlatformKms; hostGapMs?: number }) {}

  private async state() {
    if (this.kept && Date.now() - this.kept.at < 60_000) return this.kept;
    const entries = await this.deps.sql<Entry[]>`
      select id, name, enabled, proxy_url, proxy_host, monthly_requests from platform_proxies order by position, updated_at`;
    const [s] = await this.deps.sql<{ areas: ProxyArea[] }[]>`select areas from platform_proxy_settings`;
    this.kept = { at: Date.now(), entries, areas: s?.areas ?? ["commons"] };
    return this.kept;
  }

  /** This month's requests per proxy: the platform's month (ADR 0535, stage 1). */
  private async usedThisMonth(): Promise<Map<string, number>> {
    const { sql } = this.deps;
    const rows = await sql<{ proxyId: string; n: number }[]>`
      select proxy_id, count(*)::int as n from platform_proxy_uses
      where ${inPeriodSql(sql, "at", operationPeriod("month"))} and proxy_id is not null group by proxy_id`;
    return new Map(rows.map((r) => [r.proxyId, r.n]));
  }

  private route(e: Entry): ProxyRoute {
    return { url: new URL(this.deps.kms.openSecret(e.proxyUrl)), id: e.id };
  }

  /** The fallback for one area: no proxies while the area is off. */
  area(area: ProxyArea): ProxyFallback {
    return {
      routes: (host) => this.routes(area, host),
      record: (use) => this.record(area, use),
    };
  }

  private async routes(area: ProxyArea, host: string): Promise<ProxyRoute[]> {
    const { entries, areas } = await this.state();
    if (!areas.includes(area)) return [];
    const used = await this.usedThisMonth();
    const open = entries.filter((e) => e.enabled && (used.get(e.id) ?? 0) < e.monthlyRequests);
    if (!open.length) return [];
    const wait = (this.last.get(host) ?? 0) + (this.deps.hostGapMs ?? HOST_GAP_MS) - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.last.set(host, Date.now());
    if (this.last.size > 5000) this.last.clear();
    return open.map((e) => this.route(e));
  }

  async record(
    area: ProxyArea,
    use: { url: string; reason: string; outcome: string; proxyId?: string | null },
  ): Promise<void> {
    await this.deps.sql`
      insert into platform_proxy_uses (host, url, reason, outcome, proxy_id, area)
      values (${new URL(use.url).hostname}, ${use.url.slice(0, 2000)}, ${use.reason.slice(0, 120)}, ${use.outcome.slice(0, 300)}, ${use.proxyId ?? null}, ${area})`;
  }
}
