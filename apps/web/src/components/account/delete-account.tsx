"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AccountInfo } from "@academy/contracts";
import { Notice, PasswordInput } from "@/components/auth-card";
import { Button, Field, Input } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { clearOfflineData } from "@/lib/offline";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";

/**
 * My account → Data: deleting the whole account, with every organisation in it. The part says what
 * happens (deactivated at once, deleted 48 hours later, revocable from the mail, what organisations
 * keep) and opens the form in a window: the same fields, the same typed word, the same confirmation.
 * `onScheduled` tells the fold's summary line the date.
 */
export function DeleteAccount({
  token,
  account,
  onScheduled,
}: {
  token: string;
  account: AccountInfo;
  onScheduled?: (deletesAt: string) => void;
}) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const { signOut } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({ password: "", code: "", confirm: "" });
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Deactivated at once, deleted 48 hours later: when, until the person leaves the page.
  const [deletesAt, setDeletesAt] = useState<string | null>(null);
  const word = t("account.delete.word");

  const submit = async () => {
    if (form.confirm.trim().toLowerCase() !== word.toLowerCase()) {
      setError(t("account.delete.typeWord", { word }));
      return false;
    }
    if (!(await askConfirm(t("account.delete.confirm")))) return false;
    setError(null);
    try {
      const res = await api.deleteAccount(token, {
        confirm: "delete",
        ...(account.hasPassword ? { password: form.password } : {}),
        ...(account.twoFactor.totp ? { code: form.code } : {}),
      });
      void clearOfflineData();
      setDeletesAt(res.deletesAt);
      onScheduled?.(res.deletesAt);
    } catch (err) {
      setError(errorText(err));
    }
    return false;
  };
  const leave = () => {
    signOut();
    router.replace("/login");
  };

  if (!account.deletion.allowed)
    return (
      <p className="text-sm text-slate-600 dark:text-slate-400" data-testid="delete-account">
        {t(
          account.deletion.reason === "company_account" ? "account.delete.companyAccount" : "account.delete.noAccount",
        )}
      </p>
    );
  return (
    <div className="space-y-3" data-testid="delete-account">
      <p className="text-sm text-slate-500">{t("account.delete.hint")}</p>
      {deletesAt ? (
        <div className="space-y-3">
          <Notice>{t("account.delete.scheduled", { date: date(deletesAt) })}</Notice>
          <Button onClick={leave}>{t("account.delete.leave")}</Button>
        </div>
      ) : (
        <Button
          variant="secondary"
          className="border-red-300 text-red-700 dark:border-red-800 dark:text-red-400"
          onClick={() => {
            setError(null);
            setOpen(true);
          }}
        >
          {t("account.delete.title")}
        </Button>
      )}
      <FormDialog
        open={open}
        // Once deactivated, closing the window is leaving: the account is signed out.
        onClose={deletesAt ? leave : () => setOpen(false)}
        title={t("account.delete.title")}
        intro={t("account.delete.hint")}
        onSubmit={deletesAt ? undefined : submit}
        submitLabel={t("account.delete.submit")}
        danger
        error={error}
        dirty={!deletesAt && !!(form.password || form.code || form.confirm)}
        footer={deletesAt ? <Button onClick={leave}>{t("account.delete.leave")}</Button> : undefined}
        testId="delete-account-dialog"
      >
        {deletesAt ? (
          <Notice>{t("account.delete.scheduled", { date: date(deletesAt) })}</Notice>
        ) : (
          <>
            {account.hasPassword ? (
              <Field label={t("account.delete.password")}>
                <PasswordInput
                  required
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  autoComplete="current-password"
                />
              </Field>
            ) : (
              <p className="text-xs text-slate-500">{t("account.delete.recentSignIn")}</p>
            )}
            {account.twoFactor.totp && (
              <Field label={t("account.delete.code")}>
                <Input
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                />
              </Field>
            )}
            <Field label={t("account.delete.typeWord", { word })}>
              <Input required value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
            </Field>
          </>
        )}
      </FormDialog>
    </div>
  );
}
