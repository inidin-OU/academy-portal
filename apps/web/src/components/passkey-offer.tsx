"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Notice } from "@/components/auth-card";
import { Button, ErrorText, Field, Input } from "@/components/ui";
import { hasDuty } from "@academy/contracts";
import { api, ApiRequestError } from "@/lib/api";
import { tokenAccount, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import {
  addPasskey,
  declinePasskeyOffer,
  devicePasskeysSupported,
  passkeyAlreadyHere,
  passkeyCancelled,
  passkeyHere,
  passkeyOfferDeclined,
  rememberPasskeyHere,
} from "@/lib/passkeys";
import { useErrorText } from "@/lib/use-error-text";

/**
 * A passkey for the device the person just signed in on (ADR 0225): after signing in with a
 * password, an email link, a connected account or a passkey from the phone, the device offers one of
 * its own, so the next sign-in here needs neither the password nor the phone. Only for people who
 * already chose passkeys (one on another device), or administrators who must set up a second step.
 */
export function PasskeyOffer() {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const token = session?.token;
  const grant = session?.passkeyGrant;
  const account = session?.sessionAccount ?? (token ? tokenAccount(token) : null);
  const admin = !!session && hasDuty(session.user);
  const [state, setState] = useState<"hidden" | "offer" | "done" | "here">("hidden");
  const [required, setRequired] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setState("hidden");
    if (!token || !account || passkeyHere(account) || passkeyOfferDeclined(account)) return;
    let live = true;
    void (async () => {
      const [device, methods, info] = await Promise.all([
        devicePasskeysSupported(),
        api.authMethods().catch(() => null),
        api.account(token).catch(() => null),
      ]);
      if (!live || !device || methods?.passkeys === false || !info) return;
      // Nobody is pressed into passkeys: the offer follows one set up elsewhere, or a second step the administrator must have.
      const due =
        !info.passkeys.length && admin ? !!(await api.twoFactorRequired(token).catch(() => null))?.deadline : false;
      if (!live || (!info.passkeys.length && !due)) return;
      setRequired(due);
      // Without a grant from the sign-in, people with an authenticator app confirm with a code.
      setNeedsCode(info.twoFactor.totp && !grant);
      setState("offer");
    })();
    return () => {
      live = false;
    };
  }, [token, account, grant, admin]);

  if (state === "hidden" || !token || !account) return null;
  if (state !== "offer")
    return (
      <div className="mb-6" data-testid="passkey-offer-done">
        <Notice>{state === "done" ? t("account.passkeyOffer.done") : t("account.passkeyOffer.alreadyHere")}</Notice>
      </div>
    );

  const setUp = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await addPasskey(token, needsCode ? code.trim() : undefined, { device: true, ...(needsCode ? {} : { grant }) });
      setState("done");
    } catch (err) {
      if (passkeyAlreadyHere(err)) {
        rememberPasskeyHere(account);
        setState("here");
      } else if (err instanceof ApiRequestError && err.code === "wrong_code" && !needsCode) {
        // The grant ran out (ten minutes): a code it is.
        setNeedsCode(true);
      } else if (!passkeyCancelled(err)) setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const decline = (how: "later" | "never") => {
    declinePasskeyOffer(account, how);
    setState("hidden");
  };

  return (
    <form
      onSubmit={setUp}
      className="mb-6 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
      data-testid="passkey-offer"
    >
      <p className="font-semibold">
        <span aria-hidden>🔑 </span>
        {t("account.passkeyOffer.title")}
      </p>
      <p className="mt-1">{t(required ? "account.passkeyOffer.required" : "account.passkeyOffer.text")}</p>
      {needsCode && (
        <div className="mt-3">
          <Field label={t("account.passkeyOffer.code")}>
            <Input
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="one-time-code"
              maxLength={20}
              placeholder="123456"
              className="max-w-48 font-mono tracking-widest"
            />
          </Field>
        </div>
      )}
      <ErrorText error={error} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={busy || (needsCode && !code.trim())} data-testid="passkey-offer-set-up">
          {t("account.passkeyOffer.setUp")}
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => decline("later")}>
          {t("account.passkeyOffer.later")}
        </Button>
        {!required && (
          <Button type="button" variant="ghost" disabled={busy} onClick={() => decline("never")}>
            {t("account.passkeyOffer.never")}
          </Button>
        )}
      </div>
    </form>
  );
}
