import { z } from "zod";
import { Locale } from "./languages";

/**
 * The knowledge base of the course factory (ADR 0123, 0253): the web search that finds sources, the
 * trusted sites, the glossary, and the knowledge APIs and providers. It belongs to the platform; no
 * organisation's knowledge and no person's data go into it.
 */

/** Web search with an own index: Mojeek first, Brave as fallback (they serve in their order). */
export const searchVendors = ["mojeek", "brave"] as const;
export const SearchVendor = z.enum(searchVendors);
export type SearchVendor = z.infer<typeof SearchVendor>;

/** Euros per 1,000 queries as published in October 2026 (Mojeek ≈ £2, Brave ≈ $5), to start with. */
export const SEARCH_DEFAULT_PRICES: Record<SearchVendor, number> = { mojeek: 0, brave: 0 };

/** How far a source is trusted: official (laws, authorities, standards bodies, vendors' own docs), expert, general (e.g. Wikipedia), low. */
export const sourceTrusts = ["official", "expert", "general", "low"] as const;
export type SourceTrust = (typeof sourceTrusts)[number];

export const sourceLicenses = [
  "public_domain",
  "official_work",
  "cc0",
  "cc_by",
  "cc_by_sa",
  "open_docs",
  "copyrighted",
  "unknown",
] as const;
export type SourceLicense = (typeof sourceLicenses)[number];

// ── Claims and their seals (ADR 0124, concept 6) ──

/** Which knowledge a topic is about; law, tax, health, security, standards and products are regulated (seal S3). */
export const topicDomains = [
  "law",
  "tax",
  "health",
  "security",
  "standards",
  "product",
  "tech",
  "science",
  "business",
  "general",
] as const;
export const TopicDomain = z.enum(topicDomains);
export type TopicDomain = z.infer<typeof TopicDomain>;

export type SealState = "passed" | "failed" | "open";
/**
 * S1 evidence, S2 a second independent source, S3 an official source (regulated fields), S4 no
 * contradiction that counts (a lower rank's is overruled), S5 current, S6 a second model of
 * another provider confirms the official source.
 */
export type Seals = Partial<
  Record<"s1" | "s2" | "s3" | "s4" | "s5" | "s6" | "s7", { state: SealState; note?: string }>
>;

// ── Runs of the course factory and the measuring stand (ADR 0124) ──

/** The limits of a run, versioned with it (the measuring stand compares runs by them). */
export const PrefillConfig = z.object({
  /** Queries the research asks the web search. */
  queries: z.number().int().min(1).max(30).default(8),
  /** Pages read at most. */
  pages: z.number().int().min(1).max(200).default(30),
  /** Claims taken from one source at most. */
  claimsPerSource: z.number().int().min(1).max(60).default(15),
  /** Passages of other sources a claim is checked against (seal S2) before the web is asked. */
  candidates: z.number().int().min(1).max(10).default(4),
  /** Whether S2 may search the web when the knowledge base has no second source. */
  webForSecond: z.boolean().default(true),
  /**
   * The second check by a model of another provider (S6, task "Course studio: second check"):
   * off, for claims resting on one official source (enough to confirm them), or for every claim.
   */
  secondCheck: z.enum(["off", "official", "all"]).default("official"),
  /**
   * Confirmed claims of its own (from the model's knowledge, checked against sources) a run must have
   * to skip the web research (ADR 0128, 0173); then only seeds are read. Nothing is taken over from
   * another run (ADR 0233).
   */
  enoughClaims: z.number().int().min(0).max(1000).default(60),
  /**
   * A course run first writes the claims its objectives need from the model's own knowledge, then
   * looks for one source for each (ADR 0173): the knowledge base, the knowledge sources, the web.
   */
  recall: z.boolean().default(false),
  /** Claims written from the model's knowledge at most. */
  recallClaims: z.number().int().min(1).max(80).default(30),
  /**
   * A claim without a source may still be used when three models of different providers agree on it
   * (the task "Course studio: third check" and the second check, both other providers than the plan's);
   * only outside regulated fields, without numbers or dates, for knowledge that doesn't change.
   */
  consensus: z.boolean().default(false),
});
export type PrefillConfig = z.infer<typeof PrefillConfig>;

/** A course made for a person, theirs to open and to download (ADR 0159). */
export interface OwnedCourseView {
  id: string;
  title: string;
  summary: string;
  createdAt: string;
  /** Last revised because claims changed (ADR 0158), if ever. */
  revisedAt: string | null;
  lessons: number;
  /** Made in an organisation for one of its people (ADR 0161), not a Pro course of the account. */
  organisation: boolean;
  /** An organisation's course its person shared with the trainers. */
  shared: boolean;
  /** Whether it may be downloaded: always a Pro course, an organisation's as it allows (ADR 0161). */
  downloadable: boolean;
}

/** What a person's course can be downloaded as (ADR 0159). */
export const ownedCourseExports = [
  "script.pdf",
  "slides.pdf",
  "quizzes.pdf",
  "solutions.pdf",
  "cards.tsv",
  "archive.zip",
  "cmi5.zip",
] as const;
export type OwnedCourseExport = (typeof ownedCourseExports)[number];

// ── The list of trusted sites (ADR 0125) ──

// ── Course runs (ADR 0127) ──

export const courseLevels = ["beginner", "intermediate", "advanced"] as const;
export const courseSizes = ["short", "medium", "long"] as const;

/** The limits of a course run besides those of prefilling. */
export const CourseConfig = PrefillConfig.extend({
  /** Claims the plan chooses from at most. */
  planClaims: z.number().int().min(20).max(400).default(200),
  questionsPerLesson: z.number().int().min(0).max(6).default(2),
  examQuestions: z.number().int().min(0).max(50).default(12),
  passThreshold: z.number().min(0.3).max(1).default(0.7),
  /** Building blocks per lesson (ADR 0131): slides, a diagram where it helps, flashcards. */
  slides: z.boolean().default(true),
  diagrams: z.boolean().default(true),
  cardsPerLesson: z.number().int().min(0).max(12).default(5),
  /** Pages the targeted search reads for one open question at most, until one answers it (ADR 0150). */
  pagesPerQuestion: z.number().int().min(1).max(10).default(3),
  /** Case tasks with a model solution per lesson (ADR 0165); 0: none. */
  exercisesPerLesson: z.number().int().min(0).max(3).default(1),
  /** For technology topics, a Python exercise per module, checked in the sandbox (ADR 0165). */
  codeTasks: z.boolean().default(true),
  /** The platform team's course run waits for its yellow sources to be approved (ADR 0162); off: it reads them. */
  approveSources: z.boolean().default(true),
  /** The acceptance review of the whole course before it is written (ADR 0176), by a model of another provider. */
  acceptance: z.boolean().default(true),
  /** The score (0–100) a course needs; below it, a platform run waits for a person. */
  acceptanceMin: z.number().int().min(0).max(100).default(60),
});
export type CourseConfig = z.infer<typeof CourseConfig>;

/** A course from the knowledge base: the brief, the knowledge (prefilled as needed), the plan, the lessons from confirmed claims only, quizzes and an exam with a solution check. */
export const StartCourseRequest = z.object({
  title: z.string().trim().min(3).max(200),
  language: Locale.default("de"),
  domain: TopicDomain.default("general"),
  audience: z.string().trim().min(2).max(300).default("all staff"),
  level: z.enum(courseLevels).default("beginner"),
  size: z.enum(courseSizes).default("medium"),
  notes: z.string().trim().max(2000).optional(),
  /** The learner's need (ADR 0133): what for, what they know already, where they work. No names. */
  goal: z.string().trim().max(1000).optional(),
  prior: z.string().trim().max(1000).optional(),
  context: z.string().trim().max(1000).optional(),
  /** The run waits after writing the learning objectives until they are approved. */
  approveObjectives: z.boolean().default(true),
  seeds: z.array(z.url().max(2000)).max(30).default([]),
  costCap: z.number().min(0).max(100).default(0),
  /** Above `costCap` the run goes on by itself up to this (marked); without it, it waits at `costCap` (ADR 0141). */
  hardCap: z.number().min(0.05).max(100).optional(),
  config: CourseConfig.partial().optional(),
});
export type StartCourseRequest = z.infer<typeof StartCourseRequest>;

// ── Courses on request in an organisation (ADR 0160, 0161) ──

/** Whether the organisation's staff may order courses, one course's budget, and downloads. */
export const OrgCourseSettings = z.object({
  requests: z.boolean(),
  costCap: z.number().min(0.05).max(100),
  hardCap: z.number().min(0.05).max(100),
  downloads: z.boolean(),
  /** Courses one person may order a month; null: no limit (ADR 0166). */
  perPersonMonth: z.number().int().min(1).max(100).nullable().default(null),
});
export type OrgCourseSettings = z.infer<typeof OrgCourseSettings>;

/** A course a person of an organisation orders for themselves; its budget is the organisation's setting. */
export const MemberCourseRequest = z.object({
  title: z.string().trim().min(3).max(200),
  language: Locale.default("de"),
  domain: TopicDomain.default("general"),
  level: z.enum(courseLevels).default("beginner"),
  size: z.enum(courseSizes).default("medium"),
  notes: z.string().trim().max(2000).optional(),
  goal: z.string().trim().max(1000).optional(),
  prior: z.string().trim().max(1000).optional(),
  context: z.string().trim().max(1000).optional(),
  seeds: z.array(z.url().max(2000)).max(30).default([]),
});
export type MemberCourseRequest = z.infer<typeof MemberCourseRequest>;

/** A trainer's order for teams (ADR 0252): the course factory makes a draft of the catalogue, within the organisation's caps per course. */
export const TeamCourseRequest = z.object({
  title: z.string().trim().min(3).max(200),
  language: Locale.default("de"),
  level: z.enum(courseLevels).default("beginner"),
  size: z.enum(courseSizes).default("medium"),
  costCap: z.number().min(0.05).max(500).optional(),
  hardCap: z.number().min(0.05).max(1000).optional(),
});
export type TeamCourseRequest = z.infer<typeof TeamCourseRequest>;

/** A course a person had made for them by the course factory (ADR 0251): where it stands, and the course once made. */
export interface MyKitOrderView {
  id: string;
  title: string;
  status: "queued" | "running" | "waiting" | "done" | "failed" | "cancelled";
  /** Designing the topic, writing its blocks, making the course. */
  step: "design" | "blocks" | "compose" | null;
  courseId: string | null;
  error: string | null;
  createdAt: string;
}

/** Whether a course may be downloaded; null: as the organisation's setting says. */
export const CourseDownloadsRequest = z.object({ downloads: z.boolean().nullable() });

// ── The source plan and freshness per source (ADR 0162) ──

/** What kind of source a page is; it sets how often the page is checked again. */
export const sourceKinds = [
  "law",
  "standard",
  "authority",
  "vendor",
  "textbook",
  "reference",
  "article",
  "blog",
] as const;
export type SourceKind = (typeof sourceKinds)[number];

/** Days between checks of a source, by its kind (changeable per trusted site). */
export const REFRESH_DAYS: Record<SourceKind, number> = {
  law: 1,
  authority: 7,
  vendor: 7,
  standard: 30,
  reference: 30,
  article: 30,
  blog: 30,
  textbook: 90,
};

/** green: trusted for the field, read without asking; yellow: new or general, read once approved; red: never read. */
export type SourceLight = "green" | "yellow" | "red";

// ── Languages (ADR 0163) ──

// ── Media for a course (ADR 0164) ──

/** What a call of narration or pictures did, and how many slides are left for the next call. */
export interface CourseMediaResult {
  done: number;
  remaining: number;
}

/** Avatar videos per lesson, for organisations with HeyGen or Synthesia. */
export const CourseVideosRequest = z.object({
  provider: z.enum(["heygen", "synthesia"]),
  avatarId: z.string().trim().min(1).max(200),
  voiceId: z.string().trim().min(1).max(200).optional(),
  test: z.boolean().default(false),
});
export type CourseVideosRequest = z.input<typeof CourseVideosRequest>;

// ── Knowledge sources by API (ADR 0168) ──

export const knowledgeApiKinds = [
  "wikipedia",
  "eurlex",
  "gesetze",
  "openalex",
  "cisa_kev",
  "europepmc",
  "google_devknowledge",
  "microsoft_learn",
  "wikidata",
  "crossref",
  "ris_at",
  "legifrance",
  "riigi_teataja",
  "neuris",
  "nvd",
  "cve",
  "mitre_attack",
  "bsi_grundschutz",
  "arxiv",
  "pubmed",
  "zenodo",
  "openaire",
  "doaj",
  "europeana",
  "openverse",
  "eurostat",
  "gleif",
  "stackexchange",
  "core",
  "semantic_scholar",
  "who_gho",
  "enisa_euvd",
  "context7",
  "deepwiki",
] as const;
export const KnowledgeApiKind = z.enum(knowledgeApiKinds);
export type KnowledgeApiKind = z.infer<typeof KnowledgeApiKind>;

/**
 * What a source asks of us: name it, share alike, mark changes, say a text isn't binding, check each
 * item's licence, take summaries only, register a key, keep to a night window, announce our use,
 * written permission, a commercial licence, non-commercial use only, no endorsement implied; a
 * preview that may change (ADR 0172), text written by an AI (not a source to cite).
 */
export const knowledgeApiConditions = [
  "attribution",
  "share_alike",
  "mark_changes",
  "not_binding",
  "license_per_item",
  "summaries_only",
  "key",
  "night_window",
  "announce",
  "written_permission",
  "commercial_licence",
  "non_commercial",
  "no_endorsement",
  "preview",
  "ai_generated",
] as const;
export type KnowledgeApiCondition = (typeof knowledgeApiConditions)[number];

/** A source in the catalogue: available (connected), planned (next), blocked (not without what its conditions say). */
export interface KnowledgeApiView {
  kind: KnowledgeApiKind;
  name: string;
  status: "available" | "planned" | "blocked";
  /** Its terms or documentation. */
  url: string;
  needsKey: "no" | "optional" | "required";
  needsContact: boolean;
  conditions: KnowledgeApiCondition[];
  enabled: boolean;
  hasKey: boolean;
  contact: string | null;
  languages: string[];
  /** Null: every field. */
  fields: TopicDomain[] | null;
  trust: SourceTrust;
  perMinute: number;
}

// ── Knowledge providers by API (ADR 0232) ──
// Sources the platform or an organisation buys or subscribes to, asked through their own interface.
// Their content is read for the work at hand and never kept; the contract's rights and duties are.

export const knowledgeProviderProtocols = ["rest", "mcp"] as const;
export type KnowledgeProviderProtocol = (typeof knowledgeProviderProtocols)[number];

const fieldPath = z
  .string()
  .trim()
  .max(200)
  .regex(/^[\w.-]*$/, "a dot path like data.items or 0.title");

/** Where a provider's answer keeps its results and their fields (dot paths); empty results path: the answer is the list. */
export const KnowledgeProviderMapping = z.object({
  resultsPath: fieldPath.default(""),
  titlePath: fieldPath.min(1).default("title"),
  urlPath: fieldPath.min(1).default("url"),
  textPath: fieldPath.min(1).default("text"),
});

/** A REST search: GET with the query as a parameter, or POST with it in a JSON body, and fixed parameters. */
export const KnowledgeProviderRest = KnowledgeProviderMapping.extend({
  method: z.enum(["GET", "POST"]).default("GET"),
  queryParam: z.string().trim().min(1).max(60).default("q"),
  params: z.record(z.string().max(60), z.string().max(500)).default({}),
});

/** An MCP server: the search tool and its query argument; optionally a tool that fetches a result's full text. */
export const KnowledgeProviderMcp = KnowledgeProviderMapping.extend({
  searchTool: z.string().trim().min(1).max(100),
  queryArg: z.string().trim().min(1).max(60).default("query"),
  fetchTool: z.string().trim().max(100).optional(),
  urlArg: z.string().trim().min(1).max(60).default("url"),
});

export const SaveKnowledgeProviderRequest = z
  .object({
    name: z.string().trim().min(2).max(120),
    protocol: z.enum(knowledgeProviderProtocols),
    endpoint: z
      .url()
      .max(2000)
      .regex(/^https:\/\//, "https only"),
    /** The header the key goes in, e.g. Authorization or X-API-Key; null: no key. */
    authHeader: z
      .string()
      .trim()
      .max(60)
      .regex(/^[A-Za-z0-9-]+$/)
      .nullable()
      .optional(),
    /** The key (with its prefix, e.g. "Bearer …"); left out: keep it; null or empty: remove it. Never shown again. */
    secret: z.string().max(4000).nullable().optional(),
    rest: KnowledgeProviderRest.optional(),
    mcp: KnowledgeProviderMcp.optional(),
    /** The contract: what may be done with the content, what must be done in return, what to watch. */
    rights: z.string().trim().min(3).max(1000),
    duties: z.array(z.string().trim().min(1).max(500)).max(10).default([]),
    cautions: z.string().trim().max(1000).nullable().optional(),
    termsUrl: z.url().max(2000).nullable().optional(),
    contract: z.string().trim().max(4000).nullable().optional(),
    trust: z.enum(["official", "expert", "general", "low"]).default("expert"),
    languages: z
      .array(z.string().regex(/^[a-z]{2}$/))
      .max(10)
      .default([]),
    enabled: z.boolean().default(false),
    costPerCall: z.number().min(0).max(100).default(0),
    monthlyEur: z.number().min(0).max(100_000).nullable().optional(),
  })
  .refine((b) => (b.protocol === "rest" ? !!b.rest : !!b.mcp), {
    message: "the protocol's settings are missing",
    path: ["protocol"],
  });
export type SaveKnowledgeProviderRequest = z.infer<typeof SaveKnowledgeProviderRequest>;

export interface KnowledgeProviderView {
  id: string;
  name: string;
  protocol: KnowledgeProviderProtocol;
  endpoint: string;
  authHeader: string | null;
  hasSecret: boolean;
  rest: z.infer<typeof KnowledgeProviderRest> | null;
  mcp: z.infer<typeof KnowledgeProviderMcp> | null;
  rights: string;
  duties: string[];
  cautions: string | null;
  termsUrl: string | null;
  contract: string | null;
  trust: string;
  languages: string[];
  enabled: boolean;
  costPerCall: number;
  monthlyEur: number | null;
  /** This calendar month so far. */
  calls: number;
  spentEur: number;
  updatedAt: string;
}

export const TestKnowledgeProviderRequest = z.object({ query: z.string().trim().min(2).max(300) });

/** A test search: what came back, or why nothing did. Nothing of it is kept. */
export interface KnowledgeProviderTest {
  ok: boolean;
  error: string | null;
  hits: { title: string; url: string; chars: number }[];
}
