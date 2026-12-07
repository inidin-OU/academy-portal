import {
  ORGANISATION_LEGAL_DOCUMENTS,
  organisationLegalPageUrl,
  termlyPolicyUrl,
  type OrganisationLegalDocument,
  type OrganisationLegalLink,
  type OrganisationLegalLinks,
} from "@academy/contracts";
import { siteUrl } from "@/lib/site-url";

/** The organisation a link belongs to: its slug, and whether its pages are on the website (published, not hidden, not a single instance). */
export interface LegalOwner {
  slug: string;
  listed: boolean;
}

/** The website's address, or null where the portal has none in front of it (ADR 0282). */
export const legalSite = () => siteUrl() || null;

/**
 * Where a document of the organisation opens, always in a new tab: its own address, its Termly
 * policy at Termly (ADR 0250; the portal frames no Termly page, ADR 0314), or for an own text its
 * page (ADR 0350): on the organisation's website profile while it is listed there, else the
 * portal's signed-in page. `site` is the website's address (legalSite()), null for none.
 */
export const orgLegalHref = (
  owner: LegalOwner,
  doc: OrganisationLegalDocument,
  source: OrganisationLegalLink,
  site: string | null,
) =>
  "url" in source
    ? source.url
    : "termlyId" in source
      ? termlyPolicyUrl(source.termlyId)
      : organisationLegalPageUrl(owner, doc, { site, portal: "" });

/** The documents the organisation published, in their fixed order. */
export const publishedLegal = (legal: OrganisationLegalLinks, only?: readonly OrganisationLegalDocument[]) =>
  ORGANISATION_LEGAL_DOCUMENTS.filter((d) => legal[d] && (!only || only.includes(d))).map((doc) => ({
    doc,
    source: legal[doc]!,
  }));

/** The organisation's profile on the website, or null while it isn't there. */
export const websiteProfileHref = (owner: LegalOwner, site: string | null) =>
  owner.listed && site ? `${site.replace(/\/$/, "")}/organisations/${encodeURIComponent(owner.slug)}` : null;
