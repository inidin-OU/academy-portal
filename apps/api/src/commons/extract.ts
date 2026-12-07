import type { SourceLicense } from "@academy/contracts";

/**
 * What a page says, as Markdown for the passages (ADR 0123), and what it says about itself: title,
 * publisher, date, language and licence. HTML is read here (headings, paragraphs, lists and tables
 * of the main content, without navigation, scripts and forms); PDFs go to Docling.
 */

export interface PageMeta {
  title: string | null;
  publisher: string | null;
  publishedAt: string | null;
  language: string | null;
  /** What the page says about its licence (rel=license, Creative Commons links, public domain marks). */
  license: SourceLicense | null;
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  laquo: "«",
  raquo: "»",
  bdquo: "„",
  ldquo: "“",
  rdquo: "”",
  lsquo: "‘",
  rsquo: "’",
  auml: "ä",
  ouml: "ö",
  uuml: "ü",
  Auml: "Ä",
  Ouml: "Ö",
  Uuml: "Ü",
  szlig: "ß",
  eacute: "é",
  egrave: "è",
  agrave: "à",
  ccedil: "ç",
  sect: "§",
  euro: "€",
  copy: "©",
};

export const decodeEntities = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name] ?? m);

const clean = (s: string) =>
  decodeEntities(s.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

function metaContent(html: string, keys: string[]): string | null {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = /\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    if (!key || !keys.includes(key)) continue;
    const v = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (v && v.trim()) return clean(v);
  }
  return null;
}

/** The licence a page names: Creative Commons links (rel=license first), public domain marks. */
export function licenseOf(html: string): SourceLicense | null {
  const links = [...html.matchAll(/<(?:a|link)\b[^>]*rel\s*=\s*["'][^"']*\blicense\b[^"']*["'][^>]*>/gi)].map(
    (m) => m[0],
  );
  const hrefs = links.map((l) => /\bhref\s*=\s*["']([^"']+)["']/i.exec(l)?.[1] ?? "");
  const all = hrefs.length
    ? hrefs
    : [...html.matchAll(/creativecommons\.org\/(?:licenses|publicdomain)\/[a-z0-9-/.]+/gi)].map((m) => m[0]);
  for (const h of all) {
    const l = h.toLowerCase();
    if (/publicdomain\/zero|\/cc0/.test(l)) return "cc0";
    if (/publicdomain\/mark/.test(l)) return "public_domain";
    if (/licenses\/by-sa\//.test(l)) return "cc_by_sa";
    if (/licenses\/by\//.test(l)) return "cc_by";
    // NC and ND licences don't allow what the courses do with a text (sell it, change it).
    if (/licenses\/by-(nc|nd)/.test(l)) return "copyrighted";
  }
  if (/\bpublic domain\b|\bgemeinfrei\b/i.test(html.slice(-20_000))) return "public_domain";
  return null;
}

export function pageMeta(html: string, url: string): PageMeta {
  const head = html.slice(0, 300_000);
  const title =
    metaContent(head, ["og:title", "dc.title", "dcterms.title"]) ??
    (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1]
      ? clean(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)![1]!)
      : null);
  const date = metaContent(head, [
    "article:published_time",
    "article:modified_time",
    "dc.date",
    "dcterms.date",
    "dcterms.modified",
    "date",
    "last-modified",
    "datepublished",
    "datemodified",
  ]);
  const lang = /<html\b[^>]*\blang\s*=\s*["']([a-z]{2})/i.exec(head)?.[1]?.toLowerCase() ?? null;
  return {
    title: title ? title.slice(0, 300) : null,
    publisher: (
      metaContent(head, ["og:site_name", "dc.publisher", "dcterms.publisher", "author"]) ?? new URL(url).hostname
    ).slice(0, 200),
    publishedAt: date && !Number.isNaN(Date.parse(date)) ? new Date(date).toISOString().slice(0, 10) : null,
    language: lang,
    license: licenseOf(html),
  };
}

/** The main part of a page: <main> or <article> where there is one, else <body>; without what isn't content. */
function mainPart(html: string): string {
  const body =
    /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html)?.[1] ??
    /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(html)?.[1] ??
    /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html)?.[1] ??
    html;
  return body
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(
      /<(script|style|noscript|template|svg|canvas|iframe|form|nav|header|footer|aside|button|select)\b[\s\S]*?<\/\1>/gi,
      " ",
    );
}

/** HTML as Markdown: headings, paragraphs, list items and table rows; everything else as plain text. */
export function htmlToMarkdown(html: string): string {
  const part = mainPart(html)
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, t) => `\n\n${"#".repeat(Number(n))} ${clean(t)}\n\n`)
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, t) => `\n- ${clean(t)}\n`)
    .replace(
      /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi,
      (_, row: string) =>
        `\n| ${[...row.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => clean(c[1]!)).join(" | ")} |\n`,
    )
    .replace(/<\/(p|div|section|blockquote|pre|table|ul|ol|dl|dd|dt)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n");
  return decodeEntities(part.replace(/<[^>]+>/g, " "))
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
