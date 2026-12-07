"use client";
import Link from "next/link";
import { sessionHeaders } from "@/lib/session-slot";
import { useCallback, useEffect, useState } from "react";
import type { AttendanceRow, AttendanceSheet, LiveSession, SessionLesson } from "@academy/contracts";
import { api, apiUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, Card, ErrorText, Field, Input, Select, Textarea, buttonClass } from "./ui";
import { FormDialog } from "@/components/form-dialog";
import { Fold } from "@/components/fold";
import { ListToolbar, SummaryList, SummaryRow, matches } from "@/components/summary-list";
import { askConfirm } from "@/components/dialogs";

export function AttendanceLinks() {
  const { session } = useAuth(),
    { t, dateTime } = useI18n(),
    errorText = useErrorText();
  const [items, setItems] = useState<{ id: string; title: string; scheduledStart: string }[]>([]),
    [offset, setOffset] = useState(0),
    [more, setMore] = useState(false),
    [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!session) return;
    let active = true;
    void api.attendanceSessions(session.token, offset).then(
      (r) => {
        if (active) {
          setItems(r.sessions);
          setMore(r.sessions.length === 100);
        }
      },
      (e) => {
        if (active) setError(errorText(e));
      },
    );
    return () => {
      active = false;
    };
  }, [session, offset, errorText]);
  if (!items.length && !error) return null;
  return (
    // Folded like the page's other parts (it was a bare <details> with the browser's black border).
    <Fold title={t("live.attendance.title")} count={items.length}>
      <ErrorText error={error} />
      <ul className="my-3 space-y-2">
        {items.map((s) => (
          <li key={s.id}>
            <Link href={`/live/${s.id}/attendance`} className="text-brand-600 underline">
              {s.title} · {dateTime(s.scheduledStart)}
            </Link>
          </li>
        ))}
      </ul>
      <div className="flex gap-3">
        {offset > 0 && (
          <Button
            variant="secondary"
            aria-label={t("live.attendance.previous")}
            onClick={() => setOffset(offset - 100)}
          >
            ←
          </Button>
        )}
        {more && (
          <Button variant="secondary" aria-label={t("live.attendance.next")} onClick={() => setOffset(offset + 100)}>
            →
          </Button>
        )}
      </div>
    </Fold>
  );
}

export function SessionContentPicker({
  token,
  courseId,
  value,
  onChange,
}: {
  token: string;
  courseId: string;
  value: { sessionIds: string[]; seriesId: string | null };
  onChange: (v: typeof value) => void;
}) {
  const { t, dateTime } = useI18n(),
    errorText = useErrorText();
  const [sessions, setSessions] = useState<LiveSession[]>([]),
    [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api.listLiveSessions(token, courseId).then(
      (r) => setSessions(r.sessions.filter((s) => !s.private && s.status !== "cancelled")),
      (e) => setError(errorText(e)),
    );
  }, [token, courseId, errorText]);
  const series = [...new Map(sessions.filter((s) => s.series).map((s) => [s.series!.id, s])).values()];
  return (
    <Card className="space-y-3">
      <p>{t("live.attendance.chooseHint")}</p>
      <ErrorText error={error} />
      <Field label={t("live.attendance.series")}>
        <Select
          value={value.seriesId ?? ""}
          onChange={(e) => onChange({ sessionIds: [], seriesId: e.target.value || null })}
        >
          <option value="">{t("live.attendance.dates")}</option>
          {series.map((s) => (
            <option key={s.series!.id} value={s.series!.id}>
              {s.title}
            </option>
          ))}
        </Select>
      </Field>
      {!value.seriesId && (
        <fieldset className="space-y-2">
          <legend>{t("live.attendance.dates")}</legend>
          {sessions.map((s) => (
            <label key={s.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={value.sessionIds.includes(s.id)}
                onChange={(e) =>
                  onChange({
                    seriesId: null,
                    sessionIds: e.target.checked
                      ? [...value.sessionIds, s.id]
                      : value.sessionIds.filter((id) => id !== s.id),
                  })
                }
              />
              {s.title} · {dateTime(s.scheduledStart)} · {s.location || t("live.attendance.online")}
            </label>
          ))}
        </fieldset>
      )}
      {!sessions.length && <p>{t("live.attendance.noDates")}</p>}
      <Link href="/live/new" className="text-brand-600 underline">
        {t("live.wizard.title")}
      </Link>
    </Card>
  );
}

export function SessionLessonPanel({ learningObjectId }: { learningObjectId: string }) {
  const { session } = useAuth(),
    { t, dateTime } = useI18n(),
    errorText = useErrorText();
  const [data, setData] = useState<SessionLesson | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (session)
      try {
        setData(await api.sessionLesson(session.token, learningObjectId));
      } catch (e) {
        setError(errorText(e));
      }
  }, [session, learningObjectId, errorText]);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <Card className="space-y-4 overflow-auto">
      <h2 className="text-lg font-semibold">{t("common.types.session")}</h2>
      <p>{t("live.attendance.lessonHint")}</p>
      <ErrorText error={error} />
      {data?.sessions.map((s) => (
        <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 border-t py-3">
          <div>
            <strong>{s.title}</strong>
            <p>
              {dateTime(s.scheduledStart)} · {s.location || t("live.attendance.online")}
            </p>
            <p>{t(`live.status.${s.status}`)}</p>
          </div>
          <div className="flex gap-2">
            <Link href={`/live/${s.id}/details`} className={buttonClass("secondary")}>
              {t("live.details.about")}
            </Link>
            {(s.status === "scheduled" || s.status === "live") && (
              <Button
                disabled={busy || data.bookedSessionId === s.id}
                onClick={async () => {
                  if (!session) return;
                  setBusy(true);
                  setError(null);
                  try {
                    await api.bookSessionLesson(session.token, learningObjectId, s.id);
                    await load();
                  } catch (e) {
                    setError(errorText(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {data.bookedSessionId === s.id ? t("live.attendance.booked") : t("live.attendance.book")}
              </Button>
            )}
          </div>
        </div>
      ))}
      {data && !data.sessions.length && <p>{t("live.attendance.noDates")}</p>}
    </Card>
  );
}

export function AttendancePanel({ sessionId }: { sessionId: string }) {
  const { session } = useAuth(),
    { t, dateTime } = useI18n(),
    errorText = useErrorText();
  const [sheet, setSheet] = useState<AttendanceSheet | null>(null),
    [error, setError] = useState<string | null>(null),
    [search, setSearch] = useState("");
  const load = useCallback(async () => {
    if (session)
      try {
        setSheet(await api.attendance(session.token, sessionId));
      } catch (e) {
        setError(errorText(e));
      }
  }, [session, sessionId, errorText]);
  useEffect(() => {
    void load();
  }, [load]);
  const download = async () => {
    if (!session) return;
    try {
      const r = await fetch(apiUrl(`/v1/live-sessions/${sessionId}/attendance.csv`), {
        credentials: "include",
        headers: sessionHeaders(session.token),
      });
      if (!r.ok) throw new Error(t("live.attendance.downloadFailed"));
      const url = URL.createObjectURL(await r.blob()),
        a = document.createElement("a");
      a.href = url;
      a.download = "attendance.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <Link href={`/live/${sessionId}/details`} className="text-brand-600 underline">
        {t("live.details.back")}
      </Link>
      <h1 className="text-2xl font-semibold">{t("live.attendance.title")}</h1>
      <ErrorText error={error} />
      <Button
        variant="secondary"
        onClick={() => {
          setError(null);
          void load();
        }}
      >
        {t("live.attendance.reload")}
      </Button>
      {sheet && (
        <>
          <h2 className="text-lg">
            {sheet.session.title} · {dateTime(sheet.session.scheduledStart)}
          </h2>
          <p>{sheet.session.location}</p>
          <p>{t("live.attendance.hint")}</p>
          <p>
            {sheet.session.attendanceMinutes === null
              ? t("live.attendance.rulePercent", { count: sheet.session.attendancePercent })
              : t("live.attendance.ruleMinutes", { count: sheet.session.attendanceMinutes })}
          </p>
          {!sheet.canConfirm && <p>{t("live.attendance.readOnly")}</p>}
          <Button variant="secondary" onClick={() => void download()}>
            {t("live.attendance.download")}
          </Button>
          {!sheet.rows.length && <p>{t("live.attendance.empty")}</p>}
          {sheet.rows.length > 0 && (
            <ListToolbar
              search={search}
              onSearch={setSearch}
              count={sheet.rows.length}
              shown={sheet.rows.filter((r) => matches(search, r.name)).length}
            />
          )}
          <SummaryList label={t("live.attendance.title")}>
            {sheet.rows
              .filter((r) => matches(search, r.name))
              .map((row) => (
                <AttendancePerson
                  key={row.userId + ":" + row.revision}
                  row={row}
                  sheet={sheet}
                  token={session!.token}
                  onSaved={load}
                />
              ))}
          </SummaryList>
        </>
      )}
    </div>
  );
}

/** One participant: a line with what was observed and decided; recording opens a window (no form per person). */
function AttendancePerson({
  row,
  sheet,
  token,
  onSaved,
}: {
  row: AttendanceRow;
  sheet: AttendanceSheet;
  token: string;
  onSaved: () => Promise<void>;
}) {
  const { t, dateTime } = useI18n(),
    errorText = useErrorText();
  const [status, setStatus] = useState(row.status ?? row.suggested),
    [minutes, setMinutes] = useState(row.minutes ?? row.observedMinutes),
    [note, setNote] = useState(row.note ?? "");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [open, setOpen] = useState(false);
  const [history, setHistory] = useState<Awaited<ReturnType<typeof api.attendanceHistory>>["events"] | null>(null);
  const tone = row.status === "present" ? "green" : row.status ? "slate" : "amber";
  return (
    <>
      <SummaryRow
        title={row.name}
        meta={`${t("live.attendance.observed", { count: row.observedMinutes })} · ${t(`live.attendance.sources.${row.source}`)} · ${t("live.attendance.suggestion")}: ${t(`live.attendance.status.${row.suggested}`)}`}
        aside={
          <Badge tone={tone}>
            {row.status
              ? `${t(`live.attendance.status.${row.status}`)} · ${row.minutes} min`
              : t("live.attendance.open")}
          </Badge>
        }
        onOpen={() => setOpen(true)}
        actions={
          <Button variant="secondary" className="px-2 py-1" onClick={() => setOpen(true)}>
            {sheet.canConfirm ? t("live.attendance.record") : t("live.attendance.history")}
          </Button>
        }
      />
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title={t("live.attendance.of", { name: row.name })}
        intro={
          row.status
            ? `${t(`live.attendance.status.${row.status}`)} · ${row.minutes} min · ${row.confirmedBy} · ${row.confirmedAt ? dateTime(row.confirmedAt) : ""}`
            : undefined
        }
        dirty={note !== (row.note ?? "")}
      >
        <ErrorText error={error} />
        {sheet.canConfirm && (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const revoke = row.credited && row.status === "present" && status !== "present";
              if (revoke && !(await askConfirm(t("live.attendance.revokeConfirm")))) return;
              setBusy(true);
              setError(null);
              try {
                await api.confirmAttendance(token, sheet.session.id, row.userId, {
                  status,
                  minutes,
                  note,
                  revision: row.revision,
                  confirmRevocation: revoke,
                });
                setOpen(false);
                await onSaved();
              } catch (e) {
                setError(errorText(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("live.attendance.decision")}>
                <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
                  {(["present", "absent", "excused"] as const).map((s) => (
                    <option key={s} value={s}>
                      {t(`live.attendance.status.${s}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("live.attendance.minutes")}>
                <Input
                  type="number"
                  min={0}
                  max={1440}
                  required
                  value={minutes}
                  onChange={(e) => setMinutes(Number(e.target.value))}
                />
              </Field>
            </div>
            <Field label={t("live.attendance.note")}>
              <Textarea
                required
                minLength={1}
                maxLength={2000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
            <Button disabled={busy || !note.trim()}>{t("live.attendance.confirm")}</Button>
          </form>
        )}
        <Fold
          title={t("live.attendance.history")}
          lazy
          onToggle={async (o) => {
            if (o && !history)
              try {
                setHistory((await api.attendanceHistory(token, sheet.session.id, row.userId)).events);
              } catch (e) {
                setError(errorText(e));
              }
          }}
        >
          {history ? (
            <ol className="space-y-2 text-sm">
              {history.map((h) => (
                <li key={h.revision}>
                  {dateTime(h.createdAt)} · {h.actor} · {t(`live.attendance.status.${h.status}`)} · {h.minutes} min
                  <p>{h.note}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-slate-500">{t("common.loading")}</p>
          )}
        </Fold>
      </FormDialog>
    </>
  );
}
