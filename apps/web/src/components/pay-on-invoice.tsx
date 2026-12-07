"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { InvoiceBooking, PaymentOptions, PaymentSettingsView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { VatNote } from "@/components/vat-note";

/** How the signed-in person can pay this organisation; null until known or without a session there. */
export function usePaymentOptions(token: string | null | undefined): PaymentOptions | null {
  const [options, setOptions] = useState<PaymentOptions | null>(null);
  useEffect(() => {
    if (!token) return;
    api.paymentOptions(token).then(setOptions, () => setOptions(null));
  }, [token]);
  return options;
}

/**
 * Payment on invoice (ADR 0023): book now with the billing address, pay by transfer within the
 * organisation's days. Folded away until chosen; shows the outcome and the invoice afterwards.
 */
export function PayOnInvoice({
  token,
  kind,
  id,
  options,
  voucher,
  invite,
  waiver,
  waiverAcknowledged,
  onAccess,
  startOpen = false,
}: {
  token: string;
  kind: "course" | "live" | "mentoring";
  id: string;
  options: PaymentOptions | null;
  voucher?: string;
  invite?: string | null;
  /** The buyer's waiver from the box above (ADR 0254): false while it is needed and not ticked; undefined when none is needed. */
  waiver?: boolean;
  /** With two boxes (ADR 0285): the acknowledgement that the right of withdrawal is lost, false while not ticked; undefined with one box. */
  waiverAcknowledged?: boolean;
  /** Called when what was booked can be used now. */
  onAccess?: () => void;
  /** Starts with the form and its order button shown, not the link that opens it. */
  startOpen?: boolean;
}) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [open, setOpen] = useState(startOpen);
  const [form, setForm] = useState({
    name: "",
    email: "",
    line1: "",
    line2: "",
    postalCode: "",
    city: "",
    country: "DE",
    vatId: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<InvoiceBooking | null>(null);
  if (!options?.invoice) return null;
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const billing = {
        name: form.name,
        line1: form.line1,
        postalCode: form.postalCode,
        city: form.city,
        country: form.country,
        ...(form.email.trim() ? { email: form.email.trim() } : {}),
        ...(form.line2.trim() ? { line2: form.line2.trim() } : {}),
        ...(form.vatId.trim() ? { vatId: form.vatId.trim() } : {}),
      };
      const result = await api.invoiceBooking(token, kind, id, {
        billing,
        ...(voucher?.trim() ? { voucher: voucher.trim() } : {}),
        ...(invite ? { invite } : {}),
        ...(waiver ? { waiver } : {}),
        ...(waiverAcknowledged ? { waiverAcknowledged } : {}),
      });
      setDone(result);
      if (result.access) onAccess?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div
        className="space-y-2 rounded-lg bg-teal-50 p-3 text-sm text-teal-800 dark:bg-emerald-950 dark:text-emerald-200"
        role="status"
      >
        <p>{done.dueAt ? t("vouchers.invoice.sent", { date: date(done.dueAt) }) : t("vouchers.invoice.free")}</p>
        <p>{t(done.access ? "vouchers.invoice.accessNow" : "vouchers.invoice.accessLater")}</p>
        {done.invoiceUrl && (
          <a href={done.invoiceUrl} target="_blank" rel="noreferrer" className="font-medium underline">
            {t("vouchers.invoice.open")}
          </a>
        )}
      </div>
    );
  }
  if (!open) {
    return (
      <button
        type="button"
        className="text-sm text-brand-600 hover:underline"
        onClick={() => setOpen(true)}
        data-testid="pay-on-invoice"
      >
        {t("vouchers.invoice.choose", { days: options.invoice.dueDays })}
      </button>
    );
  }
  return (
    <form
      onSubmit={submit}
      className="grid gap-3 rounded-lg border border-slate-200 p-3 text-left sm:grid-cols-2 dark:border-slate-700"
    >
      <p className="text-sm text-slate-600 sm:col-span-2 dark:text-slate-300">
        {t("vouchers.invoice.hint", { days: options.invoice.dueDays })}{" "}
        {t(
          options.invoice.access === "booking"
            ? "vouchers.invoice.accessOnBooking"
            : "vouchers.invoice.accessOnPayment",
        )}
      </p>
      <Field label={t("vouchers.invoice.name")}>
        <Input required value={form.name} onChange={set("name")} autoComplete="organization" />
      </Field>
      <Field label={t("vouchers.invoice.email")}>
        <Input type="email" value={form.email} onChange={set("email")} autoComplete="email" />
      </Field>
      <Field label={t("vouchers.invoice.street")}>
        <Input required value={form.line1} onChange={set("line1")} autoComplete="address-line1" />
      </Field>
      <Field label={t("vouchers.invoice.street2")}>
        <Input value={form.line2} onChange={set("line2")} autoComplete="address-line2" />
      </Field>
      <Field label={t("vouchers.invoice.postalCode")}>
        <Input required value={form.postalCode} onChange={set("postalCode")} autoComplete="postal-code" />
      </Field>
      <Field label={t("vouchers.invoice.city")}>
        <Input required value={form.city} onChange={set("city")} autoComplete="address-level2" />
      </Field>
      <Field label={t("vouchers.invoice.country")}>
        <Input
          required
          value={form.country}
          onChange={(e) => setForm((f) => ({ ...f, country: e.target.value.toUpperCase().slice(0, 2) }))}
          autoComplete="country"
        />
      </Field>
      <Field label={t("vouchers.invoice.vatId")}>
        <Input value={form.vatId} onChange={set("vatId")} />
      </Field>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={busy || waiver === false || waiverAcknowledged === false}>
          {t("vouchers.invoice.book")}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          {t("vouchers.invoice.cancel")}
        </Button>
        <ErrorText error={error} />
      </div>
      <VatNote vat={options.invoice.vat} className="text-xs text-slate-500 sm:col-span-2" />
    </form>
  );
}

/** Admin → Sales: payment on invoice, with the organisation's own Stripe account. */
export function InvoicePaymentSettings({
  token,
  settings,
  onSaved,
}: {
  token: string;
  settings: PaymentSettingsView;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const current = settings.invoicePayment;
  const [enabled, setEnabled] = useState(current.enabled);
  const [dueDays, setDueDays] = useState(String(current.dueDays));
  const [access, setAccess] = useState(current.access);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!current.available) return null;

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.saveInvoicePayment(token, { enabled, dueDays: Number(dueDays) || 14, access });
      setNotice(t("vouchers.invoice.saved"));
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">{t("vouchers.invoice.title")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t("vouchers.invoice.adminHint")}</p>
      </div>
      <form onSubmit={save} className="space-y-3 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          {t("vouchers.invoice.enable")}
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("vouchers.invoice.dueDays")}>
            <Input
              inputMode="numeric"
              value={dueDays}
              onChange={(e) => setDueDays(e.target.value.replace(/\D/g, ""))}
              disabled={!enabled}
            />
          </Field>
          <Field label={t("vouchers.invoice.access")}>
            <Select
              value={access}
              onChange={(e) => setAccess(e.target.value as "booking" | "payment")}
              disabled={!enabled}
            >
              <option value="payment">{t("vouchers.invoice.accessOnPayment")}</option>
              <option value="booking">{t("vouchers.invoice.accessOnBooking")}</option>
            </Select>
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy}>
            {t("admin.payments.save")}
          </Button>
          {notice && <span className="text-green-700 dark:text-green-400">{notice}</span>}
          <ErrorText error={error} />
        </div>
      </form>
    </Card>
  );
}

/** Loads the payment settings for InvoicePaymentSettings (Admin → Sales); `key` it to reload after the Stripe account changes. */
export function InvoicePaymentPanel({ token }: { token: string }) {
  const [settings, setSettings] = useState<PaymentSettingsView | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    api.paymentSettings(token).then(setSettings, () => setSettings(null));
  }, [token, version]);
  return settings ? (
    <InvoicePaymentSettings key={version} token={token} settings={settings} onSaved={() => setVersion((v) => v + 1)} />
  ) : null;
}
