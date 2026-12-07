import type { OrganisationLegalLinks } from "./organisation";

/**
 * What a price says about VAT (ADR 0287), from how the seller set up tax: `included`, the VAT is in
 * the total price; `included_by_country`, it is in the total price at the rate of the buyer's
 * country (Stripe Tax, or rates that differ by country); `none`, the seller charges no VAT, with
 * its reason in its own words where it gave one.
 */
export interface PriceVat {
  mode: "included" | "included_by_country" | "none";
  reason: string | null;
}

/** Who a buyer contracts with and whose texts apply (ADR 0250), on a course's or live session's public page. */
export interface SoldBy {
  /** The organisation, or the platform when it resells through its marketplace. */
  seller: "organisation" | "platform";
  /** The organisation's own legal texts. */
  legal: OrganisationLegalLinks;
}
