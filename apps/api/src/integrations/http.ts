/** Outbound HTTP: calls to providers' APIs and to addresses organisations chose, never into the platform's network. */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { thirdPartyTls } from "@academy/pq-tls";
import { isIP, BlockList } from "node:net";
import { Readable } from "node:stream";
import { localDevelopment, type Config } from "../config.js";
import { HttpError } from "../errors.js";
import { readCappedResponse } from "./response-body.js";
import { debugIgnored } from "../logging/ignored.js";

/** A provider's error answer. `status` 0: it could not be reached. */
export class ProviderError extends Error {
  constructor(
    readonly provider: string,
    readonly status: number,
    message: string,
    /** The provider's own error code when it gives one (`model_not_found`, `API_KEY_INVALID` …): checked before the words (ADR 0527). */
    readonly code: string | null = null,
  ) {
    super(message);
  }
  /** Worth trying again later (unreachable, rate limited, provider-side failure). */
  get transient(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
  /** The key is wrong or lacks the needed rights. */
  get unauthorized(): boolean {
    return this.status === 401 || this.status === 403;
  }
}

/** Codes with which image providers decline a description for its content (OpenAI), before the words (ADR 0527). */
export const DECLINED_CODES = new Set(["moderation_blocked", "content_policy_violation", "content_filter"]);

/** A provider's failure while settings are checked, as the API's answer: a key it didn't accept, or another failure. */
export function providerFailure(err: unknown): unknown {
  if (err instanceof ProviderError && err.unauthorized)
    return new HttpError(400, "integration_key_invalid", `${err.provider} did not accept this key`);
  if (err instanceof ProviderError)
    return new HttpError(502, "integration_provider", `${err.provider}: ${err.message}`);
  return err;
}

/** One provider call: method, JSON or raw body, headers, timeout and how redirects and private addresses go. */
export interface Call {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** Raw body (uploads); sent as is with `contentType`. */
  raw?: Buffer | Blob | FormData;
  contentType?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** Budget for endpoints returning large material inside JSON, including error responses. */
  maxResponseBytes?: number;
  /** Credentials-bearing providers can reject redirects instead of following them. */
  redirect?: RequestRedirect;
  /**
   * Also a private address in production: only for a service the operator set in the environment next to the API
   * (Docling on 127.0.0.1), never for an address an organisation or a caller chose.
   */
  allowPrivate?: boolean;
}

/**
 * The provider's own code in an error answer, the most specific first: Google's reason
 * (`API_KEY_INVALID`), then `error.code` (OpenAI `model_not_found`, `insufficient_quota`), `error.type`
 * (Anthropic `billing_error`), `error.status` (Google `PERMISSION_DENIED`), ElevenLabs' `detail.status`,
 * a top-level `code`. Null when the answer has none (ADR 0527).
 */
export function providerCode(j: unknown): string | null {
  const b = j as {
    error?: { code?: unknown; type?: unknown; status?: unknown; details?: { reason?: unknown }[] } | string;
    detail?: { status?: unknown } | string;
    code?: unknown;
  } | null;
  const e = typeof b?.error === "object" ? b.error : undefined;
  const d = typeof b?.detail === "object" ? b.detail : undefined;
  const found = [
    e?.details?.find((x) => typeof x?.reason === "string")?.reason,
    e?.code,
    e?.type,
    e?.status,
    d?.status,
    b?.code,
  ].find((c) => typeof c === "string" && c.length > 0);
  return typeof found === "string" ? found : null;
}

/** One JSON call to a provider API; error answers become ProviderError with the provider's message. */
export async function providerCall<T>(
  provider: string,
  url: string,
  auth: Record<string, string>,
  call: Call = {},
): Promise<T> {
  const body = callBody(call);
  let res: Response;
  try {
    res = await outboundFetch(url, {
      method: call.method ?? (call.body !== undefined || call.raw ? "POST" : "GET"),
      headers: {
        accept: "application/json",
        ...auth,
        ...(call.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(call.contentType ? { "content-type": call.contentType } : {}),
        ...call.headers,
      },
      body,
      signal: AbortSignal.timeout(call.timeoutMs ?? 30_000),
      redirect: call.redirect,
      allowPrivate: call.allowPrivate,
    });
  } catch (err) {
    throw new ProviderError(
      provider,
      0,
      `${provider} could not be reached: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const text =
    call.maxResponseBytes === undefined
      ? await res.text()
      : (await providerBytes(provider, res, call.maxResponseBytes)).toString("utf8");
  let json: unknown = undefined;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    // Not JSON: keep the text for the error message.
  }
  if (!res.ok) throw errorAnswer(provider, res.status, text, json);
  return json as T;
}

/** Reads provider bytes within the caller's budget, translating stream failures into provider errors. */
export async function providerBytes(provider: string, res: Response, maxBytes: number): Promise<Buffer> {
  const body = await readCappedResponse(res, maxBytes);
  if (!Buffer.isBuffer(body)) throw new ProviderError(provider, body.status, body.reason);
  return body;
}

/** What a call sends: the raw body as is, else the JSON body, else nothing. */
function callBody(call: Call): BodyInit | undefined {
  return call.raw !== undefined
    ? Buffer.isBuffer(call.raw)
      ? new Uint8Array(call.raw)
      : (call.raw as Blob | FormData)
    : call.body !== undefined
      ? JSON.stringify(call.body)
      : undefined;
}

/** A provider's error answer as ProviderError: its own message where it gives one, else the start of the text. */
function errorAnswer(provider: string, status: number, text: string, json: unknown): ProviderError {
  const j = json as
    { error?: { message?: string } | string; message?: string; detail?: string; title?: string } | undefined;
  const message =
    (typeof j?.error === "object" ? j.error?.message : typeof j?.error === "string" ? j.error : undefined) ??
    j?.message ??
    j?.detail ??
    j?.title ??
    (text.slice(0, 300) || `${provider} answered ${status}`);
  return new ProviderError(provider, status, message, providerCode(j));
}

/** Downloads a finished file (a provider's temporary link) as a stream. */
export async function download(
  provider: string,
  url: string,
  timeoutMs = 30 * 60_000,
): Promise<{ body: Readable; contentType: string; size: number | null }> {
  let res: Response;
  try {
    res = await outboundFetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new ProviderError(provider, 0, `download failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!res.ok || !res.body) throw new ProviderError(provider, res.status, `download failed with ${res.status}`);
  const size = Number(res.headers.get("content-length") ?? "") || null;
  return {
    body: Readable.fromWeb(res.body as import("node:stream/web").ReadableStream),
    contentType: res.headers.get("content-type") ?? "video/mp4",
    size,
  };
}

/** Downloads a small text file (subtitles). */
export async function downloadText(provider: string, url: string): Promise<string | null> {
  try {
    const res = await outboundFetch(url, { signal: AbortSignal.timeout(60_000) });
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  }
}

/** Constant-time check of a hex HMAC-SHA256 over `payload`. */
export function hmacMatches(secret: string, payload: Buffer | string, signature: string | undefined): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", secret).update(payload).digest();
  const given = Buffer.from(signature.trim().replace(/^sha256=/, ""), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** A hex HMAC-SHA256 of `payload`, for signing what the platform sends. */
export const hmacHex = (secret: string, payload: Buffer | string) =>
  createHmac("sha256", secret).update(payload).digest("hex");

/** Start and end of a key, for recognising it without showing it. */
export const keyHint = (key: string) => (key.length > 12 ? `${key.slice(0, 6)}…${key.slice(-4)}` : "…");

const privateV4 = (ip: string) => {
  const [a, b] = ip.split(".").map(Number) as [number, number];
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    a >= 224 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19))
  );
};
// Match binary addresses, including expanded and IPv4-mapped forms. A string prefix
// check misses e.g. ::ffff:7f00:1, the canonical URL form of mapped 127.0.0.1.
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const specialV6 = new BlockList();
for (const [ip, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const)
  specialV6.addSubnet(ip, prefix, "ipv6");
const privateV6 = (ip: string) => isIP(ip) !== 6 || !globalV6.check(ip, "ipv6") || specialV6.check(ip, "ipv6");

/** An address in a private, loopback, link-local, shared or multicast range: the platform must not call it for an organisation. */
export const isPrivateAddress = (ip: string) => (isIP(ip) === 4 ? privateV4(ip) : privateV6(ip));

/** Options of `outboundFetch` besides fetch's own. */
export interface OutboundInit extends RequestInit {
  /** Also private addresses: outside production (local servers in development and tests) by default. */
  allowPrivate?: boolean;
  /**
   * Trust only this authority (PEM) for https: a server in the platform's own network whose
   * certificate an internal authority issued (ADR 0486). Left out: the usual public authorities.
   */
  ca?: string;
}

const MAX_REDIRECTS = 5;

/** A DNS lookup that refuses names resolving to a private address, at the moment the socket connects. */
function checkedLookup(allowPrivate: boolean) {
  return (hostname: string, options: { all?: boolean }, cb: (...args: unknown[]) => void) =>
    dnsLookup(hostname, { all: true }, (err, list: LookupAddress[]) => {
      if (err) return cb(err);
      if (!allowPrivate && list.some((a) => isPrivateAddress(a.address)))
        return cb(Object.assign(new Error(`${hostname} resolves to a private address`), { code: "EPRIVATE" }));
      if (options.all) return cb(null, list);
      cb(null, list[0]!.address, list[0]!.family);
    });
}

// Pooled sockets were each connected through the checked lookup, so keeping them alive is safe.
const agents = new Map<string, http.Agent>();
function agentFor(protocol: string, allowPrivate: boolean, ca?: string): http.Agent {
  const trust = protocol === "https:" && ca ? createHash("sha256").update(ca).digest("hex") : "";
  const key = `${protocol}${allowPrivate}${trust}`;
  let agent = agents.get(key);
  if (!agent) {
    const options = { keepAlive: true, lookup: checkedLookup(allowPrivate) as never };
    // TLS 1.3, the post-quantum hybrid first (ADR 0610).
    agent =
      protocol === "https:"
        ? new https.Agent(thirdPartyTls({ ...options, ...(trust ? { ca } : {}) }))
        : new http.Agent(options);
    agents.set(key, agent);
  }
  return agent;
}

/**
 * `fetch` for addresses an organisation or a caller chose (its own AI or key server, its sign-in
 * provider, an LMS): every connection, the first and each redirect, goes only to public addresses,
 * checked when the socket connects, so a name that later points inward or a redirect into the
 * platform's network is refused. Answers like fetch's.
 */
export async function outboundFetch(input: string | URL, init: OutboundInit = {}): Promise<Response> {
  // Private addresses only for a developer's own machine and tests (same rule as the start check).
  const { allowPrivate = localDevelopment(process.env), ca, ...rest } = init;
  // Let the platform's Request serialise the body and headers (JSON, FormData with its boundary, Blob).
  const first = new Request(input, rest);
  let body = first.body ? Buffer.from(await first.arrayBuffer()) : undefined;
  const headers = new Headers(first.headers);
  let method = first.method;
  let url = new URL(first.url);
  for (let hop = 0; ; hop++) {
    checkHop(url, allowPrivate);
    const res = await requestOnce(
      url,
      { method, headers, body, signal: rest.signal ?? undefined },
      { allowPrivate, ca },
    );
    const location =
      res.statusCode && [301, 302, 303, 307, 308].includes(res.statusCode) ? res.headers.location : undefined;
    if (!location || rest.redirect === "manual") return toResponse(res);
    res.resume();
    if (rest.redirect === "error") throw new TypeError(`fetch failed: redirected to ${location}`);
    if (hop >= MAX_REDIRECTS) throw new TypeError("fetch failed: too many redirects");
    const next = new URL(location, url);
    if (res.statusCode === 303 || ((res.statusCode === 301 || res.statusCode === 302) && method === "POST")) {
      method = "GET";
      body = undefined;
      headers.delete("content-type");
    }
    // Like fetch: credentials stay with the origin they were meant for.
    if (next.origin !== url.origin) {
      headers.delete("authorization");
      headers.delete("cookie");
    }
    url = next;
  }
}

/** Refuses a hop that isn't http(s) or goes to a private IP address (names are checked when connecting). */
function checkHop(url: URL, allowPrivate: boolean): void {
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new TypeError(`fetch failed: ${url.protocol} addresses are not allowed`);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  // Node doesn't look up an IP address, so the checked lookup never sees one: check it here.
  if (!allowPrivate && isIP(host) && isPrivateAddress(host))
    throw new TypeError(`fetch failed: ${host} is a private address`);
}

/** One request of a hop: its method, headers, body and the caller's abort signal. */
interface Hop {
  method: string;
  headers: Headers;
  body: Buffer | undefined;
  signal: AbortSignal | undefined;
}

function requestOnce(
  url: URL,
  { method, headers, body, signal }: Hop,
  reach: { allowPrivate: boolean; ca?: string | undefined },
): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    const req = client.request(
      url,
      {
        method,
        headers: { ...Object.fromEntries(headers), ...(body ? { "content-length": String(body.length) } : {}) },
        agent: agentFor(url.protocol, reach.allowPrivate, reach.ca),
        ...(signal ? { signal } : {}),
      },
      resolve,
    );
    req.on("error", (err: NodeJS.ErrnoException) =>
      reject(new TypeError(`fetch failed: ${err.message}`, { cause: err })),
    );
    req.end(body);
  });
}

function toResponse(res: http.IncomingMessage): Response {
  const headers = new Headers();
  for (let i = 0; i < res.rawHeaders.length; i += 2) headers.append(res.rawHeaders[i]!, res.rawHeaders[i + 1]!);
  const status = res.statusCode ?? 502;
  const empty = status === 204 || status === 205 || status === 304;
  if (empty) res.resume();
  return new Response(empty ? null : (Readable.toWeb(res) as ReadableStream), {
    status,
    statusText: res.statusMessage ?? "",
    headers,
  });
}

/**
 * An organisation's own server (speech recognition, embeddings, language model) must be public https: admins must not be able to make the
 * platform call into its own network. Development and tests may use local http servers.
 */
export async function checkServerEndpoint(
  raw: string,
  config: Config,
  area: "speech" | "embeddings" | "llm",
): Promise<string> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, `${area}_endpoint_invalid`, "the address isn't a valid URL");
  }
  if (url.username || url.password || url.search || url.hash)
    throw new HttpError(
      400,
      `${area}_endpoint_invalid`,
      "give the server's address only (no login, query or fragment)",
    );
  const local = config.env !== "production";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:"))
    throw new HttpError(400, `${area}_endpoint_insecure`, "the address must start with https://");
  if (!local) {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = isIP(host)
      ? [host]
      : (
          await lookup(host, { all: true }).catch(
            debugIgnored("integrations.endpoint-lookup", "a name that can't be resolved is refused as unreachable", []),
          )
        ).map((a) => a.address);
    if (!addresses.length)
      throw new HttpError(400, `${area}_endpoint_unreachable`, "the server's name could not be resolved");
    if (addresses.some((a) => (isIP(a) === 4 ? privateV4(a) : privateV6(a))))
      throw new HttpError(400, `${area}_endpoint_private`, "the server must be reachable on the internet");
  }
  return url.origin + url.pathname.replace(/\/$/, "");
}
