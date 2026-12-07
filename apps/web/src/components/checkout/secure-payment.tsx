"use client";

import { useI18n } from "@/lib/i18n";

/** A lock and "secure payment" under the card order button. */
export function SecurePayment() {
  const { t } = useI18n();
  return (
    <p className="flex items-center justify-center gap-1.5 text-xs text-slate-500">
      <svg viewBox="0 0 20 20" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
        <rect x="4" y="9" width="12" height="8" rx="1.5" />
        <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
      </svg>
      {t("catalog.course.securePayment")}
    </p>
  );
}
