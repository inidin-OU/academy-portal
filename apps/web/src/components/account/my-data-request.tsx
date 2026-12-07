"use client";

import { useState } from "react";
import { DATA_REQUEST_KINDS, type DataRequestKind } from "@academy/contracts";
import { Button, Field, Select, Textarea } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { api } from "@/lib/api";
import { useGlobalPrivacyControl } from "@/lib/gpc";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * My account → My data: a data request (GDPR Art. 15–21) under the person's own account (ADR 0249).
 * Name and address are the account's; signed in, nothing needs confirming by mail. The part shows
 * what the request is for and a button; the form opens in a window with its texts and fields in
 * the same order, and the receipt shows in the part afterwards.
 */
export function MyDataRequest({
  token,
  name,
  email,
  onSent,
}: {
  token: string;
  name: string;
  email: string;
  onSent?: (id: string) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const gpc = useGlobalPrivacyControl();
  const [kind, setKind] = useState<DataRequestKind>(gpc ? "optOut" : "access");
  const [details, setDetails] = useState("");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  async function submit() {
    setError(null);
    try {
      const id = (await api.requestMyData(token, { kind, details })).id;
      setSent(id);
      onSent?.(id);
      setDetails("");
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  }
  const start = () => {
    setError(null);
    setSent(null);
    setOpen(true);
  };
  const gpcNote = gpc && (
    <p className="rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-900 dark:bg-teal-950 dark:text-teal-100">
      {t("contact.gpc.detected")}
    </p>
  );

  return (
    <div className="space-y-3" data-testid="my-data-request">
      <p className="text-sm text-slate-500">{t("contact.account.hint", { email })}</p>
      {gpcNote}
      {sent ? (
        <div role="status" className="space-y-3">
          <p className="text-sm">{t("contact.account.sent", { id: sent })}</p>
          <Button variant="secondary" onClick={start}>
            {t("contact.account.another")}
          </Button>
        </div>
      ) : (
        <Button variant="secondary" onClick={start}>
          {t("contact.account.title")}
        </Button>
      )}
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title={t("contact.account.title")}
        intro={t("contact.account.hint", { email })}
        onSubmit={submit}
        submitLabel={t("contact.dataRequest.submit")}
        error={error}
        dirty={!!details.trim()}
      >
        {gpcNote}
        <p className="text-sm text-slate-600 dark:text-slate-300">{t("contact.account.requestFor", { name, email })}</p>
        <Field label={t("contact.dataRequest.kind")}>
          <Select value={kind} onChange={(e) => setKind(e.target.value as DataRequestKind)}>
            {DATA_REQUEST_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`contact.dataRequest.kinds.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("contact.dataRequest.details", { optional: t("contact.form.optional") })}>
          <Textarea
            rows={3}
            maxLength={5000}
            value={details}
            placeholder={t("contact.dataRequest.detailsHint")}
            onChange={(e) => setDetails(e.target.value)}
          />
        </Field>
      </FormDialog>
    </div>
  );
}
