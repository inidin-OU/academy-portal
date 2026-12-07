/** Where the sources' interfaces are, and the small helpers the knowledge APIs share. */
import type { KnowledgeApiKind, SourceTrust, TopicDomain } from "@academy/contracts";

/** Where the sources' interfaces are (tests point them to a local server). */
export interface KnowledgeApiUrls {
  wikipedia: (language: string) => string;
  cellarSparql: string;
  cellarResource: string;
  gesetze: string;
  openalex: string;
  cisaKev: string;
  europepmc: string;
  googleKnowledge: string;
  learnMcp: string;
  /** Where a Learn article's public repository and its licence are checked. */
  githubApi: string;
  githubRaw: string;
}

/** The text of an MCP tool's result. */
export const textOf = (result: unknown) =>
  ((result as { content?: { type: string; text?: string }[] } | null)?.content ?? [])
    .filter((c) => c.type === "text")
    .map((c) => c.text ?? "")
    .join("\n");

export const DEFAULT_API_URLS: KnowledgeApiUrls = {
  wikipedia: (language) => `https://${language}.wikipedia.org`,
  cellarSparql: "https://publications.europa.eu/webapi/rdf/sparql",
  cellarResource: "http://publications.europa.eu/resource",
  gesetze: "https://www.gesetze-im-internet.de",
  openalex: "https://api.openalex.org",
  cisaKev: "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json",
  europepmc: "https://www.ebi.ac.uk/europepmc/webservices/rest",
  googleKnowledge: "https://developerknowledge.googleapis.com",
  learnMcp: "https://learn.microsoft.com/api/mcp",
  githubApi: "https://api.github.com",
  githubRaw: "https://raw.githubusercontent.com",
};

/** EUR-Lex's three-letter codes of our languages. */
export const EU3: Record<string, string> = { de: "DEU", en: "ENG", fr: "FRA", es: "SPA", it: "ITA", et: "EST" };

export interface Row {
  kind: KnowledgeApiKind;
  enabled: boolean;
  apiKey: Buffer | null;
  contact: string | null;
  settings: { languages?: string[]; fields?: TopicDomain[]; trust?: SourceTrust; perMinute?: number };
  updatedAt: Date;
}

/** The words of a query worth matching in titles: four letters and more, longest first. */
export const keywords = (q: string, n: number) =>
  [...new Set((q.toLowerCase().match(/[\p{L}\p{N}-]{4,}/gu) ?? []).filter((w) => !STOP.has(w)))]
    .sort((a, b) => b.length - a.length)
    .slice(0, n);
const STOP = new Set([
  "what",
  "which",
  "when",
  "where",
  "does",
  "with",
  "from",
  "that",
  "this",
  "have",
  "wird",
  "werden",
  "welche",
  "welcher",
  "welches",
  "warum",
  "wann",
  "nach",
  "eine",
  "einer",
  "einem",
  "einen",
  "sind",
  "kann",
  "können",
  "über",
  "unter",
  "beim",
  "oder",
  "auch",
  "dass",
  "wenn",
  "dies",
  "diese",
  "comment",
  "quelle",
  "quels",
  "pour",
  "dans",
  "avec",
  "como",
  "cual",
  "para",
  "quale",
  "come",
  "della",
]);
