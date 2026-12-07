"use client";

import { useState } from "react";
import { Button, Field, Input } from "@/components/ui";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * "Use your own key service" (bring your own key): the button and its window with the address and
 * the access token. Saving hands the new key over and closes; an error stays in the window.
 */
export function OwnKeyService({ token, onSaved }: { token: string; onSaved: (message: string) => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const dialog = useDialog();
  const [byok, setByok] = useState({ url: "", token: "" });
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    dialog.hide();
    setByok({ url: "", token: "" });
    setError(null);
  };
  return (
    <>
      <Button variant="secondary" onClick={() => dialog.show()} data-testid="byok-open">
        {t("admin.advanced.keys.byokTitle")}
      </Button>
      <FormDialog
        open={dialog.open}
        onClose={close}
        title={t("admin.advanced.keys.byokTitle")}
        submitLabel={t("admin.advanced.keys.byokSave")}
        error={error}
        dirty={!!(byok.url || byok.token)}
        testId="byok-dialog"
        onSubmit={async () => {
          setError(null);
          try {
            const { key } = await api.useExternalKey(token, byok.url, byok.token);
            onSaved(t("admin.advanced.keys.byokSaved", { version: key.version }));
            setByok({ url: "", token: "" });
          } catch (e) {
            setError(errorText(e));
            return false;
          }
        }}
      >
        <p className="text-sm text-slate-500">{t("admin.advanced.keys.byokHint")}</p>
        <Field label={t("admin.advanced.keys.byokUrl")}>
          <Input
            required
            type="url"
            value={byok.url}
            onChange={(e) => setByok((b) => ({ ...b, url: e.target.value }))}
            placeholder="https://kms.example.com"
          />
        </Field>
        <Field label={t("admin.advanced.keys.byokToken")}>
          <Input
            required
            minLength={16}
            type="password"
            value={byok.token}
            onChange={(e) => setByok((b) => ({ ...b, token: e.target.value }))}
          />
        </Field>
      </FormDialog>
    </>
  );
}
