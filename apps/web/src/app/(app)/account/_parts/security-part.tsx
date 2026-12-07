"use client";
/**
 * The account page's security part and password window, without state (`page.tsx` holds it): password, e-mail,
 * two-step sign-in, passkeys, linked systems, connected accounts and signing out everywhere.
 */
import type { Dispatch, ReactNode, SetStateAction } from "react";
import type { AccountInfo, AuthMethods } from "@academy/contracts";
import type { useRouter } from "next/navigation";
import { LmsLinksFold } from "@/components/lms-links";
import { NewPasswordInput, PasswordInput, passwordAcceptable } from "@/components/auth-card";
import { Button, Card, Field } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { Folds } from "@/components/fold";
import { askConfirm } from "@/components/dialogs";
import { ROWS, SettingRow } from "@/components/account/setting-row";
import { EmailChange } from "@/components/account/email-change";
import { TwoFactorRow } from "@/components/account/two-factor";
import { PasskeysFold } from "@/components/account/passkeys";
import { ConnectedAccountsFold } from "@/components/account/connected-accounts";
import { api } from "@/lib/api";
import type { useI18n } from "@/lib/i18n";
import { clearOfflineData } from "@/lib/offline";

type T = ReturnType<typeof useI18n>["t"];

/** What the security part reads and the page's actions it calls. */
export type SecurityContext = {
  t: T;
  token: string;
  account: AccountInfo;
  methods: AuthMethods | null;
  load: () => void;
  open: (dialog: "password") => void;
  act: (key: string, fn: () => Promise<string | void>) => Promise<boolean>;
  signOut: () => void;
  router: ReturnType<typeof useRouter>;
};

/** The security part: each setting one row, the folds, and signing out on every device. */
export function securityElement(c: SecurityContext): ReactNode {
  const { t, account, token, load } = c;
  return (
    <div className="space-y-6">
      {/* Each setting one row; changing it opens a window. */}
      <Card className={ROWS}>
        <SettingRow
          label={t("account.password")}
          value={account.hasPassword ? t("account.passwordSet") : t("account.noPassword")}
          action={
            <Button variant="secondary" onClick={() => c.open("password")}>
              {account.hasPassword ? t("account.changePassword") : t("account.setPassword")}
            </Button>
          }
        />
        <EmailChange token={token} account={account} reload={load} />
        <TwoFactorRow account={account} token={token} reload={load} />
      </Card>
      <Folds>
        <PasskeysFold account={account} token={token} reload={load} />
        <LmsLinksFold token={token} />
        <ConnectedAccountsFold account={account} token={token} available={c.methods?.oauth ?? []} reload={load} />
      </Folds>
      <Card className={ROWS}>
        <SettingRow
          label={t("account.security")}
          value={t("account.signOutEverywhereHint")}
          action={
            <Button
              variant="secondary"
              onClick={async () =>
                (await askConfirm(t("account.signOutEverywhereConfirm"))) &&
                c.act("everywhere", async () => {
                  await api.signOutEverywhere(token);
                  void clearOfflineData();
                  c.signOut();
                  c.router.replace("/login");
                })
              }
            >
              {t("account.signOutEverywhere")}
            </Button>
          }
        />
      </Card>
    </div>
  );
}

/** The password as typed in its window: the current one (only with a password) and the new one. */
type Passwords = { current: string; next: string };

/** What the password window reads and calls. */
export type PasswordContext = {
  t: T;
  hasPassword: boolean;
  open: boolean;
  close: () => void;
  save: () => Promise<unknown>;
  pw: Passwords;
  setPw: Dispatch<SetStateAction<Passwords>>;
  error: string | null;
};

/** The window to set or change the password; the current one is asked only when there is one. */
export function passwordDialog(c: PasswordContext): ReactNode {
  const { t, hasPassword, pw, setPw } = c;
  return (
    <FormDialog
      open={c.open}
      onClose={c.close}
      title={hasPassword ? t("account.changePassword") : t("account.setPassword")}
      intro={hasPassword ? undefined : t("account.noPassword")}
      onSubmit={c.save}
      submitLabel={hasPassword ? t("account.changePassword") : t("account.setPassword")}
      submitDisabled={!passwordAcceptable(pw.next)}
      error={c.error}
      dirty={!!pw.next}
    >
      {hasPassword && (
        <Field label={t("account.currentPassword")}>
          <PasswordInput
            required
            value={pw.current}
            onChange={(e) => setPw((p) => ({ ...p, current: e.target.value }))}
            autoComplete="current-password"
          />
        </Field>
      )}
      <Field label={t("auth.newPassword")} hint={t("auth.passwordHint")}>
        <NewPasswordInput required value={pw.next} onChange={(e) => setPw((p) => ({ ...p, next: e.target.value }))} />
      </Field>
    </FormDialog>
  );
}
