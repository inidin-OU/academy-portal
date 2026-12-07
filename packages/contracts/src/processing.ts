import { z } from "zod";

// ── The organisation's contracts with the provider: the Terms for Organisations (ADR 0260) and
// the data processing agreement (Art. 28 GDPR, ADR 0257) ──

/** Which contract: the Terms for Organisations, or the data processing agreement (their Annex B). */
export const CONTRACT_KINDS = ["terms", "dpa"] as const;
export type ContractKind = (typeof CONTRACT_KINDS)[number];

/** One part of the agreement as the page and the PDF show it. */
export type DpaItem =
  { kind: "p"; text: string } | { kind: "list"; items: string[] } | { kind: "table"; head: string[]; rows: string[][] };

export interface DpaSection {
  title: string;
  items: DpaItem[];
}

/** A party as it appears at the top of the agreement. */
export interface DpaParty {
  legalName: string;
  /** Address lines. */
  address: string[];
  registrationNumber: string | null;
  vatNumber: string | null;
  representative: string | null;
  privacyContact: string | null;
  dpo: string | null;
}

/** What the organisation fills in (or the Academy fills from what it already knows). */
export const DataProcessingDetails = z.object({
  legalName: z.string().trim().min(1).max(200),
  /** One line per address line. */
  address: z.string().trim().min(1).max(500),
  registrationNumber: z.string().trim().max(60).default(""),
  vatNumber: z.string().trim().max(40).default(""),
  representativeName: z.string().trim().min(1).max(120),
  representativeRole: z.string().trim().min(1).max(120),
  privacyContactName: z.string().trim().min(1).max(120),
  privacyContactEmail: z.email().max(200),
  /** The organisation's data protection officer, when it has designated one. */
  dpoName: z.string().trim().max(120).default(""),
  dpoEmail: z.union([z.email().max(200), z.literal("")]).default(""),
  /** People besides the global administrators who may give instructions (Annex 1). */
  instructionContacts: z
    .array(z.object({ name: z.string().trim().min(1).max(120), email: z.email().max(200) }))
    .max(10)
    .default([]),
  /** The organisation processes special categories of data (Art. 9 GDPR) in the Academy, e.g. health data in trainings. */
  specialCategories: z.boolean().default(false),
});
export type DataProcessingDetails = z.infer<typeof DataProcessingDetails>;
export type DataProcessingDetailsInput = z.input<typeof DataProcessingDetails>;

export const AcceptContractRequest = z.object({
  /** The version shown, so nobody accepts a text they did not see. */
  version: z.string().min(1).max(40),
  confirm: z.literal(true),
  /** For the Terms: the organisation confirms it does not act as a consumer. */
  business: z.literal(true).optional(),
});
export type AcceptContractRequest = z.infer<typeof AcceptContractRequest>;

export interface ContractAcceptance {
  version: string;
  acceptedAt: string;
  /** Who accepted, as entered at the time (kept as accepted, also in the PDF). */
  signer: string;
  /**
   * The same in parts, for showing it in the reader's language: who (the name, or
   * "name, role" as entered), the account that accepted, and whether it was when the organisation was
   * created (then the role is global administrator). Null for a text in another form.
   */
  signedBy?: { who: string; email: string; atSignup: boolean } | null;
}

/** One contract as the organisation sees it. */
export interface ContractState {
  kind: ContractKind;
  /** The current version. */
  version: string;
  /** Points the provider still has to settle before this version can be accepted; empty when it can be. */
  openPoints: string[];
  /** The contract in the current version, with the details filled in. */
  sections: DpaSection[];
  /** The last accepted version, if any. */
  accepted: ContractAcceptance | null;
  /** When the organisation was told of the current version and the day it takes effect (ADR 0267); null before the notice. */
  notice: { sentAt: string; effectiveAt: string } | null;
}

/** What the platform's team can restrict, with a statement of reasons (Terms § 12; ADR 0267). */
export const RESTRICTION_KINDS = ["catalogue_hidden", "marketplace_suspended", "termination"] as const;
export type RestrictionKind = (typeof RESTRICTION_KINDS)[number];

export interface RestrictionView {
  id: string;
  kind: RestrictionKind;
  facts: string;
  rule: string;
  effectiveAt: string;
  imposedAt: string;
}

/** An export of all the organisation's data (Terms § 11; Data Act). */
export interface OrganisationExportView {
  id: string;
  status: "pending" | "running" | "ready" | "failed";
  requestedAt: string;
  finishedAt: string | null;
  /** Until when it can be downloaded; past it, the file is gone. */
  expiresAt: string | null;
  bytes: number | null;
  tables: number | null;
  filesIncluded: number | null;
  /** Files left out because the package reached its size; listed in it, downloaded one by one. */
  filesLeft: number | null;
  /** Those files, each to download on its own while the export lasts (ADR 0276). */
  leftFiles: { key: string; bytes: number }[];
}

/** A request to switch to another provider (Data Act Art. 25): the dates it runs on. */
export interface SwitchRequestView {
  id: string;
  requestedAt: string;
  switchAt: string;
  transitionUntil: string;
  retrieveUntil: string;
  extended: boolean;
}

export const StartSwitchRequest = z.object({
  /** The day the switch should start: from today up to 2 months ahead (YYYY-MM-DD). */
  switchAt: z.iso.date(),
});
export type StartSwitchRequest = z.infer<typeof StartSwitchRequest>;

/**
 * Extends the transition once by the time the organisation needs (Data Act Art. 25(5), Terms § 11(2));
 * the retrieval period moves with it. Up to a year here; longer through the platform's team.
 */
export const ExtendSwitchRequest = z.object({ days: z.number().int().min(1).max(365) });
export type ExtendSwitchRequest = z.infer<typeof ExtendSwitchRequest>;

/** One file left out of an export's package, by its key as listed in files.csv. */
export const ExportFileQuery = z.object({ key: z.string().min(3).max(500) });

/** Admin → Organisation → Contracts. */
export interface OrganisationContractsView {
  /** What is saved, or the Academy's suggestion from the organisation's profile and seller data. */
  details: DataProcessingDetailsInput;
  /** Whether the details are saved (false: only suggested). */
  saved: boolean;
  /** The platform's operator as provider and processor (ADR 0269). */
  provider: DpaParty;
  /** The organisation as party, from its saved details. */
  organisation: DpaParty;
  contracts: ContractState[];
  /** False in a single instance (ADR 0269): the operator and the organisation are one company, there is nothing to accept. */
  inUse: boolean;
  /** The person may accept on the organisation's behalf (a global administrator); also export and switch. */
  canAccept: boolean;
  /** Restrictions in force or announced, with their reasons. */
  restrictions: RestrictionView[];
  /** The latest exports, newest first. */
  exports: OrganisationExportView[];
  /** An open request to switch provider, if any. */
  switching: SwitchRequestView | null;
}
