/** The media proxy: providers' preview pictures and sounds served through the API. */
import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import type { Sql } from "../db/client.js";
import { isPrivateAddress, outboundFetch } from "../integrations/http.js";
import { readCappedResponse } from "../integrations/response-body.js";
import { imageTypeOf } from "../storage/images.js";
import { ignoreCancelFailure } from "../logging/ignored.js";

/**
 * Providers' preview pictures and sounds through the API (ADR 0336, 0334): avatar
 * thumbnails and voice samples of HeyGen, Synthesia and LiveAvatar, Pexels and Pixabay thumbnails.
 * The browser loads them from `/v1/media-proxy/<key>` on our API, never from the provider:
 *
 * - **No open proxy.** The browser never names an address. The API makes the key from a provider
 *   address it got itself, in an answer to a signed-in person (an HMAC of the address and the
 *   organisation with the API's secret, 43 characters: it can't be guessed or made up), and keeps the
 *   address in the database.
 * - **Signed-in people of that organisation only**: each key belongs to the organisation whose
 *   answer handed it out (or to the platform, for lists the platform shows everyone signed in); the
 *   route needs sign-in, and another organisation's key is unknown there. The web app loads the files
 *   with the bearer token into `blob:` addresses (`apps/web/src/components/signed-in-media.tsx`).
 * - **Provider hosts only.** The address must be https, on a host of the list below (or one the
 *   operator added, MEDIA_PROXY_HOSTS), never an IP address; each redirect is checked again; every
 *   connection goes to public addresses only (`outboundFetch`).
 * - **What comes back** must be a picture (JPEG, PNG, WebP, GIF, AVIF) or a sound (MP3, WAV, Ogg,
 *   MP4/AAC, WebM), recognised by its first bytes, under the size limit. No cookie or header of the
 *   browser goes to the provider, none of the provider's comes back.
 */

/** What the proxy serves: pictures or sounds. */
export type MediaKind = "image" | "audio";

/** The providers' own hosts: each entry takes the host and its subdomains. */
export const PROVIDER_MEDIA_HOSTS = [
  // HeyGen (avatar looks, voice samples, Video Agent styles) and its LiveAvatar.
  "heygen.ai",
  "heygen.com",
  "liveavatar.com",
  // Synthesia (template thumbnails).
  "synthesia.io",
  // Stock photos.
  "images.pexels.com",
  "pixabay.com",
] as const;

/** The largest file the proxy takes, per kind. */
export const MAX_BYTES: Record<MediaKind, number> = { image: 5 * 1024 * 1024, audio: 10 * 1024 * 1024 };
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 15_000;
const PATH = "/v1/media-proxy/";
/** A proxy key: 43 base64url characters (an HMAC-SHA256). */
export const KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Whose answer handed an address out: an organisation (`tenantId`), or the platform (`null`: a list
 * the platform shows every signed-in person). Only the same organisation, or anyone signed in for the
 * platform's, may load it.
 */
export interface MediaScope {
  tenantId: string | null;
}

/** How the proxy is set up: its address, its secret and the hosts it may fetch from. */
export interface MediaProxyOptions {
  /** The API's own address (the browser loads the files from here). */
  apiUrl: string;
  /** Signs the keys. */
  secret: string;
  /** Hosts the operator added (MEDIA_PROXY_HOSTS); `*.` in front, or not, takes the subdomains. */
  hosts: string[];
  /** Tests only: plain http and private addresses (local fake providers). Never from the settings. */
  allowHttp?: boolean;
  allowPrivate?: boolean;
}

const strip = (h: string) => h.trim().toLowerCase().replace(/^\*\./, "").replace(/\.$/, "");

/** Whether `raw` is an address the proxy may fetch: https, no sign-in, a provider's host name. */
export function allowedSource(
  raw: string,
  opts: Pick<MediaProxyOptions, "hosts" | "allowHttp" | "allowPrivate">,
): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && !(opts.allowHttp && url.protocol === "http:")) return null;
  if (url.username || url.password) return null;
  // Providers serve on the standard port; a port of its own is something else.
  if (url.port && !opts.allowPrivate) return null;
  const host = url.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (isIP(host) && (!opts.allowPrivate || !isPrivateAddress(host))) return null;
  const list = [...PROVIDER_MEDIA_HOSTS, ...opts.hosts.map(strip)].filter(Boolean);
  return list.some((h) => host === h || host.endsWith(`.${h}`)) ? url : null;
}

/** The key of a provider address in a scope: the same address always gets the same key there, another organisation another one. */
export const keyOf = (secret: string, kind: MediaKind, url: string, scope: MediaScope) =>
  createHmac("sha256", secret)
    .update(`media-proxy:${kind}:${scope.tenantId ?? "platform"}:${url}`)
    .digest("base64url");

/** What the first bytes say a sound is, or null. */
function audioTypeOf(b: Buffer): string | null {
  const at = (i: number, s: string) => b.subarray(i, i + s.length).toString("latin1") === s;
  if (at(0, "ID3") || (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0 && ((b[1] ?? 0) & 0x06) !== 0))
    return "audio/mpeg";
  if (b[0] === 0xff && ((b[1] ?? 0) & 0xf6) === 0xf0) return "audio/aac";
  if (at(0, "RIFF") && at(8, "WAVE")) return "audio/wav";
  if (at(0, "OggS")) return "audio/ogg";
  if (at(0, "fLaC")) return "audio/flac";
  if (at(4, "ftyp")) return "audio/mp4";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "audio/webm";
  return null;
}

/** What the first bytes say a picture is (also GIF and AVIF, which providers use for previews), or null. */
function pictureTypeOf(b: Buffer): string | null {
  const known = imageTypeOf(b);
  if (known) return known.type;
  if (b.subarray(0, 6).toString("latin1") === "GIF87a" || b.subarray(0, 6).toString("latin1") === "GIF89a")
    return "image/gif";
  if (b.subarray(4, 12).toString("latin1") === "ftypavif") return "image/avif";
  return null;
}

/** A fetched file of the right type, or why there is none (with the status to answer). */
export type Fetched =
  { ok: true; type: string; body: Buffer } | { ok: false; status: 404 | 415 | 413 | 502; reason: string };

/** The fetch the proxy uses: public addresses only, no redirect followed by itself. */
export type ProxyFetch = (url: URL, signal: AbortSignal, allowPrivate: boolean) => Promise<Response>;

const defaultFetch: ProxyFetch = (url, signal, allowPrivate) =>
  // No header of the browser: no cookie, no referrer, nothing but what the request needs.
  outboundFetch(url, {
    signal,
    redirect: "manual",
    allowPrivate,
    headers: { accept: "image/*,audio/*;q=0.9", "user-agent": "Academy-Media/1" },
  });

type Refused = Extract<Fetched, { ok: false }>;

/** Fetches a provider's file: allowed hosts on every hop, the right type, under the size limit. */
export async function fetchPreview(
  raw: string,
  kind: MediaKind,
  opts: MediaProxyOptions,
  fetchImpl: ProxyFetch = defaultFetch,
): Promise<Fetched> {
  const url = allowedSource(raw, opts);
  if (!url) return { ok: false, status: 404, reason: "not a provider address" };
  const reached = await followRedirects(url, opts, fetchImpl);
  if ("ok" in reached) return reached;
  const { res } = reached;
  if (!res.ok || !res.body) {
    await res.body?.cancel().catch(ignoreCancelFailure);
    return {
      ok: false,
      status: res.status === 404 || res.status === 410 ? 404 : 502,
      reason: `the provider answered ${res.status}`,
    };
  }
  const max = MAX_BYTES[kind];
  const body = await readCappedResponse(res, max);
  if (!Buffer.isBuffer(body)) return body;
  // By the first bytes, never by what the provider's header says.
  const type = kind === "image" ? pictureTypeOf(body) : audioTypeOf(body);
  if (!type) return { ok: false, status: 415, reason: kind === "image" ? "not a picture" : "not a sound" };
  return { ok: true, type, body };
}

/** The final answer after the redirects, each hop checked against the allowed hosts; or why there is none. */
async function followRedirects(
  first: URL,
  opts: MediaProxyOptions,
  fetchImpl: ProxyFetch,
): Promise<{ res: Response } | Refused> {
  let url = first;
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let res: Response;
  for (let hop = 0; ; hop++) {
    try {
      res = await fetchImpl(url, signal, Boolean(opts.allowPrivate));
    } catch {
      return { ok: false, status: 502, reason: "the provider could not be reached" };
    }
    const location = [301, 302, 303, 307, 308].includes(res.status) ? res.headers.get("location") : null;
    if (!location) break;
    await res.body?.cancel().catch(ignoreCancelFailure);
    if (hop >= MAX_REDIRECTS) return { ok: false, status: 502, reason: "too many redirects" };
    const next = allowedSource(new URL(location, url).toString(), opts);
    if (!next) return { ok: false, status: 502, reason: "redirected away from the provider" };
    url = next;
  }
  return { res };
}

/** Recently fetched files, so a page full of thumbnails doesn't ask the provider again and again. */
class Cache {
  private readonly entries = new Map<string, { at: number; type: string; body: Buffer; tenantId: string | null }>();
  private bytes = 0;
  constructor(
    private readonly maxBytes = 64 * 1024 * 1024,
    private readonly ttlMs = 3600_000,
  ) {}
  get(key: string) {
    const e = this.entries.get(key);
    if (!e) return null;
    if (Date.now() - e.at > this.ttlMs) {
      this.drop(key);
      return null;
    }
    // Most recently used last.
    this.entries.delete(key);
    this.entries.set(key, e);
    return e;
  }
  set(key: string, type: string, body: Buffer, tenantId: string | null) {
    this.drop(key);
    this.entries.set(key, { at: Date.now(), type, body, tenantId });
    this.bytes += body.length;
    while (this.bytes > this.maxBytes) this.drop(this.entries.keys().next().value!);
  }
  private drop(key: string) {
    const e = this.entries.get(key);
    if (!e) return;
    this.bytes -= e.body.length;
    this.entries.delete(key);
  }
}

/** Hands out keys for provider addresses and serves their files, cached, to the key's organisation. */
export class MediaProxy {
  readonly cache = new Cache();
  constructor(
    private readonly sql: Sql,
    readonly opts: MediaProxyOptions,
    private readonly fetchImpl: ProxyFetch = defaultFetch,
  ) {}

  /** The key in one of our addresses, or null. */
  private keyIn(u: string): string | null {
    if (!u.startsWith(`${this.opts.apiUrl}${PATH}`)) return null;
    const key = u.slice(this.opts.apiUrl.length + PATH.length);
    return KEY_PATTERN.test(key) ? key : null;
  }

  /**
   * Our addresses for provider addresses, in one statement, for the scope of the answer they go into:
   * each allowed one is kept (or touched) under its key; anything else (another host, plain http, an
   * IP address) becomes null, so the browser never gets an address outside our servers. One of our
   * own addresses stays only when it belongs to the same scope: a deck brought from elsewhere doesn't
   * carry another organisation's key along.
   */
  async addresses(
    urls: readonly (string | null | undefined)[],
    kind: MediaKind,
    scope: MediaScope,
  ): Promise<(string | null)[]> {
    const asked = [...new Set(urls.flatMap((u) => (u ? [this.keyIn(u)].filter((k): k is string => k !== null) : [])))];
    const known = new Set<string>();
    if (asked.length) {
      const found = await this.sql<{ key: string }[]>`
        select key from media_proxy_refs where key = any(${asked}::text[]) and kind = ${kind} and tenant_id is not distinct from ${scope.tenantId}::uuid
      `;
      for (const f of found) known.add(f.key);
    }
    const rows = new Map<string, string>();
    const out = urls.map((u) => {
      if (!u) return null;
      const own = this.keyIn(u);
      if (own) return known.has(own) ? u : null;
      if (u.startsWith(`${this.opts.apiUrl}${PATH}`) || u.length > 4000 || !allowedSource(u, this.opts)) return null;
      const key = keyOf(this.opts.secret, kind, u, scope);
      rows.set(key, u);
      return `${this.opts.apiUrl}${PATH}${key}`;
    });
    if (rows.size) {
      const keys = [...rows.keys()];
      const values = keys.map((k) => rows.get(k)!);
      await this.sql`
        insert into media_proxy_refs (key, kind, url, tenant_id)
        select k, ${kind}, u, ${scope.tenantId}::uuid from unnest(${keys}::text[], ${values}::text[]) as t (k, u)
        on conflict (key) do update set last_used_at = now() where media_proxy_refs.last_used_at < now() - interval '1 day'
      `;
    }
    return out;
  }

  /**
   * The provider address behind one of our addresses, when it belongs to `scope`; a provider address
   * stays as it is, anything else becomes null. What a deck keeps, so it outlives our keys (swept
   * after 90 days); it becomes our address again whenever the deck is read.
   */
  async sourceOf(u: string, kind: MediaKind, scope: MediaScope): Promise<string | null> {
    const key = this.keyIn(u);
    if (!key) return u.startsWith(`${this.opts.apiUrl}${PATH}`) || !allowedSource(u, this.opts) ? null : u;
    const [row] = await this.sql<{ url: string }[]>`
      select url from media_proxy_refs where key = ${key} and kind = ${kind} and tenant_id is not distinct from ${scope.tenantId}::uuid
    `;
    return row?.url ?? null;
  }

  /** Items with their provider addresses (the fields named) replaced by ours. */
  async items<T extends object>(items: T[], fields: { [K in keyof T]?: MediaKind }, scope: MediaScope): Promise<T[]> {
    const out = items.map((i) => ({ ...i }));
    for (const [field, kind] of Object.entries(fields) as [keyof T & string, MediaKind][]) {
      const mapped = await this.addresses(
        out.map((i) => (i as Record<string, unknown>)[field] as string | null | undefined),
        kind,
        scope,
      );
      out.forEach((i, n) => {
        if ((i as Record<string, unknown>)[field] !== undefined) (i as Record<string, unknown>)[field] = mapped[n];
      });
    }
    return out;
  }

  /**
   * A file for a key, from the cache or the provider, for a signed-in person: `tenantId` is the
   * organisation of the person's session ("" or null for a session without one). A key of another
   * organisation is unknown (404, the same as a key never made); the platform's keys open for anyone
   * signed in.
   */
  async serve(key: string, viewer: { tenantId: string | null }): Promise<Fetched> {
    if (!KEY_PATTERN.test(key)) return { ok: false, status: 404, reason: "no such file" };
    const tenantId = viewer.tenantId || null;
    const hit = this.cache.get(key);
    if (hit && (hit.tenantId === null || hit.tenantId === tenantId))
      return { ok: true, type: hit.type, body: hit.body };
    const [row] = await this.sql<{ kind: MediaKind; url: string; tenantId: string | null }[]>`
      update media_proxy_refs set last_used_at = case when last_used_at < now() - interval '1 day' then now() else last_used_at end
      where key = ${key} and (tenant_id is null or tenant_id = ${tenantId}::uuid)
      returning kind, url, tenant_id
    `;
    if (!row) return { ok: false, status: 404, reason: "no such file" };
    const got = await fetchPreview(row.url, row.kind, this.opts, this.fetchImpl);
    if (got.ok) this.cache.set(key, got.type, got.body, row.tenantId);
    return got;
  }
}

/** Addresses not asked for in 90 days go. */
export async function sweepMediaProxyRefs(sql: Sql): Promise<void> {
  await sql`delete from media_proxy_refs where last_used_at < now() - interval '90 days'`;
}
