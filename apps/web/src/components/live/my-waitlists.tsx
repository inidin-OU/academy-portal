"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { withdrawalWaiverFor, type MyLiveWaitlistEntry, type PaymentOptions } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Card, ErrorText, buttonClass } from "@/components/ui";
import { MoreText } from "@/components/more-text";
import { SummaryList, SummaryRow } from "@/components/summary-list";
import { PayOnInvoice, usePaymentOptions } from "@/components/pay-on-invoice";
import { PayWithKlarna } from "@/components/pay-with-klarna";
import { WithdrawalWaiverBox } from "@/components/withdrawal-waiver";
import { useInternalAudience } from "@/lib/organisation-audience";

type Act = (fn: () => Promise<void>) => Promise<void>;

/**
 * A place offered to me, open with its booking: the offer's end, that nothing is charged by
 * itself, the withdrawal waiver (ADR 0254) right above the book button, and the other ways to pay.
 * Wording and order are those of the booking flow.
 */
function OfferedPlace({
  token,
  w,
  busy,
  act,
  options,
  onAccess,
}: {
  token: string;
  w: MyLiveWaitlistEntry;
  busy: boolean;
  act: Act;
  options: PaymentOptions | null;
  onAccess: () => void;
}) {
  const { t, dateTime } = useI18n();
  // A session within the 14 days asks to start within the withdrawal period (ADR 0254).
  const [waived, setWaived] = useState(false);
  const entry = w.entry!;
  const until = entry.offeredUntil!;
  const need = w.priceCents !== null ? withdrawalWaiverFor("live", w.start) : null;
  const valid = Date.parse(until) > Date.now();
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">{w.title}</h2>
      <p>{dateTime(w.start)}</p>
      <p role="status">
        {t(`logistics.states.${entry.state}`)}
        {entry.position !== null && " · " + t("logistics.position", { count: entry.position })}
      </p>
      <p>{t("logistics.offerUntil", { when: dateTime(until) })}</p>
      <p>{t("logistics.paidHint")}</p>
      {need && <WithdrawalWaiverBox kind={need} checked={waived} onChange={setWaived} />}
      <Button
        disabled={busy || !valid || (!!need && !waived)}
        onClick={() =>
          void act(async () => {
            const r = await api.liveCheckout(token, w.sessionId, undefined, undefined, need ? waived : undefined);
            window.location.assign(r.checkoutUrl);
          })
        }
      >
        {t("logistics.pay", {
          price: new Intl.NumberFormat(undefined, { style: "currency", currency: w.currency }).format(
            (w.priceCents ?? 0) / 100,
          ),
        })}
      </Button>
      {valid && (
        <PayOnInvoice
          token={token}
          kind="live"
          id={w.sessionId}
          options={options}
          waiver={need ? waived : undefined}
          onAccess={onAccess}
        />
      )}
      {valid && (
        <PayWithKlarna
          token={token}
          kind="live"
          id={w.sessionId}
          options={options}
          waiver={need ? waived : undefined}
        />
      )}
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() =>
          void act(async () => {
            await api.leaveLiveWaitlist(token, w.sessionId);
          })
        }
      >
        {t("logistics.leave")}
      </Button>
    </Card>
  );
}

/** "My waitlists": places offered to me open with their booking, every other entry one row. */
export function MyWaitlists() {
  const { session } = useAuth(),
    { t, dateTime } = useI18n(),
    errorText = useErrorText();
  const paymentOptions = usePaymentOptions(session?.token);
  const internal = useInternalAudience();
  const [rows, setRows] = useState<MyLiveWaitlistEntry[] | null>(null),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (session)
      try {
        setRows((await api.myLiveWaitlist(session.token)).entries);
      } catch (e) {
        setError(errorText(e));
      }
  }, [session, errorText]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 30000);
    return () => clearInterval(timer);
  }, [load]);
  const act: Act = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  if (!session) return null;
  const offered = (w: MyLiveWaitlistEntry) => w.entry!.state === "offered" && !!w.entry!.offeredUntil;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t("logistics.myQueue")}</h1>
        <Button variant="secondary" disabled={busy} onClick={() => void load()}>
          {t("logistics.refresh")}
        </Button>
      </div>
      <MoreText
        text={t(internal ? "logistics.queueHintInternal" : "logistics.queueHint")}
        className="text-sm text-slate-500"
      />
      <ErrorText error={error} />
      {rows?.filter(offered).map((w) => (
        <OfferedPlace
          key={w.entry!.id}
          token={session.token}
          w={w}
          busy={busy}
          act={act}
          options={paymentOptions}
          onAccess={() => void load()}
        />
      ))}
      {rows && (
        <SummaryList empty={rows.length === 0 ? t("logistics.empty") : undefined} label={t("logistics.myQueue")}>
          {rows
            .filter((w) => !offered(w))
            .map((w) => (
              <SummaryRow
                key={w.entry!.id}
                title={w.title}
                meta={
                  <span role="status">
                    {dateTime(w.start)} · {t(`logistics.states.${w.entry!.state}`)}
                    {w.entry!.position !== null && " · " + t("logistics.position", { count: w.entry!.position })}
                  </span>
                }
                actions={
                  <>
                    {w.registered && (
                      <Link className={buttonClass("primary")} href={`/live/${w.sessionId}/details`}>
                        {t("logistics.open")}
                      </Link>
                    )}
                    {["waiting", "offered"].includes(w.entry!.state) && (
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() =>
                          void act(async () => {
                            await api.leaveLiveWaitlist(session.token, w.sessionId);
                          })
                        }
                      >
                        {t("logistics.leave")}
                      </Button>
                    )}
                  </>
                }
              />
            ))}
        </SummaryList>
      )}
    </div>
  );
}
