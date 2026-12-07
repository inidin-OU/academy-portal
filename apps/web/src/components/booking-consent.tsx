"use client";

import { useI18n } from "@/lib/i18n";

/**
 * At booking (ADR 0023): the learner's free choice whether the organisation may email them its
 * offers. Off unless ticked; withdrawn under My learning or My account → Data. The words are the
 * consent's own (ADR 0293): its version goes with the booking. What the organisation receives is
 * shown beside it (OrganisationDataNotice, ADR 0312).
 */
export function BookingConsent({
  organisation,
  checked,
  onChange,
}: {
  organisation: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-2 text-left text-xs text-slate-500" data-testid="booking-consent">
      <label className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300">
        <input type="checkbox" className="mt-0.5" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>{t("consents.texts.organisation_offers", { organisation })}</span>
      </label>
    </div>
  );
}
