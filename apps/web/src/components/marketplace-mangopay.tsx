"use client";
/** Admin → Sales → Mangopay: the organisation's account at the platform's Mangopay and its steps (ADR 0205). */
import { useEffect, useState } from "react";
import type { MangopayAccountView } from "@academy/contracts";
import { Badge, Button, ErrorText } from "@/components/ui";
import { PanelFrame } from "@/components/payments/panel-frame";
import { stateTone } from "@/components/payments/connector-state";
import { MangopayConnectDialog } from "@/components/payments/mangopay-connect-dialog";
import { askConfirm } from "@/components/dialogs";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

type I18n = ReturnType<typeof useI18n>;

/** The folded view's key value: when Mangopay was last asked. */
const checkedLine = (s: MangopayAccountView["status"], t: I18n["t"], dateTime: I18n["dateTime"]) =>
  s ? t("mangopay.org.checked", { date: dateTime(s.checkedAt) }) : undefined;

/** Whether opening the account is offered: the next step is connecting, it is allowed, the platform set up. */
function offersConnect(v: MangopayAccountView): boolean {
  return v.next === "connect" && v.allowed && v.platformReady;
}

/** Mangopay's answer: the user, verification (with its status while not regular), the recipient, when asked. */
function statusElement(t: I18n["t"], s: MangopayAccountView["status"], dateTime: I18n["dateTime"]) {
  return (
    s && (
      <ul className="space-y-0.5 text-sm">
        <li>{t(s.userStatus === "ACTIVE" ? "mangopay.org.user.ACTIVE" : "mangopay.org.user.PENDING_USER_ACTION")}</li>
        <li>
          {t(s.kycLevel === "REGULAR" ? "mangopay.org.verifiedOn" : "mangopay.org.verifiedOff")}
          {s.kycLevel !== "REGULAR" && s.verification
            ? ` · ${t("mangopay.org.verification", { status: s.verification })}`
            : ""}
        </li>
        <li>{t(s.recipient === "ACTIVE" ? "mangopay.org.recipientOn" : "mangopay.org.recipientOff")}</li>
        <li className="text-xs text-slate-500">{t("mangopay.org.checked", { date: dateTime(s.checkedAt) })}</li>
      </ul>
    )
  );
}

/**
 * Admin → Sales → Mangopay (ADR 0205): the organisation opens its account at the platform's
 * Mangopay and goes through Mangopay's steps on Mangopay's pages: authenticate, have the
 * organisation verified, confirm the bank account. Shown where the platform sells or pays through Mangopay.
 */
export function MarketplaceMangopay({ token }: { token: string }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [v, setV] = useState<MangopayAccountView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  // Mangopay's pages send the admin back here.
  const [back] = useState(
    () => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("mangopay") === "back",
  );
  useEffect(() => {
    api.marketplaceMangopay(token).then(setV, (e) => setError(errorText(e)));
    // errorText is recreated every render.
  }, [token, errorText]);
  if (error && !v) return <ErrorText error={error} />;
  if (!v || (!v.allowed && !v.connected)) return null;

  const go = async (f: () => Promise<{ url: string | null; account: MangopayAccountView }>) => {
    setBusy(true);
    setError(null);
    try {
      const r = await f();
      if (r.url) return window.location.assign(r.url);
      setV(r.account);
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  };
  const opened = (r: { url: string | null; account: MangopayAccountView }) => {
    if (r.url) return window.location.assign(r.url);
    setV(r.account);
  };
  const disconnect = async () => {
    if (!(await askConfirm(t("mangopay.org.disconnectConfirm")))) return;
    setError(null);
    try {
      setV(await api.disconnectMarketplaceMangopay(token));
    } catch (err) {
      setError(errorText(err));
    }
  };
  const s = v.status;
  const missing = v.sellerMissing.filter((f) => f !== "iban" || v.next === "recipient");

  return (
    <PanelFrame
      id="mangopay"
      testId="marketplace-mangopay"
      title={t("mangopay.org.title")}
      meta={checkedLine(s, t, dateTime)}
      defaultOpen={back}
      state={
        <Badge tone={stateTone(v.ready.payouts, v.connected)}>
          {t(v.connected ? "mangopay.org.connected" : "mangopay.org.notConnected")}
        </Badge>
      }
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {t(v.saleModel === "agency" ? "mangopay.org.aboutAgency" : "mangopay.org.about")}
      </p>
      {back && v.connected && (
        <p className="text-sm text-teal-700 dark:text-teal-300" role="status">
          {t("mangopay.org.back")}
        </p>
      )}
      {!v.platformReady && (
        <p className="text-sm text-amber-700 dark:text-amber-300">{t("mangopay.org.platformMissing")}</p>
      )}
      {missing.length > 0 && (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          {t("mangopay.org.sellerMissing", {
            fields: missing.map((f) => t(`marketplaceSeller.fields.${f}`)).join(", "),
          })}
        </p>
      )}
      {statusElement(t, s, dateTime)}
      {v.ready.payouts && <p className="text-sm text-teal-700 dark:text-teal-300">{t("mangopay.org.ready")}</p>}

      {offersConnect(v) && (
        <Button disabled={busy || missing.length > 0} onClick={() => setOpening(true)}>
          {t("mangopay.org.form.title")}
        </Button>
      )}
      <MangopayConnectDialog
        open={opening}
        token={token}
        blocked={missing.length > 0}
        onClose={() => setOpening(false)}
        onResult={opened}
      />

      {v.next && v.next !== "connect" && (
        <div className="space-y-2">
          <p className="text-sm text-slate-600 dark:text-slate-300">{t(`mangopay.org.stepsAbout.${v.next}`)}</p>
          <Button
            disabled={busy || !v.platformReady || missing.length > 0}
            onClick={() => go(() => api.nextMarketplaceMangopay(token))}
          >
            {t(`mangopay.org.steps.${v.next}`)}
          </Button>
        </div>
      )}
      {v.connected && (
        <Button variant="ghost" disabled={busy} onClick={disconnect}>
          {t("mangopay.org.disconnect")}
        </Button>
      )}
      <ErrorText error={error} />
    </PanelFrame>
  );
}
