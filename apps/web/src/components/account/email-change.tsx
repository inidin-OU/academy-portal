"use client";

import { useState } from "react";
import type { AccountInfo } from "@academy/contracts";
import { PasswordInput } from "@/components/auth-card";
import { Button, ErrorText, Field, Input } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { confirmWithPasskey, passkeyCancelled, passkeysSupported } from "@/lib/passkeys";
import { useErrorText } from "@/lib/use-error-text";
import { RowNotice, SettingRow } from "@/components/account/setting-row";

const BLANK = { email: "", password: "", code: "" };

/**
 * My account → Sign-in & security: changing one's own email address (ADR 0304), as a row with the
 * address and "Change" opening the form in a window. Platform accounts only; the new address counts
 * once its link is opened, signed in to this account. Organisations' own accounts see who changes it.
 */
export function EmailChange({ token, account, reload }: { token: string; account: AccountInfo; reload: () => void }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [form, setForm] = useState(BLANK);
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const change = account.emailChange;
  const hasPasskey = account.passkeys.length > 0 && passkeysSupported();

  async function run(fn: () => Promise<string>): Promise<boolean> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await fn());
      reload();
      return true;
    } catch (err) {
      if (!passkeyCancelled(err)) setError(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const email = form.email.trim();
  const submit = () =>
    run(async () => {
      await api.requestEmailChange(token, {
        email,
        ...(account.hasPassword ? { password: form.password } : {}),
        ...(account.twoFactor.totp && form.code ? { code: form.code } : {}),
      });
      setForm(BLANK);
      return t("account.emailChange.sent", { email: email.toLowerCase() });
    });
  const withPasskey = async () => {
    const ok = await run(async () => {
      const passkey = await confirmWithPasskey(token);
      await api.requestEmailChange(token, { email, passkey });
      setForm(BLANK);
      return t("account.emailChange.sent", { email: email.toLowerCase() });
    });
    if (ok) setOpen(false);
  };
  const reason = !change.allowed
    ? t(
        change.reason === "company_sign_in"
          ? "account.emailChange.companySignIn"
          : change.reason === "no_account"
            ? "account.emailChange.noAccount"
            : "account.emailChange.organisationManaged",
      )
    : null;

  return (
    <div data-testid="email-change">
      <SettingRow
        id="email"
        label={t("account.emailChange.title")}
        value={
          <>
            <span className="block">{account.user.email}</span>
            {reason && <span className="mt-0.5 block text-xs text-slate-500">{reason}</span>}
            {change.allowed && change.pending && (
              <span className="mt-0.5 block text-xs text-amber-800 dark:text-amber-200">
                {t("account.emailChange.pending", {
                  email: change.pending.email,
                  until: dateTime(change.pending.expiresAt),
                })}
              </span>
            )}
          </>
        }
        action={
          change.allowed && (
            <>
              {change.pending && (
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => (await api.cancelEmailChange(token), t("account.emailChange.cancelled")))
                  }
                >
                  {t("account.emailChange.cancel")}
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  setOpen(true);
                }}
              >
                {t("account.emailChange.change")}
              </Button>
            </>
          )
        }
      />
      {notice && <RowNotice>{notice}</RowNotice>}
      {!open && <ErrorText error={error} />}
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title={t("account.emailChange.title")}
        intro={t("account.emailChange.hint")}
        onSubmit={submit}
        submitLabel={t("account.emailChange.submit")}
        submitDisabled={busy || !email || (account.hasPassword && !form.password)}
        busy={busy}
        error={error}
        dirty={!!email}
        extra={
          hasPasskey && (
            <Button type="button" variant="ghost" disabled={busy || !email} onClick={() => void withPasskey()}>
              {t("account.emailChange.withPasskey")}
            </Button>
          )
        }
      >
        <p className="text-sm">{t("account.emailChange.current", { email: account.user.email })}</p>
        <Field label={t("account.emailChange.newEmail")}>
          <Input
            type="email"
            required
            maxLength={254}
            autoComplete="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </Field>
        {account.hasPassword ? (
          <Field label={t("account.emailChange.password")}>
            <PasswordInput
              required={!hasPasskey}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              autoComplete="current-password"
            />
          </Field>
        ) : (
          <p className="text-xs text-slate-500">{t("account.emailChange.recentSignIn")}</p>
        )}
        {account.twoFactor.totp && (
          <Field label={t("account.emailChange.code")}>
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
            />
          </Field>
        )}
        <p className="text-xs text-slate-500">{t("account.emailChange.afterChange")}</p>
      </FormDialog>
    </div>
  );
}
