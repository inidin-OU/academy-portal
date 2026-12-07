"use client";

import { useState } from "react";
import type { OwnAdyenView } from "@academy/contracts";
import { Field, Input } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { Explain } from "@/components/steps";
import { SecretField } from "@/components/payments/own-viva-dialog";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const EMPTY = { live: false, livePrefix: "", merchantAccount: "", apiKey: "", hmacKey: "" };

/**
 * Sales → Payments → Payment methods → Adyen (your own account) → “Enter credentials” / “Change
 * credentials”: merchant account, Checkout API key and the webhook's HMAC key in a window (no forms
 * in the page). Same fields and texts as before; Academy checks the key on save.
 */
export function OwnAdyenDialog({
  open,
  token,
  onClose,
  onSaved,
}: {
  open: boolean;
  token: string;
  onClose: () => void;
  onSaved: (v: OwnAdyenView) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const dirty = Object.entries(form).some(([k, v]) => v !== EMPTY[k as keyof typeof EMPTY]);
  const set = (k: "merchantAccount" | "apiKey" | "hmacKey" | "livePrefix") => (v: string) =>
    setForm((f) => ({ ...f, [k]: v }));
  const close = () => {
    setForm(EMPTY);
    setError(null);
    onClose();
  };
  const save = async () => {
    setError(null);
    const body = {
      live: form.live,
      livePrefix: form.live ? form.livePrefix.trim() : null,
      merchantAccount: form.merchantAccount,
      apiKey: form.apiKey,
      hmacKey: form.hmacKey,
    };
    try {
      onSaved(await api.saveOwnAdyen(token, body));
      setForm(EMPTY);
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  };

  return (
    <FormDialog
      open={open}
      onClose={close}
      title={t("adyen.own.title")}
      onSubmit={save}
      submitLabel={t("adyen.own.save")}
      error={error}
      dirty={dirty}
      testId="own-adyen-form"
    >
      <Explain text={t("adyen.own.credentialsHint")} />
      <SecretField
        label={t("adyen.own.merchantAccount")}
        value={form.merchantAccount}
        onChange={set("merchantAccount")}
      />
      <SecretField label={t("adyen.own.apiKey")} value={form.apiKey} onChange={set("apiKey")} secret />
      <SecretField label={t("adyen.own.hmacKey")} value={form.hmacKey} onChange={set("hmacKey")} secret />
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={form.live}
          onChange={(e) => setForm((f) => ({ ...f, live: e.target.checked }))}
        />
        <span>{t("adyen.own.useLive")}</span>
      </label>
      {form.live && (
        <Field label={t("adyen.own.livePrefix")} hint={t("adyen.own.livePrefixHint")}>
          <Input
            autoComplete="off"
            spellCheck={false}
            value={form.livePrefix}
            onChange={(e) => set("livePrefix")(e.target.value)}
            required
          />
        </Field>
      )}
    </FormDialog>
  );
}
