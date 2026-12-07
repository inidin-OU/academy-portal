"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import type { AccountInfo, TotpSetup } from "@academy/contracts";
import { Badge, Button, ErrorText, Field, Input } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Steps } from "@/components/steps";
import { RowNotice, SettingRow } from "@/components/account/setting-row";

/** A six-digit code (or recovery code) field, as used to confirm changes. */
export function CodeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Input
      required
      value={value}
      onChange={(e) => onChange(e.target.value)}
      autoComplete="one-time-code"
      maxLength={20}
      placeholder="123456"
      className="max-w-48 font-mono tracking-widest"
    />
  );
}

/** Shows recovery codes once, with ways to keep them. */
function RecoveryCodeList({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const { t } = useI18n();
  const text = codes.join("\n");
  const download = () => {
    const url = URL.createObjectURL(new Blob([`${text}\n`], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "academy-recovery-codes.txt" });
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div
      className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950"
      data-testid="recovery-codes"
    >
      <p className="text-sm font-medium text-amber-900 dark:text-amber-200">{t("account.twoFactor.saveCodes")}</p>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-sm">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => void navigator.clipboard?.writeText(text)}>
          {t("account.twoFactor.copy")}
        </Button>
        <Button variant="secondary" onClick={download}>
          {t("account.twoFactor.download")}
        </Button>
        <Button onClick={onDone}>{t("account.twoFactor.saved")}</Button>
      </div>
    </div>
  );
}

/** The QR code and the key to type in, for the authenticator app. */
function SetupKey({ setup }: { setup: TotpSetup }) {
  const { t } = useI18n();
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    void QRCode.toDataURL(setup.uri, { margin: 1, width: 200 }).then(setQr, () => setQr(null));
  }, [setup]);
  return (
    <div className="flex flex-wrap items-center gap-4">
      {qr && (
        <img src={qr} alt={t("account.twoFactor.qrAlt")} width={200} height={200} className="rounded-lg bg-white p-2" />
      )}
      <div className="min-w-0 space-y-1 text-sm">
        <p className="text-slate-500">{t("account.twoFactor.manual")}</p>
        <code
          className="block break-all rounded bg-slate-100 px-2 py-1 font-mono text-xs dark:bg-slate-800"
          data-testid="totp-secret"
        >
          {setup.secret.replace(/(.{4})/g, "$1 ").trim()}
        </code>
      </div>
    </div>
  );
}

type Mode = "setup" | "disable" | "codes";

/**
 * My account → Security: two-step sign-in with an authenticator app (Google Authenticator,
 * Microsoft Authenticator, 1Password …) as one row. Setting it up opens a window with numbered
 * steps, the QR code and the code; turning it off and new recovery codes each ask for the current
 * code in a window. New recovery codes show once, in the same window.
 */
export function TwoFactorRow({ account, token, reload }: { account: AccountInfo; token: string; reload: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [mode, setMode] = useState<Mode | null>(null);
  const [setup, setSetup] = useState<TotpSetup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const on = account.twoFactor.totp;

  async function act(fn: () => Promise<string | void>): Promise<boolean> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const msg = await fn();
      if (msg) setNotice(msg);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const close = () => {
    setMode(null);
    setSetup(null);
    setCodes(null);
    setCode("");
    setError(null);
  };
  const open = (m: Mode) => {
    setCode("");
    setCodes(null);
    setError(null);
    setNotice(null);
    setMode(m);
  };
  const startSetup = () =>
    void act(async () => {
      setSetup(await api.startTwoFactor(token));
      setCode("");
      setCodes(null);
      setMode("setup");
    });
  // Each keeps the window open: the recovery codes show in it, or it closes on its own.
  const enable = async () => {
    await act(async () => {
      setCodes((await api.enableTwoFactor(token, code.trim())).recoveryCodes);
      setCode("");
      reload();
      return t("account.twoFactor.enabled");
    });
    return false;
  };
  const renew = async () => {
    await act(async () => {
      setCodes((await api.renewRecoveryCodes(token, code.trim())).recoveryCodes);
      setCode("");
      reload();
    });
    return false;
  };
  const disable = async () => {
    const ok = await act(async () => {
      await api.disableTwoFactor(token, code.trim());
      setCode("");
      reload();
      return t("account.twoFactor.disabled");
    });
    if (ok) close();
    return false;
  };
  const codeField = (
    <Field label={t("account.twoFactor.confirmCode")} hint={t("account.twoFactor.confirmCodeHint")}>
      <CodeInput value={code} onChange={setCode} />
    </Field>
  );
  const showCodes = codes && <RecoveryCodeList codes={codes} onDone={close} />;

  return (
    <div id="two-factor" className="scroll-mt-20">
      <SettingRow
        label={t("account.twoFactor.title")}
        value={
          <>
            {on ? <Badge tone="green">{t("account.twoFactor.on")}</Badge> : <Badge>{t("account.twoFactor.off")}</Badge>}
            {on && (
              <span className="ml-2">
                {t("account.twoFactor.codesLeft", { count: account.twoFactor.recoveryCodesLeft })}
              </span>
            )}
            <span className="mt-0.5 block text-xs text-slate-500">{t("account.twoFactor.hint")}</span>
          </>
        }
        action={
          on ? (
            <>
              <Button variant="secondary" onClick={() => open("codes")}>
                {t("account.twoFactor.newCodes")}
              </Button>
              <Button variant="ghost" onClick={() => open("disable")}>
                {t("account.twoFactor.turnOff")}
              </Button>
            </>
          ) : (
            <Button variant="secondary" disabled={busy} onClick={startSetup}>
              {t("account.twoFactor.setUp")}
            </Button>
          )
        }
      />
      {notice && !mode && <RowNotice>{notice}</RowNotice>}
      {!mode && <ErrorText error={error} />}

      <FormDialog
        open={mode === "setup" && !!setup}
        onClose={close}
        size="lg"
        title={t("account.twoFactor.setUp")}
        onSubmit={codes ? undefined : enable}
        submitLabel={t("account.twoFactor.turnOn")}
        submitDisabled={!code.trim()}
        busy={busy}
        error={error}
        dirty={!!codes}
        testId="two-factor-setup"
      >
        {showCodes || (
          <Steps
            steps={[
              { text: t("account.twoFactor.step1") },
              { text: t("account.twoFactor.step2"), extra: setup && <SetupKey setup={setup} /> },
              {
                text: t("account.twoFactor.step3"),
                extra: (
                  <Field label={t("account.twoFactor.code")}>
                    <CodeInput value={code} onChange={setCode} />
                  </Field>
                ),
              },
            ]}
          />
        )}
      </FormDialog>

      <FormDialog
        open={mode === "disable" || mode === "codes"}
        onClose={close}
        title={mode === "disable" ? t("account.twoFactor.turnOff") : t("account.twoFactor.newCodes")}
        intro={t("account.twoFactor.codesLeft", { count: account.twoFactor.recoveryCodesLeft })}
        onSubmit={codes ? undefined : mode === "disable" ? disable : renew}
        submitLabel={mode === "disable" ? t("account.twoFactor.turnOff") : t("account.twoFactor.newCodes")}
        danger={mode === "disable"}
        submitDisabled={!code.trim()}
        busy={busy}
        error={error}
        dirty={!!codes}
      >
        {showCodes || codeField}
      </FormDialog>
    </div>
  );
}
