/** Formats public course prices and labels free and paid offers. */
"use client";

import { useCallback } from "react";
import type { PublicCourse } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";

/** Formats a price for the current language ("€49.00", "49,00 €"). */
export function usePrice() {
  const { number } = useI18n();
  return useCallback(
    (cents: number, currency: string) => number(cents / 100, { style: "currency", currency: currency.toUpperCase() }),
    [number],
  );
}

/** Whether a course costs something; a missing or zero price is free. */
export const isPaid = (c: Pick<PublicCourse, "priceCents">) => c.priceCents !== null && c.priceCents > 0;

/** A course's price, or "free" when it costs nothing. */
export function PriceTag({
  course,
  large,
}: {
  course: Pick<PublicCourse, "priceCents" | "currency">;
  large?: boolean;
}) {
  const { t } = useI18n();
  const price = usePrice();
  if (!isPaid(course)) {
    return (
      <span
        className={`inline-flex items-center rounded-full bg-teal-50 font-semibold text-teal-700 ${large ? "px-3 py-1 text-base" : "px-2.5 py-0.5 text-sm"}`}
      >
        {t("catalog.free")}
      </span>
    );
  }
  return (
    <span className={`font-bold text-brand-600 tabular-nums ${large ? "text-3xl tracking-tight" : "text-lg"}`}>
      {price(course.priceCents!, course.currency)}
    </span>
  );
}
