import { z } from "zod";
import { knowledgeDocumentStatuses, type KnowledgeDocumentAccess, type KnowledgeDocumentStatus } from "./knowledge";

// ── Documents: what the analysis found, and the review list ───────────────

export const knowledgeDocTypes = [
  "policy",
  "process",
  "guide",
  "product",
  "faq",
  "onboarding",
  "training",
  "minutes",
  "template",
  "other",
] as const;
export const KnowledgeDocType = z.enum(knowledgeDocTypes);
export type KnowledgeDocType = z.infer<typeof KnowledgeDocType>;

export const trainingValues = ["high", "medium", "low", "none"] as const;
export type TrainingValue = (typeof trainingValues)[number];
export const sensitivities = ["internal", "confidential", "personal"] as const;
export type Sensitivity = (typeof sensitivities)[number];

export interface KnowledgeDocumentView {
  id: string;
  sourceId: string;
  sourceName: string;
  title: string;
  path: string;
  /** Where people open the original (a web URL or a UNC path). */
  link: string | null;
  mime: string | null;
  size: number | null;
  modifiedAt: string | null;
  status: KnowledgeDocumentStatus;
  /** Why it is skipped, failed or excluded (a code). */
  statusReason: string | null;
  restricted: boolean | null;
  summary: string | null;
  docType: KnowledgeDocType | null;
  trainingValue: TrainingValue | null;
  sensitivity: Sensitivity | null;
  /** Left out for personal data: the document is about people (ADR 0466). */
  personalData: boolean | null;
  /** Whom the analysis found it is about (ADR 0466). */
  people: KnowledgePeople | null;
  /** A document about people: only its structure was kept, or it was left out (ADR 0479). */
  peopleUse: "structure" | "drop" | null;
  /** It touched health, beliefs, union membership and the like (GDPR Art. 9): those passages were removed. */
  specialCategories: boolean | null;
  /** How many places were replaced because of people, by kind; `partial`: not all of it was searched. */
  redactions: KnowledgeRedactions | null;
  /** Passages that weren't kept, and why (ADR 0472): null for the old per-document limit. */
  cutPassages: number;
  cutReason: KnowledgeCutReason | null;
  /**
   * What the reader couldn't read (ADR 0511): pages without text, pictures not read, Docling's partial
   * result, OCR errors, speaker notes. Null: read before the platform kept this.
   */
  readGaps: KnowledgeReadGap[] | null;
  /** Read in part: passages not kept or gaps in the reading (ADR 0511). An answer must not take it as complete. */
  partial: boolean;
  /** A PDF that restricts copying, read after the organisation confirmed its rights (ADR 0534). */
  copyProtected: boolean;
  /** Its rights to a copy-protected PDF are confirmed (by the uploader or an administrator). */
  copyProtectedConfirmed: boolean;
  /** A person's upload, not a connector's document: it is read again only by uploading it again. */
  uploaded: boolean;
  /** How far reading is while the document is processing ("340 MB of 1.2 GB"), else null. */
  progress: KnowledgeProgress | null;
  /** How an administrator wants it handled (ADR 0494); skip is also set by itself when the rules leave it out. */
  handling: KnowledgeHandling;
  /** The rules set the handling (skip after leaving it out), no administrator. */
  handlingByRules: boolean;
  /** What the analysis is doing with it right now, else null. */
  stage: KnowledgeStage | null;
  department: string | null;
  validFrom: string | null;
  validUntil: string | null;
  version: string | null;
  /**
   * A person confirmed version and validity for the current content (ADR 0512); false: they are the
   * analysis' proposal and decide nothing yet.
   */
  validityConfirmed: boolean;
  language: string | null;
  topics: { id: string; name: string }[];
  duplicateOf: string | null;
  /** Almost the same text as this document (by meaning). */
  nearDuplicateOf: { id: string; title: string } | null;
  decision: "release" | "exclude" | null;
  analysedAt: string | null;
  updatedAt: string;
}

export interface KnowledgeDocumentDetail extends KnowledgeDocumentView {
  /** The analysis' reasons for the training value and the sensitivity. */
  reasons: { training: string; sensitivity: string } | null;
  passages: number;
  /** The connector can fetch the original live. */
  canFetch: boolean;
  /** Who may read it, as its source says (ADR 0020). */
  access: KnowledgeDocumentAccess;
}

export const KnowledgeDocumentQuery = z.object({
  source: z.uuid().optional(),
  status: z.enum(knowledgeDocumentStatuses).optional(),
  topic: z.uuid().optional(),
  type: KnowledgeDocType.optional(),
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
export type KnowledgeDocumentQuery = z.input<typeof KnowledgeDocumentQuery>;

/** A page of a document's passages, for administrators who check what the portal keeps of it. */
export const KnowledgePassagesQuery = z.object({ page: z.coerce.number().int().min(1).default(1) });
export type KnowledgePassagesQuery = z.input<typeof KnowledgePassagesQuery>;

export interface KnowledgePassageView {
  /** Its place in the document: passages come in this order. */
  seq: number;
  /** The headings above it. */
  heading: string;
  text: string;
}

export interface KnowledgePassagePage {
  passages: KnowledgePassageView[];
  total: number;
  page: number;
  pageSize: number;
}

export interface KnowledgeDocumentPage {
  documents: KnowledgeDocumentView[];
  total: number;
  page: number;
  pageSize: number;
}

export const KnowledgeDecisionRequest = z.object({ decision: z.enum(["release", "exclude", "reanalyse"]) });
export type KnowledgeDecisionRequest = z.infer<typeof KnowledgeDecisionRequest>;

/** A person confirms or corrects a document's version and validity (ADR 0512); null: the document gives none. */
export const KnowledgeValidityFields = z.object({
  validFrom: z.iso.date().nullable(),
  validUntil: z.iso.date().nullable(),
  version: z.string().trim().max(80).nullable(),
});
export const KnowledgeValidityRequest = KnowledgeValidityFields.refine(
  (v) => !v.validFrom || !v.validUntil || v.validFrom <= v.validUntil,
  {
    message: "validUntil can't be before validFrom",
    path: ["validUntil"],
  },
);
export type KnowledgeValidityRequest = z.infer<typeof KnowledgeValidityRequest>;

/**
 * How a document is handled (ADR 0494): auto (the rules decide), skip (left out, not analysed again),
 * force (never left out for its people, who are removed), search_only (like force, and a search hit
 * shows its names, read live from the source, to those who may read the original there).
 */
export const knowledgeHandlings = ["auto", "skip", "force", "search_only"] as const;
export const KnowledgeHandling = z.enum(knowledgeHandlings);
export type KnowledgeHandling = z.infer<typeof KnowledgeHandling>;
export const KnowledgeHandlingRequest = z.object({ handling: KnowledgeHandling });
export type KnowledgeHandlingRequest = z.infer<typeof KnowledgeHandlingRequest>;

/** What the analysis is doing with a document: reading its start, removing its people, describing its layout. */
export type KnowledgeStage = "analysing" | "people" | "structure";

/** Whom a document is about (ADR 0466, 0491): about_people is left out, the people of mentions are removed. */
export const knowledgePeople = ["none", "mentions", "about_people"] as const;
export type KnowledgePeople = (typeof knowledgePeople)[number];

/** What was replaced in a document because of people (ADR 0466): counts only, never the values. */
/** Why passages weren't kept: past the organisation's storage, the rows of a sheet or the pages of a file the platform reads. */
export type KnowledgeCutReason = "limit_storage" | "limit_rows" | "limit_pages";

/**
 * Why a document was read only in part (ADR 0511, 0529): Docling's result was partial, its OCR failed
 * on some of it, pictures weren't read, pages gave no text, its pages couldn't be counted, the speaker
 * notes of a presentation couldn't be read, or cells of a sheet hold a formula without a stored value.
 */
export const knowledgeReadGapReasons = [
  "reader_partial",
  "ocr_failed",
  "pictures_unread",
  "pages_without_text",
  "pages_unknown",
  "notes_unread",
  "formulas_without_value",
] as const;
export type KnowledgeReadGapReason = (typeof knowledgeReadGapReasons)[number];
export interface KnowledgeReadGap {
  reason: KnowledgeReadGapReason;
  /** How many: errors, pictures, pages, slides with notes, cells (pages_unknown: 0). */
  count: number;
  /** The pages the gap is on, where the reader named them (Docling's page of an error, ADR 0529); at most 100. */
  pages?: number[];
}

/**
 * Where a passage stands in its original (ADR 0511), as far as the format says: the page or pages of
 * a PDF, the slide of a presentation, the sheet and the rows (as numbered in the sheet) of a table.
 */
export interface KnowledgeLocation {
  pages?: [number, number];
  slide?: number;
  sheet?: string;
  rows?: [number, number];
}

/** How far a document's reading is. */
export interface KnowledgeProgress {
  unit: "bytes" | "rows" | "pages";
  done: number;
  total: number | null;
}

export interface KnowledgeRedactions {
  names: number;
  emails: number;
  phones: number;
  ibans: number;
  logins: number;
  cells: number;
  special: number;
  partial: boolean;
}
