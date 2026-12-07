"use client";

import { useState } from "react";
import type { OwnVivaView } from "@academy/contracts";
import { Field, Input } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { Explain } from "@/components/steps";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const EMPTY = { live: true, merchantId: "", apiKey: "", clientId: "", clientSecret: "" };

/** One credential: never filled in by the browser, never spell-checked. */
export function SecretField({
  label,
  value,
  onChange,
  secret,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  secret?: boolean;
}) {
  return (
    <Field label={label}>
      <Input
        type={secret ? "password" : undefined}
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
      />
    </Field>
  );
}

/**
 * Sales → Payments → Payment methods → Viva (your own account) → “Enter credentials” / “Change
 * credentials”: the account's credentials in a window (no forms in the page). Same
 * fields and texts as before; Academy checks them with Viva when they are saved.
 */
export function OwnVivaDialog({
  open,
  token,
  onClose,
  onSaved,
}: {
  open: boolean;
  token: string;
  onClose: () => void;
  onSaved: (v: OwnVivaView) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const dirty = Object.entries(form).some(([k, v]) => v !== EMPTY[k as keyof typeof EMPTY]);
  const close = () => {
    setForm(EMPTY);
    setError(null);
    onClose();
  };
  const save = async () => {
    setError(null);
    try {
      onSaved(await api.saveOwnViva(token, form));
      setForm(EMPTY);
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  };
  const field = (k: "merchantId" | "apiKey" | "clientId" | "clientSecret", secret?: boolean) => (
    <SecretField
      label={t(`viva.own.${k}`)}
      value={form[k]}
      onChange={(v) => setForm((f) => ({ ...f, [k]: v }))}
      secret={secret}
    />
  );

  return (
    <FormDialog
      open={open}
      onClose={close}
      title={t("viva.own.title")}
      onSubmit={save}
      submitLabel={t("viva.own.save")}
      error={error}
      dirty={dirty}
      testId="own-viva-form"
    >
      <Explain text={t("viva.own.credentialsHint")} />
      {field("merchantId")}
      {field("apiKey", true)}
      {field("clientId")}
      {field("clientSecret", true)}
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={!form.live}
          onChange={(e) => setForm((f) => ({ ...f, live: !e.target.checked }))}
        />
        <span>{t("viva.own.useDemo")}</span>
      </label>
    </FormDialog>
  );
}
