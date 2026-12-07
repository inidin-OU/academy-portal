"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import QRCode from "qrcode";
import type { DevicePairingStart, DevicePairingState, PairedDevice } from "@academy/contracts";
import { FormDialog } from "@/components/form-dialog";
import { Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { Steps } from "@/components/steps";

/**
 * My devices: the learning app on phones, tablets and notebooks, paired here (ADR 0363). The person signs
 * in only in the portal; the app scans the QR code (or takes the short code), shows a two-digit number,
 * and the person types that number here. Only then does the app get its tokens.
 */
export function PairedDevices({ token }: { token: string }) {
  const { t, date, relative } = useI18n();
  const errorText = useErrorText();
  const [devices, setDevices] = useState<PairedDevice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pairing, setPairing] = useState<DevicePairingStart | null>(null);

  const load = useCallback(() => {
    api.myDevices(token).then(
      (r) => setDevices(r.devices),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);

  async function start() {
    setError(null);
    try {
      setPairing(await api.startPairing(token));
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function disconnect(d: PairedDevice) {
    if (!(await askConfirm(t("account.devices.disconnectConfirm", { name: d.name })))) return;
    try {
      await api.disconnectDevice(token, d.id);
      load();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <Card className="space-y-4" data-testid="paired-devices">
      <div>
        <h2 className="font-semibold">{t("account.devices.title")}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("account.devices.intro")}</p>
      </div>
      <ErrorText error={error} />
      <Button onClick={() => void start()} disabled={!!pairing}>
        {t("account.devices.connect")}
      </Button>
      {/* Connecting a device happens in a window; closing it ends the pairing. */}
      <FormDialog open={!!pairing} onClose={() => setPairing(null)} title={t("account.devices.connect")}>
        {pairing && (
          <PairingPanel
            token={token}
            pairing={pairing}
            onDone={() => {
              setPairing(null);
              load();
            }}
            onRestart={() => void start()}
          />
        )}
      </FormDialog>
      <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
        <h3 className="text-sm font-semibold">{t("account.devices.connected")}</h3>
        {devices && devices.length === 0 && <p className="mt-1 text-sm text-slate-500">{t("account.devices.none")}</p>}
        {devices && devices.length > 0 && (
          <ul className="mt-1 divide-y divide-slate-100 dark:divide-slate-800">
            {devices.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium break-words">
                    {d.name}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      · {t(`account.devices.platform.${d.platform}`)} · {d.appVersion}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {t("account.devices.since", { date: date(d.connectedAt) })} ·{" "}
                    {d.lastSeenAt
                      ? t("account.devices.lastSeen", { when: relative(d.lastSeenAt) })
                      : t("account.devices.neverSeen")}
                  </p>
                </div>
                <Button variant="ghost" onClick={() => void disconnect(d)}>
                  {t("account.devices.disconnect")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-xs text-slate-500">{t("account.devices.privacy")}</p>
    </Card>
  );
}

function PairingPanel({
  token,
  pairing,
  onDone,
  onRestart,
}: {
  token: string;
  pairing: DevicePairingStart;
  onDone: () => void;
  onRestart: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [qr, setQr] = useState<string | null>(null);
  const [state, setState] = useState<DevicePairingState>({ status: "waiting" });
  const [left, setLeft] = useState(() => Math.max(0, Math.round((Date.parse(pairing.expiresAt) - Date.now()) / 1000)));
  const [number, setNumber] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const finished = useRef(false);

  useEffect(() => {
    void QRCode.toDataURL(pairing.link, { margin: 1, width: 220, errorCorrectionLevel: "M" }).then(setQr, () =>
      setQr(null),
    );
  }, [pairing.link]);

  // Count down while waiting for the scan; ask the API how far the pairing is.
  useEffect(() => {
    const tick = setInterval(
      () => setLeft(Math.max(0, Math.round((Date.parse(pairing.expiresAt) - Date.now()) / 1000))),
      1000,
    );
    const poll = setInterval(() => {
      if (finished.current) return;
      api.pairingState(token, pairing.pairingId).then(
        (s) => {
          setState((old) => (old.status === "claimed" && s.status === "claimed" ? old : s));
          if (s.status === "connected" || s.status === "denied" || s.status === "expired") finished.current = true;
        },
        () => {},
      );
    }, 2000);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [token, pairing.pairingId, pairing.expiresAt]);

  // Leaving the page while waiting ends the pairing. Only a real leave: in development React unmounts
  // and mounts once more right away (StrictMode), which must not end the pairing it just started.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      setTimeout(() => {
        if (!mounted.current && !finished.current) void api.cancelPairing(token, pairing.pairingId).catch(() => {});
      }, 0);
    };
  }, [token, pairing.pairingId]);

  async function confirm(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setState(await api.confirmPairing(token, pairing.pairingId, number.trim()));
      finished.current = true;
    } catch (err) {
      setError(errorText(err));
      finished.current = true;
      setState((s) => ({ ...s, status: "denied" }));
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    finished.current = true;
    await api.cancelPairing(token, pairing.pairingId).catch(() => {});
    onDone();
  }

  const short = pairing.shortCode ? `${pairing.shortCode.slice(0, 4)}-${pairing.shortCode.slice(4)}` : "";
  const expired = state.status === "expired" || (state.status === "waiting" && left === 0);

  if (state.status === "connected") {
    return (
      <div
        className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm dark:border-emerald-900 dark:bg-emerald-950/40"
        role="status"
      >
        <p className="font-medium">{t("account.devices.done", { name: state.device?.name ?? "" })}</p>
        <Button variant="secondary" onClick={onDone}>
          {t("account.devices.close")}
        </Button>
      </div>
    );
  }

  if (state.status === "denied" || expired) {
    return (
      <div className="space-y-3 rounded-xl border border-slate-200 p-4 text-sm dark:border-slate-700" role="status">
        <ErrorText error={error} />
        <p>{state.status === "denied" ? t("account.devices.denied") : t("account.devices.expired")}</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={onRestart}>{t("account.devices.again")}</Button>
          <Button variant="ghost" onClick={onDone}>
            {t("account.devices.close")}
          </Button>
        </div>
      </div>
    );
  }

  if (state.status === "claimed" && state.device) {
    return (
      <form
        onSubmit={confirm}
        className="space-y-3 rounded-xl border border-slate-200 p-4 text-sm dark:border-slate-700"
      >
        <p className="font-medium">
          {t("account.devices.wants", {
            name: state.device.name,
            platform: t(`account.devices.platform.${state.device.platform}`),
          })}
        </p>
        {!state.device.sameNetwork && (
          <p
            className="rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
            role="alert"
          >
            {t("account.devices.otherNetwork")}
          </p>
        )}
        <Field label={t("account.devices.number")} hint={t("account.devices.numberHint")}>
          <Input
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[1-9][0-9]"
            maxLength={2}
            required
            autoFocus
            value={number}
            onChange={(e) => setNumber(e.target.value.replace(/\D/g, ""))}
            className="w-24 text-center text-lg tracking-widest"
          />
        </Field>
        <ErrorText error={error} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy || number.length !== 2}>
            {t("account.devices.confirm")}
          </Button>
          <Button type="button" variant="ghost" onClick={() => void cancel()}>
            {t("account.devices.reject")}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="space-y-4 rounded-xl border border-slate-200 p-4 text-sm dark:border-slate-700">
      <p className="rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        {t("account.devices.warning")}
      </p>
      <div className="flex flex-wrap items-start gap-6">
        {qr && (
          <img src={qr} alt={t("account.devices.qrAlt")} width={220} height={220} className="rounded-lg bg-white p-2" />
        )}
        <div className="min-w-0 flex-1 space-y-3">
          <Steps
            steps={[
              { text: t("account.devices.stepOpen") },
              { text: t("account.devices.stepScan") },
              short ? { text: t("account.devices.stepCode"), values: [short] } : null,
              { text: t("account.devices.stepNumber") },
            ]}
          />
          <p className="text-xs text-slate-500" aria-live="polite">
            {t("account.devices.validFor", { seconds: left })}
          </p>
          <Button variant="ghost" onClick={() => void cancel()}>
            {t("account.devices.cancel")}
          </Button>
        </div>
      </div>
    </div>
  );
}
