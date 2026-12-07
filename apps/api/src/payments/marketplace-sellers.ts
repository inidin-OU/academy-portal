/**
 * Sellers' data of organisations on the marketplace (ADR 0205): what statements, payouts
 * and the yearly sellers' report need. Tax number and IBAN are sealed with the organisation's data
 * key; only hints leave the server. The host chooses the required fields; a seller is complete when
 * they are filled and, where the platform bills by self-billing, the organisation has agreed.
 */
import type { MarketplaceSellerView, SavedMarketplaceSeller, SellerField } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";
import type { Keyring } from "../crypto/keyring.js";
import { marketplaceSettings, routeOf } from "./marketplace.js";

const F_TAX = "marketplace_sellers.tax_number";
const F_IBAN = "marketplace_sellers.iban";

/** A seller's data as stored, tax number and IBAN sealed (opened only by `openSeller`). */
export interface SellerRow {
  tenantId: string;
  legalName: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
  taxNumber: string | null;
  taxNumberHint: string | null;
  vatNumber: string | null;
  registrationNumber: string | null;
  iban: string | null;
  ibanHint: string | null;
  vatNote: string | null;
  chargesVat: boolean;
  selfBillingAgreedAt: Date | null;
  selfBillingAgreedBy: string | null;
  updatedAt: Date;
}

/** The required fields still empty. */
export function missingOf(
  row: Pick<
    SellerRow,
    | "legalName"
    | "addressLine1"
    | "postalCode"
    | "city"
    | "country"
    | "taxNumber"
    | "vatNumber"
    | "registrationNumber"
    | "iban"
  > | null,
  required: SellerField[],
): SellerField[] {
  const filled: Record<SellerField, boolean> = {
    legal_name: !!row?.legalName,
    address: !!(row?.addressLine1 && row.postalCode && row.city),
    country: !!row?.country,
    tax_number: !!row?.taxNumber,
    vat_number: !!row?.vatNumber,
    registration_number: !!row?.registrationNumber,
    iban: !!row?.iban,
  };
  return required.filter((f) => !filled[f]);
}

const hint = (v: string) => `…${v.replace(/\s+/g, "").slice(-4)}`;

/** The seller's name and address as the view shows them, each null where none is saved. */
const addressView = (row: SellerRow | undefined) => ({
  legalName: row?.legalName ?? null,
  addressLine1: row?.addressLine1 ?? null,
  addressLine2: row?.addressLine2 ?? null,
  postalCode: row?.postalCode ?? null,
  city: row?.city ?? null,
  country: row?.country ?? null,
});

/** The seller's tax and bank details as the view shows them: hints only; VAT is charged unless it says otherwise. */
const taxView = (row: SellerRow | undefined) => ({
  taxNumberHint: row?.taxNumberHint ?? null,
  vatNumber: row?.vatNumber ?? null,
  registrationNumber: row?.registrationNumber ?? null,
  ibanHint: row?.ibanHint ?? null,
  vatNote: row?.vatNote ?? null,
  chargesVat: row?.chargesVat ?? true,
});

/** The seller data as Admin → Sales shows them: hints only, what is required and missing, and self-billing. */
export async function sellerView(tx: Tx, sql: Sql, tenantId: string): Promise<MarketplaceSellerView> {
  const [row] = await tx<SellerRow[]>`select * from marketplace_sellers where tenant_id = ${tenantId}`;
  const m = await marketplaceSettings(sql);
  const [by] = row?.selfBillingAgreedBy
    ? await tx<{ name: string }[]>`select name from users where id = ${row.selfBillingAgreedBy}`
    : [];
  // Where the marketplace isn't open to it, the seller data serve only Academy's invoices in its name
  // (ADR 0268): name and address, no payout and so no self-billing.
  const marketplace = (await routeOf(sql, tenantId)).allowed.marketplace;
  const required: SellerField[] = marketplace ? m.payouts.sellerRequired : ["legal_name", "address", "country"];
  const missing = missingOf(row ?? null, required);
  const needed = marketplace && m.payouts.statements === "self_billing";
  return {
    ...addressView(row),
    ...taxView(row),
    selfBilling: { needed, agreedAt: row?.selfBillingAgreedAt?.toISOString() ?? null, agreedBy: by?.name ?? null },
    required,
    missing,
    complete: missing.length === 0 && (!needed || !!row?.selfBillingAgreedAt),
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}

/** Saves what the request names: left out stays, null clears. Returns which fields changed, for the audit (never values). */
export async function saveSeller(
  tx: Tx,
  tenantId: string,
  keyring: Keyring,
  body: SavedMarketplaceSeller,
  by: string,
): Promise<string[]> {
  const sealed = async (field: string, v: string | null | undefined) =>
    v === undefined ? undefined : v === null ? null : keyring.encrypt(tx, tenantId, field, v);
  // The console's copy (ADR 0442): sealed with its key, only under the platform's data key.
  const forConsole = async (v: string | null | undefined) =>
    v === undefined ? undefined : !v ? null : keyring.sealForConsole(tx, tenantId, v);
  const values: Record<string, unknown> = {
    legal_name: body.legalName,
    address_line1: body.addressLine1,
    address_line2: body.addressLine2,
    postal_code: body.postalCode,
    city: body.city,
    country: body.country,
    vat_number: body.vatNumber,
    registration_number: body.registrationNumber,
    vat_note: body.vatNote,
    charges_vat: body.chargesVat,
    tax_number: await sealed(F_TAX, body.taxNumber),
    tax_number_hint: body.taxNumber === undefined ? undefined : body.taxNumber && hint(body.taxNumber),
    iban: await sealed(F_IBAN, body.iban),
    iban_hint: body.iban === undefined ? undefined : body.iban && hint(body.iban),
  };
  const copies: Record<string, unknown> = {
    tax_number_platform: await forConsole(body.taxNumber),
    iban_platform: await forConsole(body.iban),
  };
  const set = Object.fromEntries(
    Object.entries(values)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, v === "" ? null : v]),
  );
  await tx`insert into marketplace_sellers (tenant_id, updated_by) values (${tenantId}, ${by}) on conflict (tenant_id) do nothing`;
  const both = { ...set, ...Object.fromEntries(Object.entries(copies).filter(([, v]) => v !== undefined)) };
  if (Object.keys(set).length)
    await tx`update marketplace_sellers set ${tx(both)}, updated_by = ${by}, updated_at = now() where tenant_id = ${tenantId}`;
  return Object.keys(set).filter((k) => !k.endsWith("_hint"));
}

/** Seller data of an organisation for the platform (statements, payouts, report), with tax number and IBAN opened. */
export async function openSeller(tx: Tx, tenantId: string, keyring: Keyring): Promise<SellerRow | null> {
  const [row] = await tx<SellerRow[]>`select * from marketplace_sellers where tenant_id = ${tenantId}`;
  if (!row) return null;
  return {
    ...row,
    taxNumber: row.taxNumber ? await keyring.decrypt(tx, tenantId, F_TAX, row.taxNumber) : null,
    iban: row.iban ? await keyring.decrypt(tx, tenantId, F_IBAN, row.iban) : null,
  };
}
