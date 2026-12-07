// What the docs site's footer shows (ADR 0274): who runs the site, as the E-Commerce Directive
// (Art. 5) and Estonia's Information Society Services Act (§ 4) ask of every public website of a
// company, and links to the legal texts on the website. All of it is the operator's data from the API
// (scripts/brand.mjs writes it into src/brand/brand.json at build time); the code names no one.

/** The legal texts the footer links, each only while published (GET /v1/legal), in this order. */
export const FOOTER_LEGAL = [
  { doc: "imprint", label: "Legal notice" },
  { doc: "privacy", label: "Privacy policy" },
  { doc: "cookies", label: "Cookie policy" },
];

/**
 * The website with the legal texts (/legal/<document>, ADR 0282): DOCS_WEBSITE_URL, else the docs
 * site's own address without "docs." in front (docs.academy.example → academy.example), as the
 * portal finds it without "portal.". Null when neither is known (CI, a local build).
 */
export function websiteOf(docsSiteUrl, override) {
  const given = override?.trim();
  if (given) {
    try {
      return new URL(given).origin;
    } catch {
      return null;
    }
  }
  if (!docsSiteUrl?.trim()) return null;
  try {
    const url = new URL(docsSiteUrl.trim());
    if (!url.hostname.startsWith("docs.")) return null;
    url.hostname = url.hostname.slice("docs.".length);
    return url.origin;
  } catch {
    return null;
  }
}

const text = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
const http = (v) => {
  const s = text(v);
  if (!s) return null;
  try {
    const url = new URL(s);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
};

/**
 * The footer from the operator's public view (GET /v1/public/operator), the published legal
 * documents (GET /v1/legal → documents; null when unknown) and the website. Without a configured
 * operator it names no one: no company, no address, no links.
 */
export function footerOf(operator, documents, website) {
  const configured = operator && operator.configured !== false;
  const company = configured ? text(operator.company) : null;
  if (!company) return null;
  // Unknown (the API didn't list them): the two every website must have; the website shows its own
  // text when a document isn't published.
  const published = documents ? (doc) => Boolean(documents[doc]) : (doc) => doc === "imprint" || doc === "privacy";
  const email = text(operator.email);
  return {
    company,
    address: Array.isArray(operator.address) ? operator.address.map(text).filter(Boolean) : [],
    email: email && /^[^\s@]+@[^\s@]+$/.test(email) ? email : null,
    phone: text(operator.phone),
    registrationNumber: text(operator.registrationNumber),
    vatNumber: text(operator.vatNumber),
    website: http(operator.websiteUrl)
      ? {
          url: http(operator.websiteUrl),
          label: text(operator.websiteLabel) ?? new URL(http(operator.websiteUrl)).host,
        }
      : null,
    legal: website
      ? FOOTER_LEGAL.filter((l) => published(l.doc)).map((l) => ({ label: l.label, url: `${website}/legal/${l.doc}` }))
      : [],
  };
}
