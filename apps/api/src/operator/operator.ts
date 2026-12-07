import type { DpaParty, OperationMode, OperatorView } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { loadProviders, type ProviderRow } from "./providers.js";

/**
 * Who runs this Academy (ADR 0269): platform_operator, edited in the admin console. Read at
 * runtime with a short cache, so a change shows within half a minute. Without a row, neutral values:
 * the product is "Academy", the operator's details are unset. The provider register comes with it.
 */
export interface OperatorRow {
  operationMode: OperationMode;
  productName: string;
  description: string | null;
  companyName: string | null;
  address: string | null;
  registrationNumber: string | null;
  vatNumber: string | null;
  representative: string | null;
  email: string | null;
  phone: string | null;
  privacyContact: string | null;
  dpo: string | null;
  governingLaw: string | null;
  courts: string | null;
  websiteUrl: string | null;
  websiteLabel: string | null;
  botInfoUrl: string | null;
  sourceCodeUrl: string | null;
  logoType: string | null;
  logoWidth: number | null;
  logoHeight: number | null;
  logoAlt: string | null;
  hasLogo: boolean;
  dpaSubProcessors: { name: string; service: string; location: string; when: string }[] | null;
  dpaOtherRecipients: { name: string; reason: string }[] | null;
  dpaMeasures: Record<string, string> | null;
  dpaRevision: string | null;
  /** What each revision changes, in English (ADR 0377): {"<dpaRevision>": text}. */
  dpaRevisionChanges: Record<string, unknown> | null;
  updatedAt: Date | null;
  configured: boolean;
  /** The provider register's active rows (ADR 0359): the privacy policy's list and Annex 3 part A. */
  providers: ProviderRow[];
}

const NEUTRAL: OperatorRow = {
  operationMode: "single",
  productName: "Academy",
  description: null,
  companyName: null,
  address: null,
  registrationNumber: null,
  vatNumber: null,
  representative: null,
  email: null,
  phone: null,
  privacyContact: null,
  dpo: null,
  governingLaw: null,
  courts: null,
  websiteUrl: null,
  websiteLabel: null,
  botInfoUrl: null,
  sourceCodeUrl: null,
  logoType: null,
  logoWidth: null,
  logoHeight: null,
  logoAlt: null,
  hasLogo: false,
  dpaSubProcessors: null,
  dpaOtherRecipients: null,
  dpaMeasures: null,
  dpaRevision: null,
  dpaRevisionChanges: null,
  updatedAt: null,
  configured: false,
  providers: [],
};

const CACHE_MS = 30_000;
const cache = new WeakMap<Sql, { at: number; row: Promise<OperatorRow> }>();

async function load(sql: Sql): Promise<OperatorRow> {
  const [[r], providers] = await Promise.all([
    sql<Omit<OperatorRow, "configured" | "providers">[]>`
    select operation_mode, product_name, description, company_name, address, registration_number, vat_number, representative,
           email, phone, privacy_contact, dpo, governing_law, courts, website_url, website_label, bot_info_url, source_code_url, logo_type, logo_width, logo_height,
           logo_alt, logo is not null as has_logo, dpa_sub_processors, dpa_other_recipients, dpa_measures, dpa_revision, dpa_revision_changes, updated_at
    from platform_operator where id`,
    loadProviders(sql),
  ]);
  return r ? { ...r, configured: true, providers } : { ...NEUTRAL, providers };
}

/** The operator's data, at most half a minute old. */
export function operatorSettings(sql: Sql): Promise<OperatorRow> {
  const hit = cache.get(sql);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.row;
  const row = load(sql);
  cache.set(sql, { at: Date.now(), row });
  // A failed read is not kept.
  row.catch(() => cache.delete(sql));
  return row;
}

/** The operator's product name (ADR 0500): the only name the code shows or writes for the product. */
export const productName = async (sql: Sql): Promise<string> => (await operatorSettings(sql)).productName;

/** Forgets the cached data (tests, and after the portal itself changes it). */
export function forgetOperator(sql: Sql): void {
  cache.delete(sql);
}

export const addressLines = (address: string | null): string[] =>
  (address ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

/** What the portal shows of the operator. */
export function operatorView(o: OperatorRow): OperatorView {
  const version = o.updatedAt ? o.updatedAt.getTime().toString(36) : "0";
  return {
    configured: o.configured,
    mode: o.operationMode,
    product: o.productName,
    description: o.description,
    company: o.companyName,
    address: addressLines(o.address),
    registrationNumber: o.registrationNumber,
    vatNumber: o.vatNumber,
    email: o.email,
    phone: o.phone,
    websiteUrl: o.websiteUrl,
    websiteLabel: o.websiteLabel,
    logo:
      o.hasLogo && o.logoWidth && o.logoHeight
        ? {
            url: `/v1/public/operator/logo?v=${version}`,
            width: o.logoWidth,
            height: o.logoHeight,
            alt: o.logoAlt ?? o.productName,
          }
        : null,
  };
}

/** The operator as a party of the agreements (processor and provider). */
export function operatorParty(o: OperatorRow): DpaParty {
  return {
    legalName: o.companyName ?? "",
    address: addressLines(o.address),
    registrationNumber: o.registrationNumber,
    vatNumber: o.vatNumber,
    representative: o.representative,
    privacyContact: o.privacyContact,
    dpo: o.dpo,
  };
}

/** The operator's logo, for /v1/public/operator/logo. */
export async function operatorLogo(sql: Sql): Promise<{ bytes: Buffer; type: string } | null> {
  const [r] = await sql<
    { logo: Buffer | null; logoType: string | null }[]
  >`select logo, logo_type from platform_operator where id`;
  return r?.logo && r.logoType ? { bytes: r.logo, type: r.logoType } : null;
}
