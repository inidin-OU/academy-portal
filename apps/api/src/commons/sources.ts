import {
  REFRESH_DAYS,
  type SourceKind,
  type SourceLicense,
  type SourceLight,
  type SourceTrust,
  type TopicDomain,
} from "@academy/contracts";

/**
 * How far a source is trusted, which group it belongs to and what its licence allows (ADR 0123,
 * concept 3.2, 6.2). Official: laws and their portals, authorities, standards bodies and vendors'
 * own documentation (seal S3). Sources of one group never confirm each other (seal S2): one
 * publisher, its mirrors and its language versions.
 */

export interface Known {
  /** A host, or a domain with all its subdomains (`.gov`). */
  host: string;
  trust: SourceTrust;
  /** What it is published under, when the site says nothing itself. */
  license?: SourceLicense;
  /** Its group, when it isn't the domain itself (e.g. all Wikipedias are one). */
  group?: string;
  /** The fields it is responsible for (ADR 0126): outside them it counts as a general source. None: every field. */
  fields?: TopicDomain[];
  /** What kind of source it is, and how often its pages are checked again (ADR 0162); else as its fields and trust suggest. */
  kind?: SourceKind;
  refreshDays?: number;
}

// What each kind of site is responsible for.
const LAW: TopicDomain[] = ["law", "tax"];
const AUTHORITY: TopicDomain[] = ["law", "tax", "business", "health"];
const SECURITY: TopicDomain[] = ["security", "tech", "standards", "law"];
const STANDARDS: TopicDomain[] = ["standards", "tech", "security"];
const VENDOR: TopicDomain[] = ["product", "tech"];

export const KNOWN: Known[] = [
  // Laws and their portals: legislation is free to reuse (EU: Decision 2011/833/EU; Germany: § 5 UrhG; Estonia: Copyright Act § 5).
  { host: "eur-lex.europa.eu", trust: "official", license: "official_work", fields: LAW },
  { host: "riigiteataja.ee", trust: "official", license: "official_work", fields: LAW },
  { host: "gesetze-im-internet.de", trust: "official", license: "official_work", fields: LAW },
  { host: "ris.bka.gv.at", trust: "official", license: "official_work", fields: LAW },
  { host: "fedlex.admin.ch", trust: "official", license: "official_work", fields: LAW },
  { host: "legifrance.gouv.fr", trust: "official", license: "official_work", fields: LAW },
  { host: "legislation.gov.uk", trust: "official", license: "official_work", fields: LAW },
  { host: "boe.es", trust: "official", license: "official_work", fields: LAW },
  { host: "normattiva.it", trust: "official", license: "official_work", fields: LAW },
  // The EU's Publications Office (Cellar): the Official Journal and EUR-Lex texts for machines (EUR-Lex's own pages turn bots away).
  { host: "publications.europa.eu", trust: "official", license: "official_work", fields: LAW },
  { host: "op.europa.eu", trust: "official", license: "official_work", group: "publications.europa.eu", fields: LAW },
  // The Commission's websites: reuse under CC BY 4.0 unless a page says otherwise (Decision 2011/833/EU, C(2019) 1655).
  { host: ".ec.europa.eu", trust: "official", license: "cc_by", fields: AUTHORITY },
  { host: "enisa.europa.eu", trust: "official", fields: SECURITY },
  // Authorities (their pages are official, their texts not always free: the page says).
  { host: ".europa.eu", trust: "official", fields: AUTHORITY },
  { host: "bsi.bund.de", trust: "official", fields: SECURITY },
  { host: ".bund.de", trust: "official", fields: AUTHORITY },
  { host: "nist.gov", trust: "official", license: "public_domain", fields: SECURITY },
  { host: "cisa.gov", trust: "official", license: "public_domain", fields: SECURITY },
  { host: ".gov", trust: "official", license: "public_domain", fields: AUTHORITY },
  { host: ".gov.uk", trust: "official", fields: AUTHORITY },
  { host: ".gouv.fr", trust: "official", fields: AUTHORITY },
  { host: ".admin.ch", trust: "official", fields: AUTHORITY },
  { host: ".gv.at", trust: "official", fields: AUTHORITY },
  { host: "ria.ee", trust: "official", fields: SECURITY },
  { host: "aki.ee", trust: "official", fields: LAW },
  { host: "andmekaitse.ee", trust: "official", fields: LAW },
  // Standards bodies.
  { host: "iso.org", trust: "official", fields: STANDARDS },
  { host: "iec.ch", trust: "official", fields: STANDARDS },
  { host: "etsi.org", trust: "official", fields: STANDARDS },
  { host: "cen-cenelec.eu", trust: "official", fields: STANDARDS },
  { host: "w3.org", trust: "official", fields: STANDARDS },
  { host: "rfc-editor.org", trust: "official", fields: STANDARDS },
  { host: "datatracker.ietf.org", trust: "official", group: "ietf.org", fields: STANDARDS },
  { host: "owasp.org", trust: "expert", license: "cc_by_sa", fields: ["security", "tech"] },
  // Vendors' own documentation: official for their products and their technology.
  { host: "docs.aws.amazon.com", trust: "official", group: "amazon.com", fields: VENDOR },
  { host: "aws.amazon.com", trust: "official", group: "amazon.com", fields: VENDOR },
  { host: "learn.microsoft.com", trust: "official", group: "microsoft.com", fields: VENDOR },
  { host: "azure.microsoft.com", trust: "official", group: "microsoft.com", fields: VENDOR },
  { host: "cloud.google.com", trust: "official", group: "google.com", fields: VENDOR },
  { host: "docs.python.org", trust: "official", license: "open_docs", fields: VENDOR },
  { host: "developer.mozilla.org", trust: "official", license: "cc_by_sa", fields: VENDOR },
  { host: "go.dev", trust: "official", license: "cc_by", fields: VENDOR },
  { host: "docs.oracle.com", trust: "official", fields: VENDOR },
  { host: "kubernetes.io", trust: "official", license: "cc_by", fields: VENDOR },
  { host: "docs.docker.com", trust: "official", fields: VENDOR },
  { host: "postgresql.org", trust: "official", license: "open_docs", fields: VENDOR },
  // Reference works and science.
  { host: ".wikipedia.org", trust: "general", license: "cc_by_sa", group: "wikipedia" },
  { host: ".wikibooks.org", trust: "general", license: "cc_by_sa", group: "wikibooks" },
  { host: "openstax.org", trust: "expert", license: "cc_by" },
  { host: "ncbi.nlm.nih.gov", trust: "expert", group: "nih.gov", fields: ["health", "science"] },
  { host: "doi.org", trust: "expert" },
  { host: "bpb.de", trust: "expert" },
];

/**
 * How far a source counts for a claim of a field: as trusted where it is responsible, as a
 * general source elsewhere (EUR-Lex on how a VPN works, a vendor's documentation on a law).
 */
export function trustFor(
  trust: SourceTrust,
  fields: readonly string[] | null | undefined,
  domain: string,
): SourceTrust {
  if (!fields?.length || fields.includes(domain) || trust === "general" || trust === "low") return trust;
  return "general";
}

/** Domains under which each next label is a publisher of its own (europa.eu → eur-lex.europa.eu, ec.europa.eu …). */
const UMBRELLAS = ["europa.eu", "bund.de", "gov.uk", "gouv.fr", "admin.ch", "gv.at", "gov"];
/** Two-part public suffixes: the registrable domain has three labels below them. */
const TWO_PART = /\.(co|ac|gov|org|net|com|edu)\.(uk|jp|nz|au|za|in|br|tr)$/;

const hostOf = (url: string) => new URL(url).hostname.toLowerCase().replace(/^www\./, "");

/** The platform's own entries (Course studio → Knowledge base → Trusted sites): before the built-in list. */
let custom: Known[] = [];
export const setCustomSources = (list: Known[]) => {
  custom = list;
};

function match(list: Known[], host: string): Known | undefined {
  const exact = list.find((k) => !k.host.startsWith(".") && (host === k.host || host.endsWith(`.${k.host}`)));
  if (exact) return exact;
  return list
    .filter((k) => k.host.startsWith(".") && (host.endsWith(k.host) || host === k.host.slice(1)))
    .sort((a, b) => b.host.length - a.host.length)[0];
}

function known(host: string): Known | undefined {
  const own = match(custom, host);
  if (own) return own;
  const exact = KNOWN.find((k) => !k.host.startsWith(".") && (host === k.host || host.endsWith(`.${k.host}`)));
  if (exact) return exact;
  // The longest matching suffix decides (.gov.uk over .uk).
  return KNOWN.filter((k) => k.host.startsWith(".") && (host.endsWith(k.host) || host === k.host.slice(1))).sort(
    (a, b) => b.host.length - a.host.length,
  )[0];
}

/** The publisher's group: the registrable domain, under umbrella domains one label more. */
export function originGroup(url: string): string {
  const host = hostOf(url);
  const k = known(host);
  if (k?.group) return k.group;
  const labels = host.split(".");
  for (const u of UMBRELLAS) {
    if (host === u || host.endsWith(`.${u}`)) {
      const n = u.split(".").length + 1;
      return labels.slice(-n).join(".");
    }
  }
  return labels.slice(TWO_PART.test(host) ? -3 : -2).join(".");
}

export interface SourceClass {
  trust: SourceTrust;
  originGroup: string;
  license: SourceLicense;
  /** The fields the site is responsible for (null: every field). */
  fields: TopicDomain[] | null;
  /** Free licences and official works: their passages may be held for the run that reads them (ADR 0234). */
  keepsText: boolean;
}

export const FREE_LICENSES: readonly SourceLicense[] = [
  "public_domain",
  "official_work",
  "cc0",
  "cc_by",
  "cc_by_sa",
  "open_docs",
];

/** How a source counts: by its site, the licence the page names first, else the site's. */
export function classify(url: string, pageLicense: SourceLicense | null): SourceClass {
  const k = known(hostOf(url));
  const license = pageLicense ?? k?.license ?? "unknown";
  return {
    trust: k?.trust ?? "general",
    originGroup: originGroup(url),
    license,
    keepsText: FREE_LICENSES.includes(license),
    fields: k?.fields?.length ? k.fields : null,
  };
}

/** Fields where seal S3 needs an official source (concept 6.2). */
export const REGULATED_DOMAINS = ["law", "tax", "health", "security", "standards", "product"] as const;

/** A web address as kept: no fragment, no tracking parameters, no trailing slash on paths. */
export function normaliseUrl(raw: string): string {
  const u = new URL(raw);
  u.hash = "";
  // A copy: deleting from the live list while walking it would skip the next key.
  for (const p of Array.from(u.searchParams.keys())) if (/^(utm_|fbclid|gclid|mc_)/i.test(p)) u.searchParams.delete(p);
  u.hostname = u.hostname.toLowerCase();
  if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, "");
  return u.toString();
}

// ── Kinds, freshness and the traffic light (ADR 0162) ──

const BLOGS =
  /(^|\.)(medium\.com|substack\.com|reddit\.com|stackoverflow\.com|stackexchange\.com|dev\.to|wordpress\.com|blogspot\.com|quora\.com|linkedin\.com)$/;
const REFERENCE = /(^|\.)(wikipedia\.org|wikibooks\.org|britannica\.com|bpb\.de|owasp\.org)$/;
const TEXTBOOKS = /(^|\.)(openstax\.org|oercommons\.org|libretexts\.org)$/;

/**
 * Gambling, adult and search-engine-optimisation sites are never read (ADR 0162): the web search
 * returns them for almost any topic. Judged by the host's labels, so a word inside a path doesn't count.
 */
const SPAM_IN = /casino|slots|spielhalle|spielothek|poker|porn|escort|betting/;
const SPAM_LABEL = new Set(["seo", "bet", "wetten", "xxx", "sex", "adult", "loan", "loans"]);
export const spam = (host: string) => host.split(/[.-]/).some((l) => SPAM_IN.test(l) || SPAM_LABEL.has(l));

/** What kind of source a page is: from the trusted list, else from its site's fields and trust, else from its address. */
export function kindOf(url: string): SourceKind {
  const host = hostOf(url);
  const k = known(host);
  if (k?.kind) return k.kind;
  if (REFERENCE.test(host)) return "reference";
  if (TEXTBOOKS.test(host)) return "textbook";
  if (BLOGS.test(host) || host.startsWith("blog.") || /\/blog(s)?\//.test(new URL(url).pathname)) return "blog";
  if (k?.trust === "official") {
    const f = k.fields ?? [];
    if (f.length && f.every((x) => x === "law" || x === "tax")) return "law";
    if (f.includes("standards") && !f.includes("law")) return "standard";
    if (f.includes("product")) return "vendor";
    return "authority";
  }
  return "article";
}

/** Days between checks of a page: the trusted list's interval for its site, else its kind's. */
export function refreshDaysOf(url: string, kind: SourceKind = kindOf(url)): number {
  return known(hostOf(url))?.refreshDays ?? REFRESH_DAYS[kind];
}

/**
 * A page's light for a field (ADR 0162): green when its site is trusted (official or expert) for the
 * field, red when it isn't trusted at all, yellow for anything new or general.
 */
export function lightOf(url: string, domain: string): SourceLight {
  const host = hostOf(url);
  if (spam(host)) return "red";
  const k = known(host);
  if (!k) return "yellow";
  if (k.trust === "low") return "red";
  if (
    (k.trust === "official" || k.trust === "expert") &&
    (!k.fields?.length || k.fields.includes(domain as TopicDomain))
  )
    return "green";
  return "yellow";
}

export { hostOf };

/** EUR-Lex's three-letter language codes. */
const EU3: Record<string, string> = { de: "deu", en: "eng", fr: "fra", es: "spa", it: "ita" };

/**
 * An EU act in the official version of a language (ADR 0163): EUR-Lex has every act in all official
 * languages, so a course links to the one its learners read. Other addresses stay as they are.
 */
export function officialVersion(url: string, language: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  if (!/(^|\.)eur-lex\.europa\.eu$/.test(u.hostname)) return url;
  if (/\/legal-content\/[A-Z]{2}\//.test(u.pathname)) {
    u.pathname = u.pathname.replace(/\/legal-content\/[A-Z]{2}\//, `/legal-content/${language.toUpperCase()}/`);
    return u.toString();
  }
  const three = EU3[language];
  if (three && /\/eli\/.+\/oj(\/[a-z]{3})?$/.test(u.pathname)) {
    u.pathname = u.pathname.replace(/\/oj(\/[a-z]{3})?$/, `/oj/${three}`);
    return u.toString();
  }
  return url;
}

/** Country endings of a language's official sites, its own first. */
const OWN_TLDS: Record<string, string[]> = {
  de: [".de", ".at", ".ch"],
  fr: [".fr", ".be"],
  es: [".es"],
  it: [".it"],
  en: [".gov", ".uk", ".europa.eu"],
};

/**
 * The official sites of a field (ADR 0162), those of the language's countries first: the targeted
 * search asks each of them once more for a question, because general web search ranks blogs and
 * vendors above authorities.
 */
export function officialHostsFor(domain: string, language: string, limit = 1): string[] {
  const all = [...custom, ...KNOWN].filter(
    (k) =>
      k.trust === "official" &&
      !k.host.startsWith(".") &&
      (!k.fields?.length || k.fields.includes(domain as TopicDomain)),
  );
  const own = all.filter((k) => (OWN_TLDS[language] ?? []).some((t) => k.host.endsWith(t)));
  return [...new Set([...own, ...all].map((k) => k.host))].slice(0, limit);
}
