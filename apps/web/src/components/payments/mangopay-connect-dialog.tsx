"use client";

import { useState } from "react";
import { mangopayLegalPersonTypes, type MangopayAccountView } from "@academy/contracts";
import { Field, Input, Select } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

type LegalPersonType = (typeof mangopayLegalPersonTypes)[number];

const EMPTY = {
  legalPersonType: "BUSINESS" as LegalPersonType,
  firstName: "",
  lastName: "",
  email: "",
  birthday: "",
  nationality: "",
  countryOfResidence: "",
};

/**
 * Sales → Payments → Marketplace → Mangopay → “Open the account at Mangopay”: the organisation's
 * kind and its legal representative, in a window (no forms in the page). Same fields,
 * texts and order as before; the representative's details go to Mangopay only.
 */
export function MangopayConnectDialog({
  open: shown,
  token,
  blocked,
  onClose,
  onResult,
}: {
  open: boolean;
  token: string;
  /** Seller data is still missing: the account can't be opened yet. */
  blocked: boolean;
  onClose: () => void;
  onResult: (r: { url: string | null; account: MangopayAccountView }) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));
  const dirty = Object.entries(form).some(([k, v]) => v !== EMPTY[k as keyof typeof EMPTY]);

  const open = async () => {
    setError(null);
    const { legalPersonType, ...representative } = form;
    try {
      onResult(await api.connectMarketplaceMangopay(token, { legalPersonType, representative }));
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  };

  return (
    <FormDialog
      open={shown}
      onClose={onClose}
      size="lg"
      title={t("mangopay.org.form.title")}
      intro={t("mangopay.org.form.intro")}
      onSubmit={open}
      submitLabel={t("mangopay.org.form.submit")}
      submitDisabled={blocked}
      error={error}
      dirty={dirty}
      testId="marketplace-mangopay-form"
    >
      <Field label={t("mangopay.org.form.type")}>
        <Select
          value={form.legalPersonType}
          onChange={(e) => setForm((f) => ({ ...f, legalPersonType: e.target.value as LegalPersonType }))}
        >
          {mangopayLegalPersonTypes.map((k) => (
            <option key={k} value={k}>
              {t(`mangopay.org.form.types.${k}`)}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("mangopay.org.form.firstName")}>
          <Input value={form.firstName} onChange={set("firstName")} autoComplete="given-name" required />
        </Field>
        <Field label={t("mangopay.org.form.lastName")}>
          <Input value={form.lastName} onChange={set("lastName")} autoComplete="family-name" required />
        </Field>
        <Field label={t("mangopay.org.form.email")}>
          <Input type="email" value={form.email} onChange={set("email")} autoComplete="email" required />
        </Field>
        <Field label={t("mangopay.org.form.birthday")}>
          <Input type="date" value={form.birthday} onChange={set("birthday")} required />
        </Field>
        <Field label={t("mangopay.org.form.nationality")}>
          <Input value={form.nationality} onChange={set("nationality")} maxLength={2} pattern="[A-Za-z]{2}" required />
        </Field>
        <Field label={t("mangopay.org.form.residence")}>
          <Input
            value={form.countryOfResidence}
            onChange={set("countryOfResidence")}
            maxLength={2}
            pattern="[A-Za-z]{2}"
            required
          />
        </Field>
      </div>
    </FormDialog>
  );
}
