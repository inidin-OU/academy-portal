"use client";

import { useState, type FormEvent } from "react";
import type { PaymentOptions } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, ErrorText, Field, Input } from "@/components/ui";

/**
 * Klarna on a marketplace purchase (ADR 0205). Where the provider shows it on its own page
 * (Stripe, Adyen, Viva) only a note; where it needs the payer from Academy (Mollie, Mangopay) a
 * form for name and billing address, passed on to the provider and not kept, then off to Klarna.
 */
export function PayWithKlarna({
  token,
  kind,
  id,
  options,
  voucher,
  invite,
  waiver,
  waiverAcknowledged,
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
  /** Starts with the form and its order button shown, not the link that opens it. */
  startOpen?: boolean;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [open, setOpen] = useState(startOpen);
  const [form, setForm] = useState({
    givenName: "",
    familyName: "",
    line1: "",
    line2: "",
    postalCode: "",
    city: "",
    country: "DE",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!options?.klarna) return null;
  if (!options.klarna.address)
    return (
      <p className="text-xs text-slate-500" data-testid="klarna-note">
        {t("klarna.onPage")}
      </p>
    );
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const klarna = {
        givenName: form.givenName,
        familyName: form.familyName,
        line1: form.line1,
        postalCode: form.postalCode,
        city: form.city,
        country: form.country,
        ...(form.line2.trim() ? { line2: form.line2.trim() } : {}),
      };
      const { checkoutUrl } = await api.klarnaCheckout(token, kind, id, {
        klarna,
        ...(voucher?.trim() ? { voucher: voucher.trim() } : {}),
        ...(invite ? { invite } : {}),
        ...(waiver ? { waiver } : {}),
        ...(waiverAcknowledged ? { waiverAcknowledged } : {}),
      });
      window.location.assign(checkoutUrl);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        className="text-sm text-brand-600 hover:underline"
        onClick={() => setOpen(true)}
        data-testid="pay-with-klarna"
      >
        {t("klarna.choose")}
      </button>
    );
  }
  return (
    <form
      onSubmit={submit}
      className="grid gap-3 rounded-lg border border-slate-200 p-3 text-left sm:grid-cols-2 dark:border-slate-700"
    >
      <p className="text-sm text-slate-600 sm:col-span-2 dark:text-slate-300">{t("klarna.hint")}</p>
      <Field label={t("klarna.givenName")}>
        <Input required minLength={2} value={form.givenName} onChange={set("givenName")} autoComplete="given-name" />
      </Field>
      <Field label={t("klarna.familyName")}>
        <Input required minLength={2} value={form.familyName} onChange={set("familyName")} autoComplete="family-name" />
      </Field>
      <Field label={t("klarna.street")}>
        <Input required value={form.line1} onChange={set("line1")} autoComplete="address-line1" />
      </Field>
      <Field label={t("klarna.street2")}>
        <Input value={form.line2} onChange={set("line2")} autoComplete="address-line2" />
      </Field>
      <Field label={t("klarna.postalCode")}>
        <Input required value={form.postalCode} onChange={set("postalCode")} autoComplete="postal-code" />
      </Field>
      <Field label={t("klarna.city")}>
        <Input required value={form.city} onChange={set("city")} autoComplete="address-level2" />
      </Field>
      <Field label={t("klarna.country")}>
        <Input
          required
          value={form.country}
          onChange={(e) => setForm((f) => ({ ...f, country: e.target.value.toUpperCase().slice(0, 2) }))}
          autoComplete="country"
        />
      </Field>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={busy || waiver === false || waiverAcknowledged === false}>
          {t("klarna.pay")}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          {t("klarna.cancel")}
        </Button>
        <ErrorText error={error} />
      </div>
    </form>
  );
}
