/** The research agent, the source register and the module catalogue (ADR 0228), a topic in other languages (ADR 0241). */
import { z } from "zod";
import { text } from "./common";
import { KitLanguage, kitLanguages } from "./base";

// ── The research agent (ADR 0185) ──

/** A source the research agent read, with what it says on the question. */
export interface KitResearchSource {
  url: string;
  title: string | null;
  /** From the site's licence and the platform's trust list (ADR 0123). */
  trust: string;
  quote: string;
  /** Its place in the source register now (ADR 0228); null: not in it, so not used any more. Views only. */
  register?: KitSourceStatus | null;
}

export interface KitResearchView {
  id: string;
  /** The step that asked: a plan step, or a block's writing or claims check. */
  stage: string;
  question: string;
  why: string;
  /** Null when nothing usable was found. */
  answer: string | null;
  sources: KitResearchSource[];
  /** Every block of the topic is approved: the answer and the quotes are deleted, the question and the addresses stay (ADR 0228). */
  pruned: boolean;
  createdAt: string;
}

// ── The source register and the module catalogue (ADR 0228) ──
// No knowledge is kept: no page text, quotes or statements from pages. Only where it comes from and what it was used for.

export const kitSourceUses = ["facts", "free", "attribution", "share_alike"] as const;
export type KitSourceUse = (typeof kitSourceUses)[number];
export const kitSourceStatuses = ["pending", "ok", "changed", "withdrawn", "gone"] as const;
export type KitSourceStatus = (typeof kitSourceStatuses)[number];

export interface KitSourceView {
  id: string;
  url: string;
  host: string;
  title: string | null;
  /** What it offers, in the platform's own words (ADR 0244); null until a job read it. */
  summary: string | null;
  trust: string;
  license: string;
  /** What the licence allows a course to take: facts only, text and code freely, with attribution, or only under the same licence. */
  use: KitSourceUse;
  /** pending: not checked yet, not used; withdrawn: its use is no longer clearly allowed, not used. */
  status: KitSourceStatus;
  /** Who let it in: the check, by its licence, or a person who confirmed the rights and answers for it. */
  approval: "check" | "person" | "contract" | "internal" | null;
  approvedBy: string | null;
  approvedAt: string | null;
  /** Why it may be used: the licence the check found, its site's terms, or the person's words. */
  basis: string | null;
  /** What the platform may do with it, what it must do in return, what to watch, and where the rules are written. */
  rights: string | null;
  duties: string[];
  cautions: string | null;
  termsUrl: string | null;
  note: string | null;
  checkedAt: string | null;
  changedAt: string | null;
  nextCheckAt: string;
  /** Questions of this topic it answered. */
  questions: string[];
  /** Statements of the topic's approved blocks that rest on it. */
  statements: number;
}

export interface KitCatalogBasisView {
  claimKey: string;
  claimKind: string;
  /** The statement as the block says it (the block's own words). */
  sentence: string | null;
  basis: "source" | "model";
  url: string | null;
  status: "ok" | "review";
  note: string | null;
  checkedAt: string | null;
  nextCheckAt: string | null;
}

export interface KitCatalogEntryView {
  id: string;
  blockKey: string | null;
  versionId: string | null;
  topicKey: string;
  topicTitle: string;
  moduleTitle: string | null;
  title: string;
  teaches: string;
  language: string;
  /** Sources the block takes text or code from, with what it took and what their licence allows. */
  material: { url: string; use: "text" | "code" | "both" | "understood"; allows: KitSourceUse | null }[];
  basis: KitCatalogBasisView[];
  /** What the block is as a piece of a course, in the platform's own terms (ADR 0247); null for entries not profiled yet. */
  profile: KitModuleProfile | null;
  updatedAt: string;
}

/**
 * A catalogue entry's profile (ADR 0247): what it teaches and proves, what it needs first, how long it
 * takes and how it is practised. The groundwork later courses build on, game mechanics among them.
 */
export interface KitModuleProfile {
  minutes: number;
  competencies: {
    key: string;
    title: string;
    level: string;
    role: "teaches" | "practises" | "proves";
    observable: string;
    evidence: string;
  }[];
  /** Competencies it needs first, from earlier blocks. */
  requires: { key: string; title: string }[];
  practice: {
    examples: number;
    exercises: number;
    choice: number;
    scenario: number;
    flashcards: number;
    runs: boolean;
    labLanguage: string | null;
  };
}

/** A person lets a source in and answers for it (ADR 0228). */
export const ApproveKitSourceRequest = z.object({
  url: z.url().max(2000),
  title: text(300).optional(),
  /** The person's words: why the platform may use it (e.g. "our own help pages"). */
  basis: text(1000),
  /** The person confirms the platform has the rights to use it. */
  confirm: z.literal(true),
});

/** A person has the source agent scout a topic now (ADR 0231). */
export const StartKitScoutRequest = z.object({ costCap: z.number().min(0).max(5).default(0) });

/** A person gives a topic a source to build the course from, and answers for it (ADR 0230). */
export const AddKitGivenSourceRequest = z.object({
  url: z.url().max(2000),
  title: text(300).optional(),
  /** page: this page; section: this page and the pages below it it links to. */
  scope: z.enum(["page", "section"]).default("page"),
  basis: text(1000),
  confirm: z.literal(true),
});

export interface KitGivenSourceView {
  sourceId: string;
  url: string;
  title: string | null;
  scope: "page" | "section";
  status: string;
  addedBy: string | null;
  addedAt: string;
  /** Pages found below a section so far. */
  pages: number;
}

export interface KitTopicSourcesView {
  /** What a person gave the topic to build the course from (ADR 0230), and whether only from it. */
  given: KitGivenSourceView[];
  sourcesOnly: boolean;
  /** When the source agent last scouted the topic (ADR 0231). */
  scoutedAt: string | null;
  sources: KitSourceView[];
  catalog: KitCatalogEntryView[];
}

// ── A topic in other languages (ADR 0241) ──

/** A person has a topic translated into a language with DeepL, up to a cost cap (euro). */
export const StartKitTranslationRequest = z.object({
  language: z.enum(kitLanguages),
  costCap: z.number().min(0).max(50).default(0),
});

/** Where a language of a topic stands, by its blocks and its topic texts. */
export interface KitTranslationLanguageView {
  language: KitLanguage;
  blocks: {
    /** Approved and translated from the newest approved base version. */
    current: number;
    /** A draft that waits for a person (its sense check found something serious). */
    draft: number;
    /** Translated from an older base version. */
    stale: number;
    missing: number;
  };
  /** The topic's own texts: competencies, modules, projects and milestones. */
  texts: { current: number; stale: number; missing: number };
  /** What translating the rest would cost about: DeepL by characters plus the sense check. */
  estimate: { chars: number; eur: number };
  /** A translation job works on it now. */
  running: boolean;
}

export interface KitTranslationsView {
  /** The topic's own language, which the others are translated from. */
  language: KitLanguage;
  /** The platform has a DeepL key (Platform → AI). */
  deepl: boolean;
  /** `deepl` translates; a language course's explanations are written anew by a model (ADR 0256). */
  via: "deepl" | "model";
  /** Blocks with an approved base version: only those can be translated. */
  translatable: number;
  /** Every other language, with what exists of it. */
  languages: KitTranslationLanguageView[];
}
