"use client";

import { useEffect, useState } from "react";
import type { OrganisationPayoutView, PayoutView } from "@academy/contracts";
import { Badge, Button, ErrorText } from "@/components/ui";
import { api, saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const money = (cents: number, currency: string, locale: string) =>
  new Intl.NumberFormat(locale, { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);
const TONE: Record<PayoutView["status"], "green" | "amber" | "slate" | "brand"> = {
  prepared: "brand",
  withheld: "amber",
  released: "brand",
  paid: "green",
  failed: "amber",
  cancelled: "slate",
};

/** Admin → Sales: the organisation's payouts, each with its statement. */
export function OrganisationPayouts({ token }: { token: string }) {
  const { t, locale, dateTime } = useI18n();
  const errorText = useErrorText();
  const [payouts, setPayouts] = useState<OrganisationPayoutView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.marketplacePayouts(token).then(
      (r) => setPayouts(r.payouts),
      (e) => setError(errorText(e)),
    );
    // errorText is recreated every render.
  }, [token, errorText]);
  if (error) return <ErrorText error={error} />;
  if (!payouts || payouts.length === 0) return null;
  return (
    <div className="space-y-2" data-testid="organisation-payouts">
      <h3 className="text-sm font-medium">{t("payoutRuns.yourPayouts")}</h3>
      <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
        {payouts.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-2 py-1.5">
            <span className="text-xs text-slate-500">{dateTime(p.createdAt)}</span>
            <Badge tone={TONE[p.status]}>{t(`payoutRuns.status.${p.status}`)}</Badge>
            <span className="tabular-nums">{money(p.amountCents, p.currency, locale)}</span>
            {p.statementNumber && (
              <Button
                variant="ghost"
                onClick={() =>
                  api
                    .file(token, `/v1/admin/marketplace/payouts/${p.id}/statement.pdf`)
                    .then((b) => saveBlob(b, `${p.statementNumber}.pdf`))
                    .catch((e) => setError(errorText(e)))
                }
              >
                {t("payoutRuns.statementNumber", { number: p.statementNumber })}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
