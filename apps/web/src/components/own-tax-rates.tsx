"use client";

import { useEffect, useState } from "react";
import { organisationTaxKinds, type OrganisationTaxRate } from "@academy/contracts";
import { Button, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** A percentage as typed ("19", "7,5") in basis points. */
const bps = (percent: string) => Math.round((Number(percent.replace(",", ".")) || 0) * 100);

/**
 * The organisation's own tax rates for the invoices Academy issues in its name (ADR 0259): shown
 * only where Academy invoices for it (its own account without Stripe, or as agency where the host
 * lets Academy invoice). Without rates of its own the platform's apply.
 */
export function OwnTaxRates({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [shown, setShown] = useState(false);
  const [rows, setRows] = useState<(Omit<OrganisationTaxRate, "rateBps"> & { percent: string })[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const show = (rates: OrganisationTaxRate[]) =>
    setRows(
      rates.map((r) => ({ country: r.country, kind: r.kind, note: r.note ?? "", percent: String(r.rateBps / 100) })),
    );
  useEffect(() => {
    api.paymentSettings(token).then(
      async (s) => {
        setShown(s.academyInvoices);
        if (s.academyInvoices) show((await api.organisationTaxRates(token)).rates);
      },
      (e) => setError(errorText(e)),
    );
    // errorText is recreated every render.
  }, [token, errorText]);
  if (!shown || !rows) return error ? <ErrorText error={error} /> : null;
  const change = (i: number, patch: Partial<(typeof rows)[number]>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const save = async () => {
    setError(null);
    setNotice(null);
    try {
      show(
        (
          await api.saveOrganisationTaxRates(token, {
            rates: rows.map((r) => ({
              country: r.country.trim() || "*",
              kind: r.kind,
              rateBps: bps(r.percent),
              note: r.note?.trim() || null,
            })),
          })
        ).rates,
      );
      setNotice(t("ownProviders.tax.saved"));
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Card className="space-y-3" data-testid="own-tax-rates">
      <div>
        <h2 className="font-semibold">{t("ownProviders.tax.title")}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("ownProviders.tax.about")}</p>
      </div>
      {rows.length === 0 && <p className="text-sm text-slate-500">{t("ownProviders.tax.none")}</p>}
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[6rem_10rem_6rem_1fr_auto] sm:items-end">
            <Field label={t("ownProviders.tax.country")}>
              <Input
                maxLength={2}
                value={r.country}
                onChange={(e) => change(i, { country: e.target.value.toUpperCase() })}
              />
            </Field>
            <Field label={t("ownProviders.tax.kind")}>
              <Select
                value={r.kind}
                onChange={(e) => change(i, { kind: e.target.value as OrganisationTaxRate["kind"] })}
              >
                {organisationTaxKinds.map((k) => (
                  <option key={k} value={k}>
                    {t(`ownProviders.tax.kinds.${k === "*" ? "any" : k}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("ownProviders.tax.rate")}>
              <Input inputMode="decimal" value={r.percent} onChange={(e) => change(i, { percent: e.target.value })} />
            </Field>
            <Field label={t("ownProviders.tax.note")}>
              <Input maxLength={300} value={r.note ?? ""} onChange={(e) => change(i, { note: e.target.value })} />
            </Field>
            <Button variant="ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              {t("ownProviders.tax.remove")}
            </Button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={() => setRows([...rows, { country: "*", kind: "*", note: "", percent: "0" }])}
        >
          {t("ownProviders.tax.add")}
        </Button>
        <Button onClick={save}>{t("ownProviders.tax.save")}</Button>
      </div>
      {notice && (
        <p className="text-sm text-teal-700 dark:text-teal-300" role="status">
          {notice}
        </p>
      )}
      <ErrorText error={error} />
    </Card>
  );
}
