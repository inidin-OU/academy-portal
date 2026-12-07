// What the docs site gives search engines and AI assistants (ADR 0274): robots.txt, the sitemap's
// filter and llms.txt (llmstxt.org). Plain functions, so test/seo.test.mjs checks them without a build.

/** The old /de/… addresses are forwarding pages (src/pages/de, noindex): no page of the sitemap. */
export const inSitemap = (page) => !new URL(page).pathname.startsWith("/de/");

/** Every crawler may read everything; the sitemap named when the site's address is known. */
export function robotsTxt(site) {
  return [
    "User-agent: *",
    "Allow: /",
    ...(site ? ["", `Sitemap: ${new URL("/sitemap-index.xml", site).href}`] : []),
    "",
  ].join("\n");
}

const line = (text) =>
  String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();

/** A search result's description: about this long at most, as search engines show it. */
const SUMMARY = 160;

/**
 * A page's description when it names none (most handbook pages): its first paragraph of prose,
 * without the "Where:" line, pictures, headings, lists, tables or asides, as plain text, cut at a
 * sentence (else a word) within 160 characters. Undefined when the page has no such paragraph.
 */
export function summaryOf(markdown) {
  const paragraph = String(markdown ?? "")
    .replace(/^:::[\s\S]*?^:::\s*$/gm, "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .find((p) => p && !/^(#|!\[|-|\*\s|\d+\.|\||>|:::|<|import |\*\*Where)/.test(p));
  if (!paragraph) return undefined;
  const text = line(
    paragraph
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[*_`]/g, ""),
  );
  if (text.length <= SUMMARY) return text || undefined;
  const cut = text.slice(0, SUMMARY);
  const sentence = cut.lastIndexOf(". ");
  if (sentence > SUMMARY / 2) return cut.slice(0, sentence + 1);
  return `${cut.slice(0, cut.lastIndexOf(" "))} …`;
}

/** Puts a description into a page's head (src/route-data.ts): the meta description and og:description. */
export function withDescription(head, description) {
  const out = head.filter(
    (t) => !(t.tag === "meta" && (t.attrs?.name === "description" || t.attrs?.property === "og:description")),
  );
  out.push(
    { tag: "meta", attrs: { name: "description", content: description } },
    { tag: "meta", attrs: { property: "og:description", content: description } },
  );
  return out;
}

/**
 * llms.txt: the handbooks' name as the H1, the start page's description as the summary, one list
 * per handbook with each page's title, address and description. Without DOCS_SITE_URL the addresses
 * stay relative.
 */
export function llmsTxt({ site, home, handbooks }) {
  const address = (path) => (site ? new URL(path, site).href : path);
  const page = (id) => `/${id}/`;
  const out = [`# ${line(home?.title) || "Handbooks"}`, ""];
  if (home?.description) out.push(`> ${line(home.description)}`, "");
  out.push(
    "One handbook per role, from learners to the people who run a server. The API reference is in the handbook for developers.",
    "",
  );
  for (const h of handbooks) {
    out.push(`## ${line(h.start?.title) || h.label}`, "");
    if (h.start?.description) out.push(line(h.start.description), "");
    out.push(`- [${line(h.start?.title) || h.label}](${address(page(`en/${h.id}`))}): start page`);
    for (const p of h.pages)
      out.push(`- [${line(p.title)}](${address(page(p.id))})${p.description ? `: ${line(p.description)}` : ""}`);
    out.push("");
  }
  return out.join("\n");
}
