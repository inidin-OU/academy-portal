import { z } from "zod";

/**
 * Which versions of the contract texts applied when a person bought (ADR 0286): recorded at the
 * moment of buying, per purchase and per document, and shown to the person under My account →
 * Contracts. A Termly text is the stored row it was (its id and content hash), an operator's own
 * text a snapshot of the HTML as shown, an organisation's text its link or Termly policy as it was.
 */
export const contractAcceptanceKinds = [
  "premium",
  "course_order",
  "order",
  "course_offer_purchase",
  "course_feature_order",
] as const;
export type ContractAcceptanceKind = (typeof contractAcceptanceKinds)[number];

/** The documents recorded: the platform's terms always, the seller's terms of sale and withdrawal information. */
export const contractDocumentKeys = ["terms", "sales", "withdrawal"] as const;
export type ContractDocumentKey = (typeof contractDocumentKeys)[number];

/**
 * Where a document's text was: a stored Termly text, the operator's own text (snapshot), an
 * organisation's own address, or a Termly policy whose text the Academy doesn't keep.
 */
export type ContractDocumentSource = "termly_text" | "own_text" | "link" | "termly_policy";

export interface ContractAcceptanceDocumentView {
  doc: ContractDocumentKey;
  /** Whose text it is: the platform's, or the organisation that sold. */
  party: "platform" | "organisation";
  source: ContractDocumentSource;
  /** The version's date: Termly's release (else when it was fetched), or when the own text was last changed. Null when unknown. */
  versionAt: string | null;
  /** The address of a link or Termly policy; null for a text the Academy keeps (open it with the document route). */
  url: string | null;
  /** The SHA-256 of the text as kept (a Termly text's content hash, an own text's snapshot). */
  contentHash: string | null;
}

export interface ContractAcceptanceView {
  id: string;
  kind: ContractAcceptanceKind;
  /** What was bought, as named at the time. */
  title: string;
  /** The organisation that sold; null when the platform did. */
  seller: string | null;
  acceptedAt: string;
  documents: ContractAcceptanceDocumentView[];
}

export interface ContractAcceptancesView {
  acceptances: ContractAcceptanceView[];
}

/** One recorded document's text exactly as it applied: the stored Termly text or the snapshot. */
export interface ContractDocumentTextView extends ContractAcceptanceDocumentView {
  acceptedAt: string;
  title: string;
  /** The text's language, where known. */
  language: string | null;
  /** The HTML as kept; null for a link or Termly policy (then `url`). */
  html: string | null;
}

// ── Voucher preview (ADR 0286) ─────────────────────────────────────────────

/** What a voucher is checked against before buying: an organisation's offer or the platform's. */
export const VoucherPreviewItem = z.discriminatedUnion("kind", [
  z.object({ kind: z.enum(["course", "live", "mentoring", "offer"]), id: z.uuid() }),
  z.object({ kind: z.literal("premium"), interval: z.enum(["month", "year"]) }),
  z.object({ kind: z.literal("course_request"), size: z.enum(["short", "medium", "long"]) }),
]);
export type VoucherPreviewItem = z.infer<typeof VoucherPreviewItem>;

export const VoucherPreviewRequest = z.object({
  code: z.string().trim().min(1).max(64),
  item: VoucherPreviewItem,
});
export type VoucherPreviewRequest = z.infer<typeof VoucherPreviewRequest>;

/** What the voucher takes off and what is left to pay (for a subscription: its first payment). */
export interface VoucherPreview {
  priceCents: number;
  discountCents: number;
  totalCents: number;
  currency: string;
}
