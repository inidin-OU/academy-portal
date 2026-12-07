"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { LiveWaitlistView, LiveWaitlistManagement } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Card, ErrorText, buttonClass } from "./ui";
import { SummaryList, SummaryRow } from "./summary-list";
import { useInternalAudience } from "@/lib/organisation-audience";

export function WaitlistPanel({
  token,
  id,
  invite,
  onChange,
}: {
  token: string;
  id: string;
  invite?: string | null;
  onChange?: (registered: boolean) => void;
}) {
  const { t, dateTime, zone } = useI18n(),
    errorText = useErrorText();
  const internal = useInternalAudience();
  const [view, setView] = useState<LiveWaitlistView | null>(null),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      api
        .liveWaitlist(token, id, invite)
        .then(setView)
        .catch((e) => setError(errorText(e))),
    [token, id, invite, errorText],
  );
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 30000);
    return () => clearInterval(timer);
  }, [load]);
  const act = async (fn: () => Promise<LiveWaitlistView>) => {
    setBusy(true);
    setError(null);
    try {
      const v = await fn();
      setView(v);
      onChange?.(v.registered);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">{t("logistics.waitlist")}</h2>
      <ErrorText error={error} />
      {!view && !error && <p>{t("common.loading")}</p>}
      {view && (
        <>
          {view.registered ? (
            <p role="status">{t("logistics.states.promoted")}</p>
          ) : (
            <>
              {view.entry && (
                <p role="status">
                  {t(`logistics.states.${view.entry.state}`)}
                  {view.entry.position !== null && " · " + t("logistics.position", { count: view.entry.position })}
                </p>
              )}
              {view.entry?.state === "offered" && view.entry.offeredUntil && (
                <>
                  <p>{t("logistics.offerUntil", { when: dateTime(view.entry.offeredUntil) })}</p>
                  <p className="text-sm">{t("logistics.paidHint")}</p>
                  <Link className={buttonClass("primary")} href="/live/waitlist">
                    {t("logistics.myQueue")}
                  </Link>
                </>
              )}
              {view.entry && ["waiting", "offered"].includes(view.entry.state) ? (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void act(() => api.leaveLiveWaitlist(token, id))}
                >
                  {t("logistics.leave")}
                </Button>
              ) : (
                view.enabled && (
                  <>
                    <p className="text-sm">{t(internal ? "logistics.queueHintInternal" : "logistics.queueHint")}</p>
                    <Button
                      disabled={busy}
                      onClick={() =>
                        void act(() =>
                          api.joinLiveWaitlist(token, id, {
                            ...(invite ? { invite } : {}),
                            timeZone: zone,
                          }),
                        )
                      }
                    >
                      {t("logistics.join")}
                    </Button>
                  </>
                )
              )}
            </>
          )}
        </>
      )}
    </Card>
  );
}

export function ManageWaitlist({ token, id }: { token: string; id: string }) {
  const { t, dateTime } = useI18n(),
    errorText = useErrorText();
  const [data, setData] = useState<LiveWaitlistManagement | null>(null),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      api
        .manageLiveWaitlist(token, id)
        .then(setData)
        .catch((e) => setError(errorText(e))),
    [token, id, errorText],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const remove = async (userId: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.removeLiveWaitlist(token, id, userId);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">{t("logistics.waitlist")}</h2>
      <Button variant="secondary" disabled={busy} onClick={() => void load()}>
        {t("logistics.refresh")}
      </Button>
      <ErrorText error={error} />
      {data && (
        <SummaryList empty={t("logistics.empty")} label={t("logistics.waitlist")}>
          {data.entries.map((w) => (
            <SummaryRow
              key={w.id}
              title={`${w.position !== null ? `${w.position}. ` : ""}${w.name} · ${w.email}`}
              meta={`${t(`logistics.states.${w.state}`)}${w.offeredUntil ? " · " + dateTime(w.offeredUntil) : ""}`}
              actions={
                <Button variant="secondary" disabled={busy} onClick={() => void remove(w.userId)}>
                  {t("logistics.remove")}
                </Button>
              }
            />
          ))}
        </SummaryList>
      )}
    </Card>
  );
}
