/**
 * A legal text in blocks: an optional heading, then paragraphs of separate lines. The portal's
 * template of the withdrawal information is written so (ADR 0269); own texts are Markdown since ADR 0280.
 */
export interface LegalBlockView {
  heading?: string;
  /** Paragraphs; each inner array is one paragraph of separate lines. */
  paragraphs: string[][];
}
