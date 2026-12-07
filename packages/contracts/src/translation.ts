import { z } from "zod";

/**
 * Translation with DeepL (the organisation's own key, Admin → Integrations). Language codes are
 * DeepL's: source "DE", "EN", …; target "DE", "EN-GB", "EN-US", "PT-BR", ….
 */
export const Formality = z.enum(["default", "more", "less", "prefer_more", "prefer_less"]);
export type Formality = z.infer<typeof Formality>;

const lang = z.string().trim().min(2).max(10);

export const TranslateTextRequest = z.object({
  text: z.string().min(1).max(50_000),
  target: lang,
  source: lang.nullable().default(null),
  formality: Formality.default("default"),
  /** Keep Markdown structure (code, links) intact. */
  markdown: z.boolean().default(false),
  /** Words around the text that help with ambiguous terms. */
  context: z.string().max(2000).default(""),
});
export type TranslateTextRequest = z.input<typeof TranslateTextRequest>;

export interface TranslateTextResult {
  text: string;
  /** DeepL's guess when no source language was given. */
  detectedSource: string | null;
}

export interface TranslationLanguage {
  code: string;
  name: string;
  formality: boolean;
}

export interface TranslationLanguages {
  source: TranslationLanguage[];
  target: TranslationLanguage[];
}

export interface TranslationUsage {
  characters: number | null;
  limit: number | null;
}

/** Translates a lesson's text: replaces it, or adds the translation as a new lesson after it. */
export const TranslateLessonRequest = z.object({
  target: lang,
  source: lang.nullable().default(null),
  formality: Formality.default("default"),
  mode: z.enum(["replace", "copy"]).default("copy"),
});
export type TranslateLessonRequest = z.input<typeof TranslateLessonRequest>;

/** Subtitles of a video (from its transcript) in another language. */
export const TranslateCaptionsRequest = z.object({
  target: lang,
  source: lang.nullable().default(null),
  formality: Formality.default("default"),
});
export type TranslateCaptionsRequest = z.input<typeof TranslateCaptionsRequest>;

/** A whole course copied as a new draft in another language. */
export const TranslateCourseRequest = z.object({
  target: lang,
  source: lang.nullable().default(null),
  formality: Formality.default("default"),
});
export type TranslateCourseRequest = z.input<typeof TranslateCourseRequest>;

export interface CourseTranslationView {
  id: string;
  sourceCourseId: string;
  /** The new draft course, once made. */
  targetCourseId: string | null;
  targetTitle: string | null;
  target: string;
  status: "queued" | "running" | "done" | "failed";
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

/** File types DeepL translates with their layout, by extension. */
export const translatableDocuments: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  txt: "text/plain",
  html: "text/html",
  htm: "text/html",
};
export const MAX_TRANSLATION_DOCUMENT_BYTES = 30 * 1024 * 1024;

export const TranslateDocumentQuery = z.object({
  filename: z.string().trim().min(1).max(255),
  target: lang,
  source: lang.optional(),
  formality: Formality.default("default"),
});
export type TranslateDocumentQuery = z.input<typeof TranslateDocumentQuery>;

export interface TranslationDocumentView {
  id: string;
  /** The translated file's name. */
  filename: string;
  contentType: string;
  sizeBytes: number;
  target: string;
  status: "translating" | "done" | "failed";
  secondsRemaining: number | null;
  billedCharacters: number | null;
  error: string | null;
  createdBy: string | null;
  createdAt: string;
}
