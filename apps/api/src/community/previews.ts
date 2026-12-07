import type { ProxyFallback } from "../commons/fetch.js";
import type { Sql } from "../db/client.js";
import { fetchLinked } from "../proxies/linked.js";
import type { RichNode } from "./rich.js";

/**
 * Link previews on the community board (ADR 0087): title, description and site of up to three links
 * in a post, fetched by the server and kept for a day. No pictures: an outside image in a preview
 * would tell its site who reads the post.
 */
export interface LinkPreview {
  url: string;
  title: string;
  description: string | null;
  site: string;
}

// Pages are read whole (shops' pages are large); only their head is looked at.
const MAX_BYTES = 4 * 1024 * 1024,
  HEAD_BYTES = 512 * 1024,
  TIMEOUT_MS = 8000,
  KEEP_MS = 24 * 3600 * 1000;

export function linksOf(format: string, body: string, doc: unknown): string[] {
  const found: string[] = [];
  const add = (raw: string) => {
    try {
      const u = new URL(raw);
      if (["http:", "https:"].includes(u.protocol) && !found.includes(u.toString())) found.push(u.toString());
    } catch {
      /* not a link */
    }
  };
  if (format === "rich" && doc) {
    const walk = (n: RichNode) => {
      n.marks?.forEach((m) => {
        if (m.type === "link" && typeof m.attrs?.href === "string") add(m.attrs.href);
      });
      n.content?.forEach(walk);
    };
    walk(doc as RichNode);
  }
  for (const m of body.matchAll(/https?:\/\/[^\s<>()"'\]]+/g)) add(m[0].replace(/[.,;:!?]+$/, ""));
  return found.slice(0, 3);
}

/**
 * One read of a public page (every resolved address checked before connecting, redirects re-checked),
 * through the platform's proxies after a block when link previews use them (ADR 0207). The HTML only.
 */
export async function fetchPage(
  target: string,
  allowPrivate = false,
  proxy?: ProxyFallback,
): Promise<{ url: string; html: string } | null> {
  try {
    new URL(target);
  } catch {
    return null;
  }
  const read = await fetchLinked(
    target,
    { accept: "text/html,application/xhtml+xml", maxBytes: MAX_BYTES, timeoutMs: TIMEOUT_MS, allowPrivate },
    proxy,
  );
  if (!read || !read.page.contentType.includes("html")) return null;
  return { url: read.page.url, html: read.page.body.toString("utf8") };
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, " ")
    .trim();

/** A page's `<meta property|name|itemprop="…" content="…">`, decoded; null when it has none. */
export function metaContent(html: string, name: string): string | null {
  for (const tag of html.slice(0, HEAD_BYTES).match(/<meta\b[^>]*>/gi) ?? []) {
    const key = /\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    if (key === name) {
      const v = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
      if (v) return decode(v);
    }
  }
  return null;
}

export function parsePreview(url: string, html: string): LinkPreview | null {
  const head = html.slice(0, HEAD_BYTES);
  const meta = (name: string) => metaContent(head, name);
  const title =
    meta("og:title") ??
    (/<title[^>]*>([^<]*)<\/title>/i.exec(head)?.[1] ? decode(/<title[^>]*>([^<]*)<\/title>/i.exec(head)![1]!) : null);
  if (!title) return null;
  const description = meta("og:description") ?? meta("description");
  return {
    url,
    title: title.slice(0, 200),
    description: description ? description.slice(0, 300) : null,
    site: (meta("og:site_name") ?? new URL(url).hostname).slice(0, 100),
  };
}

/** Previews of a post's links, from the day-old cache or fetched now (failures are remembered too). */
export async function previews(
  sql: Sql,
  urls: string[],
  allowPrivate = false,
  proxy?: ProxyFallback,
): Promise<LinkPreview[]> {
  const out: LinkPreview[] = [];
  for (const url of urls) {
    const [c] = await sql<
      { ok: boolean; title: string | null; description: string | null; site: string | null; fetchedAt: Date }[]
    >`
      select ok, title, description, site, fetched_at from community_link_previews where url = ${url}`;
    if (c && Date.now() - c.fetchedAt.getTime() < KEEP_MS) {
      if (c.ok && c.title)
        out.push({ url, title: c.title, description: c.description, site: c.site ?? new URL(url).hostname });
      continue;
    }
    const page = await fetchPage(url, allowPrivate, proxy);
    const p = page ? parsePreview(url, page.html) : null;
    await sql`insert into community_link_previews (url, ok, title, description, site) values (${url}, ${!!p}, ${p?.title ?? null}, ${p?.description ?? null}, ${p?.site ?? null})
      on conflict (url) do update set ok = excluded.ok, title = excluded.title, description = excluded.description, site = excluded.site, fetched_at = now()`;
    if (p) out.push(p);
  }
  return out;
}
