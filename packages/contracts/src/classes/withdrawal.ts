/** The consumer's right of withdrawal: which waiver a purchase needs, and where the EU/EEA rules apply. */

/** Days a consumer may withdraw from a contract made online (Art. 9 Consumer Rights Directive). */
export const WITHDRAWAL_DAYS = 14;

/**
 * What a buyer agrees to before paying an organisation (ADR 0254): for digital content (a course, a
 * course offer) that access starts at once and the right of withdrawal ends with it (Art. 16 lit. m
 * CRD); for a service (mentoring, a live session) that it starts within the withdrawal period, so
 * that a withdrawal costs what was provided and the right ends once it is fully provided (Art. 7(3),
 * 14(3), 16 lit. a).
 */
export type WithdrawalWaiver = "content" | "service";

/**
 * Which waiver a purchase needs, or null: a live session whose first date lies after the
 * withdrawal period needs none, since it can be withdrawn from before it starts.
 */
export function withdrawalWaiverFor(
  kind: "course" | "offer" | "live" | "mentoring",
  startsAt?: Date | string | null,
  now = Date.now(),
): WithdrawalWaiver | null {
  if (kind === "course" || kind === "offer") return "content";
  if (kind === "mentoring" || !startsAt) return "service";
  return new Date(startsAt).getTime() < now + WITHDRAWAL_DAYS * 86_400_000 ? "service" : null;
}

/**
 * The EU's 27 member states and the three other states of the EEA (Iceland, Liechtenstein, Norway),
 * as ISO 3166-1 alpha-2 codes (Greece is GR here, not the VAT prefix EL).
 */
export const EU_EEA_COUNTRIES = [
  "AT",
  "BE",
  "BG",
  "CY",
  "CZ",
  "DE",
  "DK",
  "EE",
  "ES",
  "FI",
  "FR",
  "GR",
  "HR",
  "HU",
  "IE",
  "IT",
  "LT",
  "LU",
  "LV",
  "MT",
  "NL",
  "PL",
  "PT",
  "RO",
  "SE",
  "SI",
  "SK",
  "IS",
  "LI",
  "NO",
] as const;
/** One of the EU/EEA country codes. */
export type EuEeaCountry = (typeof EU_EEA_COUNTRIES)[number];

/** Whether a country (ISO 3166-1 alpha-2) is in the EU or the EEA. */
export const inEuEea = (country: string | null | undefined): boolean =>
  !!country && (EU_EEA_COUNTRIES as readonly string[]).includes(country.toUpperCase());

/**
 * Whether an organisation must ask for the two withdrawal confirmations before selling digital
 * content (ADR 0285): always when its seat is in the EU/EEA or not known; only an organisation with
 * its seat elsewhere may switch them off.
 */
export const withdrawalConfirmationsRequired = (seatCountry: string | null | undefined): boolean =>
  !seatCountry || inEuEea(seatCountry);

/** Whether the two confirmations apply: required by the seat, or chosen by the organisation. */
export const withdrawalConfirmationsApply = (seatCountry: string | null | undefined, chosen: boolean): boolean =>
  withdrawalConfirmationsRequired(seatCountry) || chosen;
