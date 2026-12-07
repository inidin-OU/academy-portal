"use client";

import { useState } from "react";
import type { PaymentSettingsView } from "@academy/contracts";
import { Field, Input, Textarea } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { Steps } from "@/components/steps";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** The webhook steps in Stripe's dashboard, with the address and the events to pick. */
function StripeSteps({ settings }: { settings: PaymentSettingsView }) {
  const { t } = useI18n();
  return (
    <Steps
      steps={[
        { text: t("admin.payments.step1") },
        {
          text: t("admin.payments.step2"),
          values: [settings.webhookUrl],
          extra: (
            <ul className="flex flex-wrap gap-1.5" aria-label={t("admin.payments.events")}>
              {settings.webhookEvents.map((ev) => (
                <li key={ev}>
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs dark:bg-slate-800">{ev}</code>
                </li>
              ))}
            </ul>
          ),
        },
        { text: t("admin.payments.step3") },
      ]}
    />
  );
}

/** A switch with its explanation under it. */
function Check({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-1"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {label}
        <span className="block text-xs text-slate-500">{hint}</span>
      </span>
    </label>
  );
}

/**
 * Sales → Payments → Payment methods → “Connect Stripe” / “Change keys and tax settings”: the
 * dashboard steps, the two keys and the VAT and invoice options of the organisation's own Stripe
 * account, in a window (no forms in the page). Same fields, texts and order as before.
 */
export function StripeKeysDialog({
  open,
  token,
  settings,
  onClose,
  onSaved,
}: {
  open: boolean;
  token: string;
  settings: PaymentSettingsView;
  onClose: () => void;
  /** Saved: with the notice to show on the page. */
  onSaved: (notice: string) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const own = !!settings.account;
  const [secretKey, setSecretKey] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [automaticTax, setAutomaticTax] = useState(settings.automaticTax);
  const [smallBusiness, setSmallBusiness] = useState(settings.smallBusiness);
  const [invoiceNote, setInvoiceNote] = useState(settings.invoiceNote ?? "");
  const [vatNote, setVatNote] = useState(settings.vatNote ?? "");
  const [error, setError] = useState<string | null>(null);
  const keysEntered = secretKey.trim() !== "" || webhookSecret.trim() !== "";
  const dirty =
    keysEntered ||
    automaticTax !== settings.automaticTax ||
    smallBusiness !== settings.smallBusiness ||
    invoiceNote !== (settings.invoiceNote ?? "") ||
    vatNote !== (settings.vatNote ?? "");

  const save = async () => {
    setError(null);
    try {
      await api.savePaymentSettings(token, {
        ...(keysEntered ? { secretKey: secretKey.trim(), webhookSecret: webhookSecret.trim() } : {}),
        automaticTax: automaticTax && !smallBusiness,
        smallBusiness,
        invoiceNote: invoiceNote.trim() || null,
        // The reason under every price (ADR 0287), only while no VAT is charged; otherwise it stays as it is.
        ...(smallBusiness ? { vatNote: vatNote.trim() || null } : {}),
        invoices: true,
      });
      setSecretKey("");
      setWebhookSecret("");
      onSaved(keysEntered ? t("admin.payments.saved") : t("admin.payments.savedOptions"));
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  };

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t("admin.payments.title")}
      onSubmit={save}
      submitLabel={own ? t("admin.payments.save") : t("admin.payments.connect")}
      error={error}
      dirty={dirty}
      testId="payment-keys-form"
    >
      <StripeSteps settings={settings} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("admin.payments.secretKey")} hint={own ? t("admin.payments.secretKeyKeep") : undefined}>
          <Input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={secretKey}
            onChange={(e) => setSecretKey(e.target.value)}
            placeholder={t("admin.payments.secretKeyPlaceholder")}
            required={!own}
          />
        </Field>
        <Field label={t("admin.payments.webhookSecret")}>
          <Input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={webhookSecret}
            onChange={(e) => setWebhookSecret(e.target.value)}
            placeholder={t("admin.payments.webhookSecretPlaceholder")}
            required={!own || secretKey.trim() !== ""}
          />
        </Field>
      </div>
      <div className="space-y-2 text-sm">
        <Check
          label={t("admin.payments.smallBusiness")}
          hint={t("admin.payments.smallBusinessHint")}
          checked={smallBusiness}
          onChange={setSmallBusiness}
        />
        {smallBusiness && (
          <Field label={t("admin.payments.vatNote")} hint={t("admin.payments.vatNoteHint")}>
            <Input
              maxLength={300}
              value={vatNote}
              onChange={(e) => setVatNote(e.target.value)}
              placeholder={t("admin.payments.vatNotePlaceholder")}
            />
          </Field>
        )}
        <Check
          label={t("admin.payments.automaticTax")}
          hint={t("admin.payments.automaticTaxHint")}
          checked={automaticTax && !smallBusiness}
          disabled={smallBusiness}
          onChange={setAutomaticTax}
        />
        <Field label={t("admin.payments.invoiceNote")} hint={t("admin.payments.invoiceNoteHint")}>
          <Textarea
            rows={2}
            maxLength={500}
            value={invoiceNote}
            onChange={(e) => setInvoiceNote(e.target.value)}
            placeholder={t("admin.payments.invoiceNotePlaceholder")}
          />
        </Field>
        {/* Every paid offer gets an invoice from your Stripe, with the buyer's address and VAT ID (ADR 0023). */}
        <p className="text-xs text-slate-500">{t("admin.payments.invoices")}</p>
      </div>
      <p className="text-xs text-slate-500">{t("admin.payments.testCard")}</p>
    </FormDialog>
  );
}
