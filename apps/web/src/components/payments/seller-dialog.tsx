"use client";

import { useState } from "react";
import type { MarketplaceSellerView, SaveMarketplaceSeller } from "@academy/contracts";
import { Field, Input, Textarea } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

export type SellerPlain =
  | "legalName"
  | "addressLine1"
  | "addressLine2"
  | "postalCode"
  | "city"
  | "country"
  | "vatNumber"
  | "registrationNumber"
  | "vatNote";
export const SELLER_PLAIN: SellerPlain[] = [
  "legalName",
  "addressLine1",
  "addressLine2",
  "postalCode",
  "city",
  "country",
  "vatNumber",
  "registrationNumber",
];

const formOf = (s: MarketplaceSellerView) =>
  Object.fromEntries([...SELLER_PLAIN, "vatNote"].map((k) => [k, s[k as SellerPlain] ?? ""])) as Record<
    SellerPlain,
    string
  >;

/**
 * Sales → Payments → Marketplace → Seller data → “Edit seller data”: the same fields as before, in a
 * window (no forms in the page). Tax number and IBAN are only typed to replace them.
 */
export function SellerDialog({
  token,
  seller,
  onClose,
  onSaved,
}: {
  token: string;
  seller: MarketplaceSellerView;
  onClose: () => void;
  onSaved: (s: MarketplaceSellerView) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [form, setForm] = useState(() => formOf(seller));
  const [taxNumber, setTaxNumber] = useState("");
  const [iban, setIban] = useState("");
  const [chargesVat, setChargesVat] = useState(seller.chargesVat);
  const [error, setError] = useState<string | null>(null);
  const set = (k: SellerPlain, value: string) => setForm((f) => ({ ...f, [k]: value }));
  const start = formOf(seller);
  const dirty =
    SELLER_PLAIN.some((k) => form[k] !== start[k]) ||
    form.vatNote !== start.vatNote ||
    !!taxNumber ||
    !!iban ||
    chargesVat !== seller.chargesVat;

  const save = async () => {
    setError(null);
    const body: SaveMarketplaceSeller = Object.fromEntries(
      [...SELLER_PLAIN, "vatNote"].map((k) => [k, form[k as SellerPlain].trim() || null]),
    );
    if (taxNumber.trim()) body.taxNumber = taxNumber.trim();
    if (iban.trim()) body.iban = iban.trim();
    body.chargesVat = chargesVat;
    try {
      onSaved(await api.saveMarketplaceSeller(token, body));
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  };

  return (
    <FormDialog
      open
      onClose={onClose}
      size="lg"
      title={t("marketplaceSeller.title")}
      intro={t("marketplaceSeller.about")}
      onSubmit={save}
      submitLabel={t("marketplaceSeller.save")}
      error={error}
      dirty={dirty}
      testId="marketplace-seller-form"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {SELLER_PLAIN.map((k) => (
          <Field key={k} label={t(`marketplaceSeller.labels.${k}`)}>
            <Input value={form[k]} maxLength={k === "country" ? 2 : 200} onChange={(e) => set(k, e.target.value)} />
          </Field>
        ))}
        <Field
          label={t("marketplaceSeller.labels.taxNumber")}
          hint={seller.taxNumberHint ? t("marketplaceSeller.stored", { hint: seller.taxNumberHint }) : undefined}
        >
          <Input autoComplete="off" value={taxNumber} onChange={(e) => setTaxNumber(e.target.value)} />
        </Field>
        <Field
          label={t("marketplaceSeller.labels.iban")}
          hint={seller.ibanHint ? t("marketplaceSeller.stored", { hint: seller.ibanHint }) : undefined}
        >
          <Input autoComplete="off" spellCheck={false} value={iban} onChange={(e) => setIban(e.target.value)} />
        </Field>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            className="mt-1"
            checked={chargesVat}
            onChange={(e) => setChargesVat(e.target.checked)}
          />
          <span>
            {t("marketplaceSeller.chargesVat")}
            <span className="block text-xs text-slate-500">{t("marketplaceSeller.chargesVatHint")}</span>
          </span>
        </label>
        <div className="sm:col-span-2">
          <Field label={t("marketplaceSeller.labels.vatNote")} hint={t("marketplaceSeller.vatNoteHint")}>
            <Textarea rows={2} maxLength={500} value={form.vatNote} onChange={(e) => set("vatNote", e.target.value)} />
          </Field>
        </div>
      </div>
    </FormDialog>
  );
}
