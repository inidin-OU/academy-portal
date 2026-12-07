"use client";

import Link from "next/link";
import { useState } from "react";
import type { Booking } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { askConfirm } from "@/components/dialogs";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { FormDialog } from "@/components/form-dialog";
import { Badge, Button, Card, ErrorText, Field, Input, Textarea, buttonClass } from "@/components/ui";

/** A time slot, e.g. "6 Oct 2026, 14:00–14:30", in the person's language. */
export function useRange() {
  const { t, dateTime, time } = useI18n();
  return (start: string, end: string) => t("mentoring.range", { start: dateTime(start), end: time(end) });
}

/** Appointments with join, calendar, notes (mentor) and cancelling. */
export function SessionList({
  bookings,
  onChange,
  empty,
}: {
  bookings: Booking[];
  onChange: () => void;
  empty?: string;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const range = useRange();
  const [notesFor, setNotesFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!session) return null;
  if (bookings.length === 0)
    return (
      <Card>
        <p className="text-sm text-slate-500">{empty ?? t("mentoring.noBookings")}</p>
      </Card>
    );

  async function download(b: Booking) {
    const blob = await api.bookingIcs(session!.token, b.id);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `mentoring-${b.id.slice(0, 8)}.ics`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-3" data-testid="bookings">
      <ErrorText error={error} />
      {bookings.map((b) => {
        const iAmMentor = b.mentor.id === session.user.id;
        const other = iAmMentor ? b.learner.name : b.mentor.name;
        return (
          <Card key={b.id} className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-medium">
                    {iAmMentor ? t("mentoring.youMentor", { name: other }) : t("mentoring.withMentor", { name: other })}
                  </h2>
                  <Badge tone={b.status === "booked" ? "brand" : b.status === "completed" ? "green" : "slate"}>
                    {t(`mentoring.status.${b.status}`)}
                  </Badge>
                </div>
                <p className="text-sm break-words text-slate-500">
                  {range(b.startsAt, b.endsAt)} · {b.topic}
                </p>
              </div>
              {b.status === "booked" && (
                <div className="flex flex-wrap gap-2">
                  <Link href={`/live/${b.liveSessionId}`} className={buttonClass()}>
                    {t("mentoring.join")}
                  </Link>
                  <Button variant="secondary" onClick={() => download(b).catch((e) => setError(errorText(e)))}>
                    {t("mentoring.addToCalendar")}
                  </Button>
                  {iAmMentor && (
                    <Button variant="secondary" onClick={() => setNotesFor(b.id)}>
                      {t("mentoring.writeNotes")}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={async () => {
                      // One click must not drop an appointment by accident (owner rule: guard against accidents).
                      if (
                        !(await askConfirm(t("mentoring.cancelBookingConfirm", { when: range(b.startsAt, b.endsAt) })))
                      )
                        return;
                      try {
                        await api.cancelBooking(session.token, b.id);
                        onChange();
                      } catch (e) {
                        setError(errorText(e));
                      }
                    }}
                  >
                    {t("mentoring.cancelBooking")}
                  </Button>
                </div>
              )}
            </div>
            {notesFor === b.id && <NotesDialog booking={b} onClose={() => setNotesFor(null)} onSaved={onChange} />}
            {b.notes && (
              <div
                className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-950"
                data-testid="session-notes"
              >
                {b.notes.goals && (
                  <p>
                    <span className="font-medium">{t("mentoring.goals")}: </span>
                    {b.notes.goals}
                  </p>
                )}
                {b.notes.discussed && (
                  <p>
                    <span className="font-medium">{t("mentoring.discussed")}: </span>
                    {b.notes.discussed}
                  </p>
                )}
                {b.notes.actionItems.length > 0 && (
                  <div>
                    <span className="font-medium">{t("mentoring.nextSteps")}</span>
                    <ul className="mt-1 list-disc pl-5">
                      {b.notes.actionItems.map((a) => (
                        <li key={a}>{a}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}

/** The mentor's notes on an appointment, in a window; saving marks the appointment as done. */
export function NotesDialog({
  booking,
  onClose,
  onSaved,
}: {
  booking: Booking;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const range = useRange();
  const [goals, setGoals] = useState(booking.notes?.goals ?? "");
  const [discussed, setDiscussed] = useState(booking.notes?.discussed ?? "");
  const [actions, setActions] = useState((booking.notes?.actionItems ?? []).join("\n"));
  const [error, setError] = useState<string | null>(null);
  const dirty =
    goals !== (booking.notes?.goals ?? "") ||
    discussed !== (booking.notes?.discussed ?? "") ||
    actions !== (booking.notes?.actionItems ?? []).join("\n");
  async function save() {
    if (!session) return false;
    setError(null);
    try {
      await api.saveNotes(session.token, booking.id, {
        goals,
        discussed,
        actionItems: actions
          .split("\n")
          .map((a) => a.trim())
          .filter(Boolean),
      });
      onSaved();
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  }
  return (
    <FormDialog
      open
      onClose={onClose}
      size="lg"
      title={t("mentoring.writeNotes")}
      intro={range(booking.startsAt, booking.endsAt)}
      error={error}
      dirty={dirty}
      submitLabel={t("mentoring.saveNotes")}
      onSubmit={save}
    >
      <Field label={t("mentoring.goals")}>
        <Input value={goals} onChange={(e) => setGoals(e.target.value)} />
      </Field>
      <Field label={t("mentoring.discussed")}>
        <Textarea rows={3} value={discussed} onChange={(e) => setDiscussed(e.target.value)} />
      </Field>
      <Field label={t("mentoring.nextSteps")} hint={t("mentoring.nextStepsHint")}>
        <Textarea rows={3} value={actions} onChange={(e) => setActions(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
