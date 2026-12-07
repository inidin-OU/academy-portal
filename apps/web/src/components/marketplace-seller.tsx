"use client";

import { useEffect, useState } from "react";
import type { MarketplaceSellerView } from "@academy/contracts";
import { Badge, Button, ErrorText } from "@/components/ui";
import { Fact, Facts } from "@/components/kit-views";
import { PanelFrame } from "@/components/payments/panel-frame";
import { SELLER_PLAIN, SellerDialog } from "@/components/payments/seller-dialog";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

type T = ReturnType<typeof useI18n>["t"];

/** What is still missing for payouts, in one line (also the folded view's key value). */
const missingLine = (v: MarketplaceSellerView, t: T) =>
  v.missing.length > 0
    ? t("marketplaceSeller.missing", { fields: v.missing.map((f) => t(`marketplaceSeller.fields.${f}`)).join(", ") })
    : undefined;

/** The saved seller data as label and value; “Edit seller data” changes it in a window. */
function SellerFacts({ v }: { v: MarketplaceSellerView }) {
  const { t } = useI18n();
  return (
    <Facts>
      {SELLER_PLAIN.map((k) => (
        <Fact key={k} label={t(`marketplaceSeller.labels.${k}`)}>
          {v[k] || "–"}
        </Fact>
      ))}
      <Fact label={t("marketplaceSeller.labels.taxNumber")}>{v.taxNumberHint ?? "–"}</Fact>
      <Fact label={t("marketplaceSeller.labels.iban")}>{v.ibanHint ?? "–"}</Fact>
      <Fact label={t("marketplaceSeller.chargesVat")}>{t(v.chargesVat ? "common.yes" : "common.no")}</Fact>
      <Fact label={t("marketplaceSeller.labels.vatNote")}>{v.vatNote || "–"}</Fact>
    </Facts>
  );
}

/**
 * Admin → Sales → Verkäuferdaten (ADR 0205): what the platform needs for statements, payouts and
 * the yearly sellers' report. Tax number and IBAN are stored encrypted and shown only as hints;
 * typing a new one replaces it. Shown while the organisation may sell through the marketplace.
 */
export function MarketplaceSeller({ token, onChange }: { token: string; onChange?: () => void }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [v, setV] = useState<MarketplaceSellerView | null>(null);
  const [editing, setEditing] = useState(false);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Only for organisations the marketplace concerns, or whose invoices Academy issues (their own account without Stripe, ADR 0268).
    Promise.all([api.marketplaceStatement(token), api.paymentSettings(token)])
      .then(([st, ps]) => {
        if (!st.terms && st.entries.length === 0 && !ps.academyInvoices) return;
        setShown(true);
        return api.marketplaceSeller(token).then(setV);
      })
      .catch((e) => setError(errorText(e)));
    // errorText is recreated every render.
  }, [token, errorText]);
  if (!shown) return error ? <ErrorText error={error} /> : null;
  if (!v) return null;

  const run = async (f: () => Promise<MarketplaceSellerView>, done: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setV(await f());
      setNotice(done);
      onChange?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <PanelFrame
      id="seller"
      testId="marketplace-seller"
      className="space-y-4"
      title={t("marketplaceSeller.title")}
      meta={missingLine(v, t)}
      state={
        <Badge tone={v.complete ? "green" : "amber"}>
          {t(v.complete ? "marketplaceSeller.complete" : "marketplaceSeller.incomplete")}
        </Badge>
      }
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t("marketplaceSeller.about")}</p>
      {v.missing.length > 0 && (
        <p className="text-sm text-amber-700 dark:text-amber-300" role="note">
          {missingLine(v, t)}
        </p>
      )}
      <SellerFacts v={v} />
      <div>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => setEditing(true)}
          data-testid="marketplace-seller-edit"
        >
          {t("marketplaceSeller.edit")}
        </Button>
      </div>
      {editing && (
        <SellerDialog
          token={token}
          seller={v}
          onClose={() => setEditing(false)}
          onSaved={(saved) => {
            setV(saved);
            setNotice(t("marketplaceSeller.saved"));
            onChange?.();
          }}
        />
      )}
      {v.selfBilling.needed && (
        <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
          <p className="font-medium">{t("marketplaceSeller.selfBillingTitle")}</p>
          <p className="text-slate-600 dark:text-slate-300">{t("marketplaceSeller.selfBillingAbout")}</p>
          {v.selfBilling.agreedAt ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-slate-500">
                {t("marketplaceSeller.agreedBy", {
                  name: v.selfBilling.agreedBy ?? "–",
                  date: dateTime(v.selfBilling.agreedAt),
                })}
              </span>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => run(() => api.marketplaceSelfBilling(token, false), t("marketplaceSeller.withdrawn"))}
              >
                {t("marketplaceSeller.withdraw")}
              </Button>
            </div>
          ) : (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => run(() => api.marketplaceSelfBilling(token, true), t("marketplaceSeller.agreed"))}
            >
              {t("marketplaceSeller.agree")}
            </Button>
          )}
        </div>
      )}
      {notice && (
        <p className="text-sm text-teal-700 dark:text-teal-300" role="status">
          {notice}
        </p>
      )}
      <ErrorText error={error} />
    </PanelFrame>
  );
}
