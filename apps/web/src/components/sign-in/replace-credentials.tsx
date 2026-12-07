"use client";

import { useState } from "react";
import type { SsoConnectionView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Field, Input } from "@/components/ui";
import { FormDialog, useDialog } from "@/components/form-dialog";

/**
 * Admin → Sign-in → a connection: "Replace client ID or secret" opens a window with the client ID,
 * a new secret and its expiry date. Errors show in the window; on success it closes and the page
 * says "saved".
 */
export function ReplaceCredentials({
  token,
  connection: c,
  onChange,
  onSaved,
}: {
  token: string;
  connection: SsoConnectionView;
  onChange: (c: SsoConnectionView) => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const dialog = useDialog();
  const [clientId, setClientId] = useState(c.clientId);
  const [clientSecret, setClientSecret] = useState("");
  const [secretExpiresAt, setSecretExpiresAt] = useState(c.secretExpiresAt ?? "");
  const [error, setError] = useState<string | null>(null);

  const open = () => {
    setClientId(c.clientId);
    setClientSecret("");
    setSecretExpiresAt(c.secretExpiresAt ?? "");
    setError(null);
    dialog.show();
  };
  const save = async () => {
    setError(null);
    try {
      const { connection } = await api.sso.update(token, c.id, {
        ...(clientId && clientId !== c.clientId ? { clientId } : {}),
        ...(clientSecret ? { clientSecret } : {}),
        secretExpiresAt: secretExpiresAt || null,
      });
      onChange(connection);
      onSaved();
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };
  const dirty = clientId !== c.clientId || !!clientSecret || secretExpiresAt !== (c.secretExpiresAt ?? "");

  return (
    <>
      <Button variant="ghost" className="px-2 py-1" onClick={open} data-testid="sso-replace-credentials">
        {t("admin.signIn.replaceCredentials")}
      </Button>
      <FormDialog
        {...dialog.props}
        title={t("admin.signIn.replaceCredentials")}
        intro={c.name}
        onSubmit={save}
        error={error}
        dirty={dirty}
        testId="sso-credentials-dialog"
      >
        <Field label={t("admin.signIn.clientId")}>
          <Input value={clientId} onChange={(e) => setClientId(e.target.value)} />
        </Field>
        <Field label={t("admin.signIn.newSecret")}>
          <Input
            type="password"
            autoComplete="off"
            value={clientSecret}
            onChange={(e) => setClientSecret(e.target.value)}
          />
        </Field>
        <Field label={t("admin.signIn.secretExpiresAt")}>
          <Input type="date" value={secretExpiresAt} onChange={(e) => setSecretExpiresAt(e.target.value)} />
        </Field>
        <p className="text-xs text-slate-500">{t("admin.signIn.retestHint")}</p>
      </FormDialog>
    </>
  );
}
