/**
 * The portal's legal documents (ADR 0094). Their texts come from Termly; the operator
 * enters each document's Termly policy id in the admin console. Imprint, privacy, withdrawal and cookies fall
 * back to the portal's own texts while no Termly policy is set (ADR 0229, ADR 0243).
 */
export const LEGAL_DOCUMENTS = [
  "imprint",
  "terms",
  "sales",
  "privacy",
  "withdrawal",
  "cookies",
  "acceptableUse",
  "disclaimer",
] as const;
export type LegalDocument = (typeof LEGAL_DOCUMENTS)[number];

/**
 * Which documents are published: a Termly document by its policy id, the operator's own text as
 * "own" (ADR 0280). A document set to its own text counts once a text is written.
 */
export interface LegalDocumentsView {
  documents: Partial<Record<LegalDocument, string>>;
}

/**
 * A legal document's text, from where the platform's settings say (ADR 0275, ADR 0280): Termly's
 * policy as the admin console last fetched it, or the operator's own text per language. Both are
 * plain HTML (headings, paragraphs, lists, tables, links), shown in the portal's own styles.
 */
export type LegalTextView = TermlyLegalTextView | OwnLegalTextView;

export interface TermlyLegalTextView {
  doc: LegalDocument;
  source: "termly";
  termlyId: string;
  /** Termly's own page of the policy, which anyone can open to check the text (and read it in their language). */
  sourceUrl: string;
  /** Whether the console fetches the policy once a day; off keeps the last fetched text. */
  sync: boolean;
  /** null until the console fetched the policy once: the site then shows its own short replacement text, never a frame (ADR 0314). */
  text: {
    name: string;
    /** The language of the text, and the languages Termly's viewer offers it in. */
    locale: string;
    locales: string[];
    version: number | null;
    releasedAt: string | null;
    /** When this text was first fetched, and last found unchanged at Termly. */
    fetchedAt: string;
    checkedAt: string;
    html: string;
  } | null;
}

export interface OwnLegalTextView {
  doc: LegalDocument;
  source: "own";
  /** The language shown to readers whose own has no text. */
  defaultLanguage: string;
  /** One text per language, with the operator's details filled in. */
  texts: OwnLegalText[];
  /**
   * True for the withdrawal information while the operator set nothing: the portal's template in
   * German, English and Estonian (ADR 0563).
   */
  template: boolean;
}

export interface OwnLegalText {
  language: string;
  /** The page's heading in this language; null: the document's usual name. */
  title: string | null;
  html: string;
  /** Set when DeepL translated this text from that language. */
  translatedFrom: string | null;
  updatedAt: string;
}

/** Termly's public page of a policy. */
export const termlyPolicyUrl = (id: string) =>
  `https://app.termly.io/policy-viewer/policy.html?policyUUID=${encodeURIComponent(id)}`;

/** The platform's licence and where the source of the running version is (AGPLv3 section 13, ADR 0178). */
export interface SourceCodeView {
  licence: "AGPL-3.0-only";
  /** The repository, or the running commit in it when the address names "{commit}"; null until the operator names it. */
  url: string | null;
  /** The running commit, when the server knows it. */
  commit: string | null;
}
