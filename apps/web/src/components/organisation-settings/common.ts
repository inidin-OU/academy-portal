/** The organisation profile form's draft and the pure helpers that turn a profile into it and back. */
import {
  ORGANISATION_LEGAL_DOCUMENTS,
  withdrawalConfirmationsRequired,
  type OrganisationLegalDocument,
  type OrganisationLegalSource,
  type OrganisationLink,
  type OrganisationProfile,
} from "@academy/contracts";

/** "example.com" → "https://example.com"; empty stays empty. */
const withScheme = (v: string) => {
  const s = v.trim();
  return !s || /^https?:\/\//i.test(s) ? s : `https://${s}`;
};

/** The form's working copy of the profile: the public page and the legal texts share it. */
export interface Draft {
  name: string;
  tagline: string;
  about: string;
  website: string;
  email: string;
  phone: string;
  links: OrganisationLink[];
  legal: Record<OrganisationLegalDocument, LegalDraft>;
  /** Where the organisation has its seat, and the two withdrawal confirmations (ADR 0285). */
  seatCountry: string;
  withdrawalConfirmations: boolean;
  /** Not edited here: the marketplace seller's country, which counts while no seat is given. */
  sellerCountry: string | null;
  trainerIds: string[];
}

/** Changes some fields of the draft; the parts get it to edit what they show. */
export type SetDraft = (patch: Partial<Draft>) => void;

/** One document in the form (ADR 0350): a link, a Termly policy, or an own text in Markdown. */
export type LegalKind = "link" | "termly" | "text";

/** One legal document as the form holds it, whichever kind is chosen. */
export interface LegalDraft {
  kind: LegalKind;
  /** The address or the Termly policy as typed. */
  value: string;
  markdown: string;
}

const legalDraftOf = (v: OrganisationLegalSource | undefined): LegalDraft =>
  !v
    ? { kind: "link", value: "", markdown: "" }
    : "url" in v
      ? { kind: "link", value: v.url, markdown: "" }
      : "termlyId" in v
        ? { kind: "termly", value: v.termlyId, markdown: "" }
        : { kind: "text", value: "", markdown: v.text.markdown };

/** What is sent for a document: the address or policy, `{ text }`, or null to remove it. */
const legalBodyOf = (d: LegalDraft) =>
  d.kind === "text" ? (d.markdown.trim() ? { text: d.markdown } : null) : d.value.trim() || null;

/** The seat that counts for the draft: the one typed, else the marketplace seller's country. */
export const seatOf = (d: Pick<Draft, "seatCountry" | "sellerCountry">) =>
  d.seatCountry.trim().toUpperCase() || d.sellerCountry;

/** Keep a draft's trainer order when a refresh changes who can be featured. */
export function eligibleTrainerIds(ids: string[], options: { id: string }[]): string[] {
  const eligible = new Set(options.map((option) => option.id));
  return ids.filter((id) => eligible.has(id));
}

/** The draft of a stored profile: what the form starts from and returns to on discard. */
export const draftOf = (o: OrganisationProfile): Draft => ({
  name: o.name,
  tagline: o.tagline,
  about: o.about,
  website: o.website ?? "",
  email: o.email ?? "",
  phone: o.phone ?? "",
  links: o.links,
  legal: Object.fromEntries(ORGANISATION_LEGAL_DOCUMENTS.map((d) => [d, legalDraftOf(o.legal[d])])) as Record<
    OrganisationLegalDocument,
    LegalDraft
  >,
  seatCountry: o.seatCountry ?? "",
  withdrawalConfirmations: o.withdrawalConfirmations,
  sellerCountry: o.sellerCountry,
  trainerIds: o.trainerIds,
});

/** What the form sends: trimmed, with web addresses completed. */
export const bodyOf = (d: Draft) => ({
  name: d.name.trim(),
  tagline: d.tagline.trim(),
  about: d.about.trim(),
  website: withScheme(d.website) || null,
  email: d.email.trim() || null,
  phone: d.phone.trim() || null,
  links: d.links
    .filter((l) => l.label.trim() || l.url.trim())
    .map((l) => ({ label: l.label.trim(), url: withScheme(l.url) })),
  legal: Object.fromEntries(ORGANISATION_LEGAL_DOCUMENTS.map((k) => [k, legalBodyOf(d.legal[k])])),
  seatCountry: d.seatCountry.trim().toUpperCase() || null,
  // Always on with a seat in the EU/EEA or none known (ADR 0285).
  withdrawalConfirmations: withdrawalConfirmationsRequired(seatOf(d)) || d.withdrawalConfirmations,
  trainerIds: d.trainerIds,
});
