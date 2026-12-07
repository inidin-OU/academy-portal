/**
 * Reading a page for the knowledge base (ADR 0123): only public addresses (every resolved address
 * checked before connecting, redirects again), no sign-in, a time and size limit, and the rights
 * holder's wishes first: robots.txt, and the reservation against text and data mining (DSM
 * directive art. 4) in `/.well-known/tdmrep.json`, the `tdm-reservation` header or meta tag, and
 * `noai` in `X-Robots-Tag` or the robots meta tag. A reserved page is not read at all.
 *
 * When a site blocks the server's address (403, 429, 503, a dropped connection), the page may be read
 * through the platform's proxy (ADR 0169): under the same rules, read again through the proxy, with the
 * same User-Agent. It doesn't get round a site's wishes, only round a block of a provider's addresses.
 */

import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP, type Socket } from "node:net";
import tls from "node:tls";
import { isPrivateAddress } from "../integrations/http.js";

/** Our name, with where it is explained: <web app>/bot, set when the services start (botInfoAt). */
export let FETCH_AGENT = "Academy-Knowledge/1";
/** Names the page that explains the Academy's readers in the User-Agent. */
export function botInfoAt(page: string): void {
  FETCH_AGENT = `Academy-Knowledge/1 (+${page})`;
}
/**
 * robots.txt groups and meta tags that apply to us: our own name, else everyone. The name the reader
 * had before the product name left the code (ADR 0500) still counts, so a site that shut it out stays shut.
 */
const AGENT_TOKENS: readonly string[] = ["academy-knowledge", "Academy-knowledge"];

/** The limits of one read: time, size, and who reads. */
export interface FetchLimits {
  timeoutMs: number;
  maxBytes: number;
  /** Tests only: local servers. */
  allowPrivate: boolean;
  /** Tests only: a certificate authority to trust for pages read through the proxy. */
  ca?: string;
  /** Tests only: the gap between two reads of one host through the platform's proxies (10 s otherwise). */
  proxyHostGapMs?: number;
  /** Who reads: the knowledge base's own name by default, link previews have theirs (ADR 0207). */
  userAgent?: string;
}

/** A proxy to read through (ADR 0169): http(s)://user:password@host:port, and which of the platform's proxies it is. */
export interface ProxyRoute {
  url: URL;
  id?: string;
}

/**
 * The proxy fallback: the proxies that may be used now for this host, in the order to try them
 * (switched on, within their budgets, paced; ADR 0207), and a record of each use.
 */
export interface ProxyFallback {
  routes(host: string): Promise<ProxyRoute[]>;
  record(use: { url: string; reason: string; outcome: string; proxyId?: string | null }): Promise<void>;
}

/** The knowledge base's limits: 20 seconds and 10 MB, public addresses only. */
export const DEFAULT_FETCH_LIMITS: FetchLimits = { timeoutMs: 20_000, maxBytes: 10 * 1024 * 1024, allowPrivate: false };

/** A page read: its address after redirects, status, content type, headers and body. */
export interface Fetched {
  url: string;
  status: number;
  contentType: string;
  headers: Record<string, string>;
  body: Buffer;
}

/** What reading a page came to: the page and its TDM standing, or why it was not read. */
export type ReadOutcome =
  | { ok: true; page: Fetched; tdm: "allowed" | "unknown"; viaProxy?: boolean }
  | {
      ok: false;
      reason: "robots" | "tdm_reserved" | "not_public" | "too_large" | "unsupported" | "failed";
      detail: string;
      /** Node's code of a failed connection (ECONNRESET, ETIMEDOUT …), where there is one. */
      code?: string;
    };

const MAX_REDIRECTS = 4;

/** The language wished for, with English as the second choice (some servers, like the EU's Publications Office, refuse a request without one). */
export const acceptLanguage = (language?: string | null) =>
  language && language !== "en" ? `${language}, en;q=0.5` : "en, de;q=0.5";

const proxyAuth = (via: ProxyRoute): Record<string, string> =>
  via.url.username
    ? {
        "proxy-authorization": `Basic ${Buffer.from(`${decodeURIComponent(via.url.username)}:${decodeURIComponent(via.url.password)}`).toString("base64")}`,
      }
    : {};
const proxyPort = (via: ProxyRoute) => Number(via.url.port || (via.url.protocol === "https:" ? 443 : 80));

/** A tunnel through the proxy to host:port (CONNECT), for a page read over TLS end to end. */
function tunnel(via: ProxyRoute, host: string, port: number, timeoutMs: number, agent: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const req = (via.url.protocol === "https:" ? https : http).request({
      host: via.url.hostname,
      port: proxyPort(via),
      method: "CONNECT",
      path: `${host}:${port}`,
      agent: false,
      timeout: timeoutMs,
      headers: { host: `${host}:${port}`, "user-agent": agent, ...proxyAuth(via) },
    });
    req.on("connect", (res, socket) => {
      if (res.statusCode === 200) return resolve(socket);
      socket.destroy();
      reject(new Error(`the proxy answered ${res.statusCode}`));
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}

/** Whether a host resolves to public addresses only (the proxy resolves it again; we check first). */
function publicHost(host: string, limits: FetchLimits): Promise<boolean> {
  if (limits.allowPrivate) return Promise.resolve(true);
  if (isIP(host)) return Promise.resolve(!isPrivateAddress(host));
  return new Promise((resolve) =>
    dnsLookup(host, { all: true }, (err, list: LookupAddress[]) =>
      resolve(!err && list.length > 0 && !list.some((a) => isPrivateAddress(a.address))),
    ),
  );
}

const failure = (err: NodeJS.ErrnoException) => (err.code === "EPRIVATE" ? "not_public" : "failed");
/** A failed read's code; our own time limit (the signal's abort, or the socket's timeout) is one: ETIMEDOUT. */
const codeOf = (err: NodeJS.ErrnoException) => (err.code === "ABORT_ERR" ? "ETIMEDOUT" : err.code);

/** A failed read, as getPublic returns it. */
type Failed = { error: ReadOutcome & { ok: false } };

const fail = (reason: "not_public" | "too_large" | "failed", detail: string, code?: string): Failed => ({
  error: { ok: false as const, reason, detail, code },
});

/** What a read asks for, the same on every hop of its redirects. */
interface Ask {
  accept: string;
  language?: string | null;
  via?: ProxyRoute;
}

/** One GET to a public address, redirects followed (each re-checked), the body cut at the size limit. */
export async function getPublic(
  target: string,
  limits: FetchLimits,
  accept = "*/*",
  language?: string | null,
  via?: ProxyRoute,
): Promise<Fetched | Failed> {
  return getHop(target, limits, { accept, language, via }, 0);
}

/** One hop of getPublic: the address checked, then read (directly, or through the proxy). */
async function getHop(target: string, limits: FetchLimits, ask: Ask, hops: number): Promise<Fetched | Failed> {
  const { via } = ask;
  const url = URL.parse(target);
  if (!url) return fail("failed", "not an address");
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
    return fail("not_public", "only http(s) without sign-in");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!limits.allowPrivate && isIP(host) && isPrivateAddress(host)) return fail("not_public", "a private address");
  // Through the proxy: the host checked here first; a TLS page through a tunnel, so the proxy sees no content.
  let connect: (() => Socket) | undefined;
  if (via) {
    if (!(await publicHost(host, limits))) return fail("not_public", "a private address");
    if (url.protocol === "https:") {
      try {
        const socket = await tunnel(
          via,
          url.hostname,
          Number(url.port || 443),
          limits.timeoutMs,
          limits.userAgent ?? FETCH_AGENT,
        );
        connect = () =>
          tls.connect({
            socket,
            host,
            servername: isIP(host) ? undefined : host,
            ...(limits.ca ? { ca: limits.ca } : {}),
          });
      } catch (err) {
        return fail("failed", `proxy: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  return send({ url, limits, ask, hops }, connect);
}

/** One hop's request: the address, the limits, what is asked and how many redirects came before. */
interface Hop {
  url: URL;
  limits: FetchLimits;
  ask: Ask;
  hops: number;
}

/** Sends one hop's GET and settles with the page, the next hop's result after a redirect, or why it failed. */
function send(hop: Hop, connect: (() => Socket) | undefined): Promise<Fetched | Failed> {
  const { url, limits, ask, hops } = hop;
  const { accept, language, via } = ask;
  return new Promise((resolve) => {
    const lookup = (hostname: string, options: { all?: boolean }, cb: (...args: unknown[]) => void) =>
      dnsLookup(hostname, { all: true }, (err, list: LookupAddress[]) => {
        if (err) return cb(err);
        if (!limits.allowPrivate && list.some((a) => isPrivateAddress(a.address)))
          return cb(Object.assign(new Error("private address refused"), { code: "EPRIVATE" }));
        if (options.all) return cb(null, list);
        cb(null, list[0]!.address, list[0]!.family);
      });
    const headers = {
      "user-agent": limits.userAgent ?? FETCH_AGENT,
      accept,
      "accept-language": acceptLanguage(language),
      "accept-encoding": "identity",
    };
    const common = {
      method: "GET",
      agent: false as const,
      timeout: limits.timeoutMs,
      signal: AbortSignal.timeout(limits.timeoutMs),
    };
    const onResponse = (res: http.IncomingMessage) => {
      const status = res.statusCode ?? 0;
      const location = res.headers.location;
      if (status >= 300 && status < 400 && location) {
        res.resume();
        if (hops >= MAX_REDIRECTS) return resolve(fail("failed", "too many redirects"));
        // A Location an outside server makes up may be no URL: "" is "not an address", not a thrown error (ADR 0519).
        const next = URL.parse(location, url)?.href ?? "";
        return void getHop(next, limits, ask, hops + 1).then(resolve);
      }
      collect(res, hop, resolve);
    };
    const req = !via
      ? (url.protocol === "https:" ? https : http).request(
          url,
          { ...common, lookup: lookup as never, headers, ...(limits.ca ? { ca: limits.ca } : {}) },
          onResponse,
        )
      : connect
        ? // No agent here: Node uses `createConnection` only without one, else it would connect directly.
          https.request(url, { ...common, agent: undefined, createConnection: connect, headers }, onResponse)
        : // A plain http page: asked of the proxy by its full address.
          (via.url.protocol === "https:" ? https : http).request(
            {
              ...common,
              host: via.url.hostname,
              port: proxyPort(via),
              path: url.toString(),
              headers: { ...headers, host: url.host, ...proxyAuth(via) },
            },
            onResponse,
          );
    req.on("timeout", () => req.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })));
    req.on("error", (err: NodeJS.ErrnoException) => resolve(fail(failure(err), err.message, codeOf(err))));
    req.end();
  });
}

/** Reads a response's body up to the size limit and settles once with the page or "too large". */
function collect(res: http.IncomingMessage, hop: Hop, resolve: (r: Fetched | Failed) => void): void {
  const { url, limits } = hop;
  const status = res.statusCode ?? 0;
  const chunks: Buffer[] = [];
  let read = 0;
  let cut = false;
  res.on("data", (c: Buffer) => {
    read += c.length;
    if (read > limits.maxBytes) {
      cut = true;
      res.destroy();
    } else chunks.push(c);
  });
  let settled = false;
  const done = () => {
    if (settled) return;
    settled = true;
    if (cut) return resolve(fail("too_large", `more than ${Math.round(limits.maxBytes / 1024 / 1024)} MB`));
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(res.headers))
      if (v !== undefined) headers[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : String(v);
    resolve({
      url: url.toString(),
      status,
      contentType: (headers["content-type"] ?? "").toLowerCase(),
      headers,
      body: Buffer.concat(chunks),
    });
  };
  res.on("end", done);
  res.on("close", done);
}

// ── robots.txt ──

interface RobotsRules {
  allow: string[];
  disallow: string[];
}

/** The rules for us in a robots.txt: the group naming us (one of `tokens`), else `*` (RFC 9309, longest match wins). */
export function robotsRules(txt: string, tokens: readonly string[] = AGENT_TOKENS): RobotsRules {
  const groups: { agents: string[]; rules: RobotsRules }[] = [];
  let current: { agents: string[]; rules: RobotsRules } | null = null;
  let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const field = m[1]!.toLowerCase();
    const value = m[2]!.trim();
    if (field === "user-agent") {
      if (!current || !lastWasAgent) groups.push((current = { agents: [], rules: { allow: [], disallow: [] } }));
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (field === "allow" && value) current.rules.allow.push(value);
    if (field === "disallow" && value) current.rules.disallow.push(value);
  }
  const ours = groups.find((g) => g.agents.some((a) => a !== "*" && tokens.some((t) => t.startsWith(a))));
  const all = groups.find((g) => g.agents.includes("*"));
  return (ours ?? all)?.rules ?? { allow: [], disallow: [] };
}

const pattern = (rule: string) =>
  new RegExp(
    `^${rule
      .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\\\$$/, "$")}`,
  );

/** Whether the rules let us read this path: the longest matching rule decides, allow on a tie. */
export function robotsAllow(rules: RobotsRules, path: string): boolean {
  let best: { len: number; allow: boolean } | null = null;
  for (const [list, allow] of [
    [rules.disallow, false],
    [rules.allow, true],
  ] as const) {
    for (const r of list) {
      if (!pattern(r).test(path)) continue;
      if (!best || r.length > best.len || (r.length === best.len && allow)) best = { len: r.length, allow };
    }
  }
  return best?.allow ?? true;
}

// ── TDM reservation (W3C TDMRep, robots noai) ──

interface TdmRule {
  location: string;
  "tdm-reservation"?: number;
}

/** A reservation in the page itself: the tdm-reservation header or meta, noai in X-Robots-Tag or the robots meta. */
export function pageReservesTdm(headers: Record<string, string>, html: string | null): boolean {
  if (headers["tdm-reservation"]?.trim() === "1") return true;
  if (/\bno(ai|imageai)\b/i.test(headers["x-robots-tag"] ?? "")) return true;
  if (!html) return false;
  const head = html.slice(0, 200_000);
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = /\bname\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    const content = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? "";
    if (name === "tdm-reservation" && content.trim() === "1") return true;
    if (
      (name === "robots" || (name !== undefined && AGENT_TOKENS.includes(name))) &&
      /\bno(ai|imageai)\b/i.test(content)
    )
      return true;
  }
  return false;
}

/** Whether the site's tdmrep.json reserves this path (the rule with the longest matching location). */
export function tdmrepReserves(rules: TdmRule[], path: string): boolean {
  let best: { len: number; reserved: boolean } | null = null;
  for (const r of rules) {
    if (typeof r?.location !== "string" || !pattern(r.location).test(path)) continue;
    if (!best || r.location.length > best.len) best = { len: r.location.length, reserved: r["tdm-reservation"] === 1 };
  }
  return best?.reserved ?? false;
}

/** What a site's robots.txt and tdmrep.json say, kept a while per site. */
export class SiteRules {
  private readonly kept = new Map<string, { at: number; robots: RobotsRules; tdm: TdmRule[]; answered: boolean }>();
  constructor(
    private readonly limits: FetchLimits,
    private readonly ttlMs = 6 * 3600_000,
    private readonly tokens: readonly string[] = AGENT_TOKENS,
  ) {}

  /** `answered`: the site answered for its robots.txt (200, or 404/410 for none); through the proxy it must have. */
  async of(origin: string, via?: ProxyRoute): Promise<{ robots: RobotsRules; tdm: TdmRule[]; answered: boolean }> {
    // Per proxy: what one proxy couldn't read says nothing about the next (ADR 0207).
    const key = via ? `proxy ${via.id ?? via.url.host} ${origin}` : origin;
    const hit = this.kept.get(key);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit;
    const small = { ...this.limits, maxBytes: 512 * 1024, timeoutMs: Math.min(this.limits.timeoutMs, 10_000) };
    const [robots, tdm] = await Promise.all([
      getPublic(`${origin}/robots.txt`, small, "text/plain", null, via),
      getPublic(`${origin}/.well-known/tdmrep.json`, small, "application/json", null, via),
    ]);
    const rules = {
      at: Date.now(),
      answered: "body" in robots && [200, 404, 410].includes(robots.status),
      // No robots.txt (404) allows everything; a server error is read as "nothing said" too (RFC 9309 allows either).
      robots:
        "body" in robots && robots.status === 200
          ? robotsRules(robots.body.toString("utf8"), this.tokens)
          : { allow: [], disallow: [] },
      tdm: (() => {
        if (!("body" in tdm) || tdm.status !== 200) return [];
        try {
          const parsed = JSON.parse(tdm.body.toString("utf8"));
          return Array.isArray(parsed) ? (parsed as TdmRule[]) : [];
        } catch {
          return [];
        }
      })(),
    };
    if (this.kept.size > 2000) this.kept.clear();
    this.kept.set(key, rules);
    return rules;
  }
}

const READABLE = /text\/html|application\/xhtml\+xml|application\/pdf|text\/plain|text\/markdown/;

/** Why a direct read looks like a block of our address, worth a try through the proxy; null when it doesn't. */
export function blockedBy(page: Fetched | { error: ReadOutcome & { ok: false } }): string | null {
  if ("error" in page)
    return page.error.reason === "failed" && ["ECONNRESET", "ETIMEDOUT"].includes(page.error.code ?? "")
      ? page.error.detail.slice(0, 80)
      : null;
  return [403, 429, 503].includes(page.status) ? String(page.status) : null;
}

const ACCEPT_PAGE = "text/html,application/xhtml+xml,application/pdf;q=0.9,text/plain;q=0.8";

/** What a read brought back, judged: a page we may use, or why not. */
function judgePage(page: Fetched | { error: ReadOutcome & { ok: false } }, tdm: TdmRule[]): ReadOutcome {
  if ("error" in page) return page.error;
  if (page.status !== 200) return { ok: false, reason: "failed", detail: `the site answered ${page.status}` };
  if (!READABLE.test(page.contentType))
    return { ok: false, reason: "unsupported", detail: page.contentType || "no content type" };
  const html = /html/.test(page.contentType) ? page.body.toString("utf8") : null;
  if (pageReservesTdm(page.headers, html))
    return { ok: false, reason: "tdm_reserved", detail: "the page reserves text and data mining" };
  return { ok: true, page, tdm: tdm.length ? "allowed" : "unknown" };
}

/** One read through the proxies after a block: the page, its site's rules, the limits, the language, the fallback and why. */
interface ProxyRead {
  url: URL;
  site: SiteRules;
  limits: FetchLimits;
  language: string | null | undefined;
  proxy: ProxyFallback;
  reason: string;
}

/**
 * Reads a page through one proxy after a block (ADR 0169): robots.txt and tdmrep.json are read again
 * through it and must have answered; then the page, under the same rules. Every try is recorded.
 * `next` says the next proxy may do better: this one couldn't reach the site, or was blocked too.
 */
async function readThroughProxy(read: ProxyRead, via: ProxyRoute): Promise<{ outcome: ReadOutcome; next: boolean }> {
  const { url, site, limits, language, proxy, reason } = read;
  const path = `${url.pathname}${url.search}`;
  const { robots, tdm, answered } = await site.of(url.origin, via);
  const refuse = async (r: ReadOutcome & { ok: false }, next = false) => (
    await proxy.record({ url: url.toString(), reason, outcome: r.detail, proxyId: via.id }),
    { outcome: r, next }
  );
  if (!answered)
    return refuse(
      { ok: false, reason: "failed", detail: "blocked, and its robots.txt couldn't be read through the proxy" },
      true,
    );
  if (!robotsAllow(robots, path)) return refuse({ ok: false, reason: "robots", detail: "robots.txt doesn't allow it" });
  if (tdmrepReserves(tdm, path))
    return refuse({ ok: false, reason: "tdm_reserved", detail: "tdmrep.json reserves text and data mining" });
  const page = await getPublic(url.toString(), limits, ACCEPT_PAGE, language, via);
  await proxy.record({
    url: url.toString(),
    reason,
    outcome: "error" in page ? page.error.detail.slice(0, 200) : String(page.status),
    proxyId: via.id,
  });
  const outcome = judgePage(page, tdm);
  return {
    outcome: outcome.ok ? { ...outcome, viaProxy: true } : outcome,
    next: !outcome.ok && blockedBy(page) !== null,
  };
}

/** The proxies in their order (ADR 0207): the next one only when the one before couldn't help. */
async function readThroughProxies(read: ProxyRead, routes: ProxyRoute[], direct: ReadOutcome): Promise<ReadOutcome> {
  let last = direct;
  for (const via of routes) {
    const { outcome, next } = await readThroughProxy(read, via);
    last = outcome;
    if (!next) break;
  }
  return last;
}

/** Reads a page if its site lets us: robots.txt, then the TDM reservation (site-wide, then in the page). */
export async function readPage(
  target: string,
  site: SiteRules,
  limits: FetchLimits,
  language?: string | null,
  proxy?: ProxyFallback,
): Promise<ReadOutcome> {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return { ok: false, reason: "failed", detail: "not an address" };
  }
  const { robots, tdm } = await site.of(url.origin);
  const path = `${url.pathname}${url.search}`;
  if (!robotsAllow(robots, path)) return { ok: false, reason: "robots", detail: "robots.txt doesn't allow it" };
  if (tdmrepReserves(tdm, path))
    return { ok: false, reason: "tdm_reserved", detail: "tdmrep.json reserves text and data mining" };
  const page = await getPublic(url.toString(), limits, ACCEPT_PAGE, language);
  const reason = proxy ? blockedBy(page) : null;
  const routes = reason ? await proxy!.routes(url.hostname) : [];
  if (reason && routes.length)
    return readThroughProxies({ url, site, limits, language, proxy: proxy!, reason }, routes, judgePage(page, tdm));
  return judgePage(page, tdm);
}
