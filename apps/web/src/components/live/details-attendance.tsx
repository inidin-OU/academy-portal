"use client";

import Link from "next/link";
import { useState } from "react";
import { withdrawalWaiverFor, type LiveSession } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, buttonClass } from "@/components/ui";
import { WithdrawalWaiverBox } from "@/components/withdrawal-waiver";

/**
 * The row under a session's heading: the attendance link and, for an in-person session, its place,
 * booking (the withdrawal waiver right beside the button, ADR 0254) or, for its lead, start and end.
 * Wording and order are those of the booking flow; only the page around it changed.
 */
export function SessionAttendanceRow({
  token,
  session,
  lead,
  onChanged,
  onError,
}: {
  token: string;
  session: LiveSession;
  lead: boolean;
  onChanged: () => Promise<void> | void;
  onError: (message: string | null) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  // A paid session within the 14 days: the buyer asks it to start within the withdrawal period (ADR 0254).
  const [waiver, setWaiver] = useState(false);
  const scheduled = session.status === "scheduled";
  const open = scheduled || session.status === "live";
  const inPerson = session.kind === "in_person";
  const need = session.priceCents !== null ? withdrawalWaiverFor("live", session.scheduledStart) : null;
  const books = inPerson && !session.registered && !lead && open;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    onError(null);
    try {
      await fn();
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const book = () =>
    run(async () => {
      if (session.priceCents !== null) {
        window.location.href = (
          await api.liveCheckout(token, session.id, undefined, undefined, need ? waiver : undefined)
        ).checkoutUrl;
      } else {
        await api.registerForLiveSession(token, session.id, {});
        await onChanged();
      }
    });
  const startOrEnd = () =>
    run(async () => {
      const live = api.live(token, session.id);
      if (scheduled) await live.start();
      else await live.end();
      await onChanged();
    });

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Link className={buttonClass("secondary")} href={`/live/${session.id}/attendance`}>
        {t("live.attendance.title")}
      </Link>
      {inPerson && (
        <span>
          {t("live.attendance.in_person")} · {session.location}
        </span>
      )}
      {books && need && <WithdrawalWaiverBox kind={need} checked={waiver} onChange={setWaiver} />}
      {books && (
        <Button disabled={busy || (!!need && !waiver)} onClick={() => void book()}>
          {t("live.attendance.book")}
        </Button>
      )}
      {inPerson && lead && open && (
        <Button disabled={busy} onClick={() => void startOrEnd()}>
          {scheduled ? t("live.details.start") : t("live.room.endSession")}
        </Button>
      )}
    </div>
  );
}
