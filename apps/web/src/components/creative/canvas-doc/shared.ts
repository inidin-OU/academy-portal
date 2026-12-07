/** The kinds of work a canvas document embeds, known to the document and to its toolbar alike. */

/** The kind of a piece of work embedded in the text. */
export type EmbedKind = "whiteboard" | "mermaid" | "file" | "document";

/** Every kind of work the toolbar offers to embed. */
export const EMBEDDABLE: EmbedKind[] = ["whiteboard", "mermaid", "file", "document"];
