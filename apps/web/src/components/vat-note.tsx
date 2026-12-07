"use client";

import type { PriceVat } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";

/**
 * What a price says about VAT, under every price and buy button (ADR 0287): the total price with
 * VAT, with VAT at the rate of the buyer's country, or without, followed by the seller's reason in
 * its own words when it gave one.
 */
export function VatNote({
  vat,
  className = "text-xs text-slate-500",
}: {
  vat: PriceVat | null | undefined;
  className?: string;
}) {
  const { t } = useI18n();
  if (!vat) return null;
  const text = t(
    vat.mode === "none"
      ? "catalog.access.vatNone"
      : vat.mode === "included_by_country"
        ? "catalog.access.vatByCountry"
        : "catalog.access.vatIncluded",
  );
  return (
    <p className={className} data-testid="vat-note">
      {text}
      {vat.mode === "none" && vat.reason ? ` ${vat.reason}` : ""}
    </p>
  );
}
