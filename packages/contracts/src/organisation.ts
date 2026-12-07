import { z } from "zod";
import type { PublicCourse } from "./classes";

// ── Organisation profile (Admin → Organisation) ──────────────────────────────

/** An address people may follow from a public page: http(s) to a real domain, nothing else. */
export const WebLink = z.url({ protocol: /^https?$/, hostname: z.regexes.domain }).max(500);

export const OrganisationLink = z.object({ label: z.string().trim().min(1).max(40), url: WebLink });
export type OrganisationLink = z.infer<typeof OrganisationLink>;

export const MAX_ORGANISATION_LINKS = 6;
export const MAX_FEATURED_TRAINERS = 24;

/**
 * The organisation's own legal texts (ADR 0250), beside the platform's, which always apply too:
 * what it needs where it offers, sells or decides on data itself.
 */
export const ORGANISATION_LEGAL_DOCUMENTS = ["imprint", "privacy", "terms", "sales", "withdrawal"] as const;
export type OrganisationLegalDocument = (typeof ORGANISATION_LEGAL_DOCUMENTS)[number];
/** What an organisation selling publicly to consumers needs. */
export const REQUIRED_FOR_SALES: readonly OrganisationLegalDocument[] = ["imprint", "privacy", "sales", "withdrawal"];
/** What an organisation needs before its page goes online and outsiders join it (ADR 0485): who it is, and how it handles their data. */
export const REQUIRED_FOR_PUBLISHING: readonly OrganisationLegalDocument[] = ["imprint", "privacy"];
/** The documents of this list the organisation has not stored yet, in the list's order. */
export const missingLegalTexts = (legal: OrganisationLegalTexts, needed: readonly OrganisationLegalDocument[]) =>
  needed.filter((d) => !legal[d]);

// ── Who the organisation serves (ADR 0485) ───────────────────────────────────

/**
 * internal: only its own people (employees, apprentices, those working for it, contractors too);
 * external: those and also customers or free learners from outside. Only an external organisation
 * publishes its page, takes free learners, sets prices and sells.
 */
export const ORGANISATION_AUDIENCES = ["internal", "external"] as const;
export const OrganisationAudience = z.enum(ORGANISATION_AUDIENCES);
export type OrganisationAudience = z.infer<typeof OrganisationAudience>;

export const SetOrganisationAudienceRequest = z.object({
  audience: OrganisationAudience,
  /** For internal: the organisation informs its own people about their data itself (its employee notice). */
  staffInformed: z.boolean().optional(),
});
export type SetOrganisationAudienceRequest = z.infer<typeof SetOrganisationAudienceRequest>;

/** What a change to internal would stop, and what goes on (ADR 0485). */
export interface OrganisationOutsideBusiness {
  /** The page is online (it goes offline). */
  published: boolean;
  /** Free learners from outside: they keep what they bought or booked. */
  externalLearners: number;
  /** Courses, live sessions, mentoring packages and course offers with a price (no new sales). */
  pricedOffers: number;
  /** Running subscriptions: they must end first, or they would go on charging. */
  activeSubscriptions: number;
}

export interface OrganisationAudienceView {
  audience: OrganisationAudience;
  /** Who confirmed it and when; null while it was only derived from the data (asked once). */
  confirmation: { at: string; byName: string | null } | null;
  /** What it does with outsiders now. */
  outside: OrganisationOutsideBusiness;
}

/** How long an own text may be, in characters of Markdown (ADR 0350). */
export const MAX_ORGANISATION_LEGAL_MARKDOWN = 100_000;

/**
 * A text the organisation wrote in the portal (ADR 0350): its Markdown to edit, and the HTML the
 * portal's API rendered and sanitised from it on saving, which the portal and the website show.
 */
export interface OrganisationLegalOwnText {
  markdown: string;
  html: string;
  /** When the text last changed (ISO). */
  updatedAt: string;
}

/**
 * A document of the organisation: a Termly policy (opened at Termly in a new tab, ADR 0314), its own
 * address, or its own text written in the portal (ADR 0350). Stored like this in
 * organisation_profiles.legal, which the website reads.
 */
export type OrganisationLegalSource = { termlyId: string } | { url: string } | { text: OrganisationLegalOwnText };
export type OrganisationLegalTexts = Partial<Record<OrganisationLegalDocument, OrganisationLegalSource>>;

/**
 * A document as the pages outside Legal texts get it: an own text without the text itself, which
 * opens on its own page (ADR 0350).
 */
export type OrganisationLegalLink = { termlyId: string } | { url: string } | { text: { updatedAt: string } };
export type OrganisationLegalLinks = Partial<Record<OrganisationLegalDocument, OrganisationLegalLink>>;

/** A document as linked: an own text without its text. */
export const legalLinkOf = (source: OrganisationLegalSource): OrganisationLegalLink =>
  "text" in source ? { text: { updatedAt: source.text.updatedAt } } : source;
export const legalLinksOf = (legal: OrganisationLegalTexts): OrganisationLegalLinks =>
  Object.fromEntries(Object.entries(legal).map(([k, v]) => [k, legalLinkOf(v)]));

/**
 * The website in front of the portal (ADR 0282): the portal's host without "portal."
 * (portal.academy.example → academy.example); null when the portal's host doesn't start with it.
 */
export function websiteOfPortal(portalUrl: string): string | null {
  try {
    const u = new URL(portalUrl);
    return u.hostname.startsWith("portal.") ? `${u.protocol}//${u.host.slice("portal.".length)}` : null;
  } catch {
    return null;
  }
}

/**
 * Where an organisation's document page is (ADR 0350): its profile on the website while the
 * organisation is listed there (published, not hidden) and the installation has the website (saas
 * with a site); otherwise the portal's page, signed in. One rule for the portal's pages and its emails.
 */
export function organisationLegalPageUrl(
  o: { slug: string; listed: boolean },
  doc: OrganisationLegalDocument,
  at: { site: string | null; portal: string },
): string {
  const slug = encodeURIComponent(o.slug);
  return o.listed && at.site
    ? `${at.site.replace(/\/$/, "")}/organisations/${slug}/legal/${doc}`
    : `${at.portal.replace(/\/$/, "")}/o/${slug}/legal/${doc}`;
}

/** One of an organisation's documents as a page of the portal shows it (signed in, ADR 0350). */
export interface OrganisationLegalDocumentView {
  organisation: { slug: string; name: string; logoUrl: string | null };
  doc: OrganisationLegalDocument;
  source: OrganisationLegalLink;
  /** The own text's sanitised HTML; null for an address or a Termly policy. */
  html: string | null;
  /** Whether its page is on the website: published and not hidden there. */
  listed: boolean;
}

/** One document as sent: an https address or a Termly policy as text, or `{ text }` with Markdown; null or an empty text removes it. */
export const OrganisationLegalInput = z
  .union([z.string().trim().max(4000), z.strictObject({ text: z.string().max(MAX_ORGANISATION_LEGAL_MARKDOWN) })])
  .nullable();
export type OrganisationLegalInput = z.infer<typeof OrganisationLegalInput>;

/** Everything is optional: only the fields sent change. */
export const UpdateOrganisationProfileRequest = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  /** One or two sentences: the directory card and the top of the page. */
  tagline: z.string().trim().max(300).optional(),
  /** Longer "about us" text; paragraphs separated by blank lines. */
  about: z.string().trim().max(5000).optional(),
  website: WebLink.nullable().optional(),
  email: z.email().max(200).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  links: z.array(OrganisationLink).max(MAX_ORGANISATION_LINKS).optional(),
  /**
   * Its legal texts, each an https address or a Termly policy (its id, viewer address or embed code;
   * the id is taken out of it), or `{ text }` with its own text in Markdown, which the API renders
   * and sanitises (ADR 0350); null or an empty text removes one, documents not sent stay.
   */
  legal: z.partialRecord(z.enum(ORGANISATION_LEGAL_DOCUMENTS), OrganisationLegalInput).optional(),
  /** Where the organisation has its seat (ISO 3166-1 alpha-2); null when not given (ADR 0285). */
  seatCountry: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "a two-letter country code")
    .nullable()
    .optional(),
  /**
   * The region its texts come from (ISO 3166-1 alpha-2), for reading phone numbers in questions to
   * the AI and in knowledge documents (ADR 0514); null when not given.
   */
  region: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "a two-letter country code")
    .nullable()
    .optional(),
  /**
   * The two withdrawal confirmations before selling digital content (ADR 0285): may be switched off
   * only with a seat outside the EU/EEA.
   */
  withdrawalConfirmations: z.boolean().optional(),
  /** The trainers shown on the page, in order; only trainers who opted in may be chosen. */
  trainerIds: z.array(z.uuid()).max(MAX_FEATURED_TRAINERS).optional(),
  /** Puts the page and the directory entry online, or takes them down. */
  published: z.boolean().optional(),
  /** How the learning companion looks to its people: the operator's mascot, its own (ADR 0370) or the neutral figure (ADR 0365). */
  mascot: z.enum(["operator", "own", "neutral"]).optional(),
  /** The organisation's time zone (an IANA name): its plan month and its deadlines count in it (ADR 0535). */
  timeZone: z.string().trim().min(1).max(64).optional(),
});
export type UpdateOrganisationProfileRequest = z.infer<typeof UpdateOrganisationProfileRequest>;

export interface OrganisationProfile {
  slug: string;
  name: string;
  tagline: string;
  about: string;
  /** Logo (relative to the API), or null. */
  logoUrl: string | null;
  website: string | null;
  email: string | null;
  phone: string | null;
  links: OrganisationLink[];
  legal: OrganisationLegalTexts;
  /** Where it has its seat, as it gave it (ADR 0285); null when not given. */
  seatCountry: string | null;
  /** The region its texts come from, as it gave it (ADR 0514); null when not given. */
  region: string | null;
  /** The region that counts for reading numbers: the one given, else the seat that counts; null when neither is known. */
  effectiveRegion: string | null;
  /** The country in its marketplace seller's data, which stands in while no seat is given. */
  sellerCountry: string | null;
  /** The seat that counts: the one given, else the country of its marketplace seller's data; null when neither is known. */
  effectiveSeatCountry: string | null;
  /** Its choice of the two withdrawal confirmations before selling digital content (ADR 0285). */
  withdrawalConfirmations: boolean;
  /** The confirmations cannot be switched off: the seat that counts is in the EU/EEA or not known. */
  withdrawalConfirmationsRequired: boolean;
  /** Whether it offers paid courses publicly: then imprint, privacy, terms of sale and withdrawal are needed. */
  sellsPublicly: boolean;
  /** The trainers shown on the page, in order. */
  trainerIds: string[];
  published: boolean;
  publishedAt: string | null;
}

/** A trainer who opted in to public listing, and so may be shown on the organisation's page. */
export interface TrainerOption {
  id: string;
  name: string;
  headline: string;
  avatarUrl: string | null;
  /** Whether the photo may appear publicly; otherwise the page shows initials. */
  avatarPublic: boolean;
}

export interface OrganisationProfileView {
  organisation: OrganisationProfile;
  trainerOptions: TrainerOption[];
  /** The kind of organisation (ADR 0216); only companies for now. */
  kind: import("./age.js").OrganisationKind;
  /** How the learning companion looks to its people (ADR 0365). */
  mascot: import("./mascot.js").OrganisationMascot;
  /** Who it serves (ADR 0485): an internal organisation publishes nothing and sells nothing. */
  audience: OrganisationAudience;
  /** Its time zone as a customer (ADR 0535): its plan month and its deadlines count in it. */
  timeZone: string;
}

// ── Public organisation page (/o/<slug>) ─────────────────────────────────────

/** How public pages name the organisation they belong to. */
export interface PublicOrganisationRef {
  slug: string;
  name: string;
  /** Logo (relative to the API), or null. */
  logoUrl: string | null;
}

/** A published organisation's profile as visitors see it. */
export interface PublicOrganisation extends PublicOrganisationRef {
  tagline: string;
  about: string;
  website: string | null;
  email: string | null;
  phone: string | null;
  links: OrganisationLink[];
  legal: OrganisationLegalLinks;
}

// ── Platform start page: courses and providers of all published organisations ──

/** A published organisation in the directory of providers. */
export interface OrganisationCard extends PublicOrganisationRef {
  tagline: string;
  /** Courses it offers publicly. */
  courseCount: number;
}

/** A public course on the platform start page, with the organisation offering it. */
export interface PlatformCourse extends PublicCourse {
  organisation: PublicOrganisationRef;
}

export const PUBLIC_PAGE_SIZE = 12;

/** Search and paging for the start page's lists. */
export const PublicListQuery = z.object({
  q: z.string().trim().max(100).optional(),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});
export type PublicListQuery = z.infer<typeof PublicListQuery>;

export interface PublicPage<T> {
  items: T[];
  /** How many match in all. */
  total: number;
  /** Offset of the next page, or null on the last one. */
  next: number | null;
}

export interface PublicPlatform {
  /** Set when the server shows one organisation's catalog on its start page (PUBLIC_CATALOG_ORG). */
  catalogOrg: string | null;
  courses: PublicPage<PlatformCourse>;
  organisations: PublicPage<OrganisationCard>;
}
