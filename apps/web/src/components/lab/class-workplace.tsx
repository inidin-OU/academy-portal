// The workplace lab of a class for its trainers: each learner's checks and AI log, and events for the whole class.
"use client";

import { useEffect, useState } from "react";
import type { ClassWorkplaceEventsView, ClassWorkplaceFireView, ClassWorkplaceRow } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { Fold } from "@/components/fold";
import { PillTabs } from "@/components/tabs";
import { Badge, Button, ErrorText } from "../ui";
import { LabModelLog } from "./model-log";
import { WorkplaceHistory } from "./workplace-history";

/** A learner's copy: its session, its newest stored check, its checks when read, and its history or AI log. */
function LearnerRow({
  token,
  classId,
  row,
  onRow,
}: {
  token: string;
  classId: string;
  row: ClassWorkplaceRow;
  onRow: (row: ClassWorkplaceRow) => void;
}) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"history" | "log">("history");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passed = row.checks?.filter((c) => c.passed).length ?? 0;
  async function checkOne() {
    setBusy(true);
    setError(null);
    try {
      onRow(await api.labTasks(token).checkWorkplaceCopy(classId, row.projectId));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium break-words">{row.learnerName}</p>
          <p className="text-xs break-words text-slate-500">{row.taskTitle}</p>
          {row.last && (
            <p className="text-xs text-slate-500">
              {row.last.ok
                ? t("lab.workplaceClass.lastRun", {
                    at: dateTime(row.last.at),
                    passed: row.last.passed,
                    total: row.last.total,
                  })
                : t("lab.workplaceClass.lastRunUnread", { at: dateTime(row.last.at) })}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{row.running ? t("lab.workplaceClass.running") : t("lab.workplaceClass.noSession")}</Badge>
          {row.checks && <Badge>{t("lab.workplaceClass.passed", { passed, total: row.checks.length })}</Badge>}
          {row.queued > 0 && <Badge>{t("lab.workplaceClass.waiting", { count: row.queued })}</Badge>}
          {row.running && (
            <Button type="button" variant="ghost" className="text-xs" disabled={busy} onClick={() => void checkOne()}>
              {busy ? t("lab.workplaceClass.checking") : t("lab.workplaceClass.checkOne")}
            </Button>
          )}
          <Button type="button" variant="ghost" className="text-xs" onClick={() => setOpen((v) => !v)}>
            {open ? t("lab.workplaceClass.hideDetails") : t("lab.workplaceClass.details")}
          </Button>
        </div>
      </div>
      <ErrorText error={error} />
      {row.checkError && <p className="text-xs text-amber-700 dark:text-amber-300">{row.checkError}</p>}
      {row.checks && row.checks.length > 0 && (
        <ul className="space-y-0.5 text-xs">
          {row.checks.map((c) => (
            <li key={c.key} className="break-words">
              {c.passed ? "✓" : "✗"} {c.title}
              {c.message ? <span className="text-slate-500"> · {c.message}</span> : null}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="space-y-2">
          <PillTabs
            label={row.learnerName}
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "history", label: t("lab.workplaceClass.history") },
              { id: "log", label: t("lab.workplaceClass.showLog") },
            ]}
          />
          {tab === "history" ? (
            <WorkplaceHistory
              token={token}
              classId={classId}
              projectId={row.projectId}
              reloadKey={row.last?.at ?? ""}
              onWithdrawn={() => onRow({ ...row, queued: Math.max(0, row.queued - 1) })}
            />
          ) : (
            <LabModelLog token={token} projectId={row.projectId} bridge />
          )}
        </div>
      )}
    </li>
  );
}

function Learners({ token, classId, initial }: { token: string; classId: string; initial: ClassWorkplaceRow[] }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [rows, setRows] = useState(initial);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function check() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.labTasks(token).checkWorkplace(classId);
      setRows(r.rows);
      setCheckedAt(r.checkedAt);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" disabled={busy} onClick={() => void check()}>
          {busy ? t("lab.workplaceClass.checking") : t("lab.workplaceClass.check")}
        </Button>
        {checkedAt && (
          <span className="text-xs text-slate-500">
            {t("lab.workplaceClass.checkedAt", { at: dateTime(checkedAt) })}
          </span>
        )}
      </div>
      <ErrorText error={error} />
      <ul className="space-y-2">
        {rows.map((r) => (
          <LearnerRow
            key={r.projectId}
            token={token}
            classId={classId}
            row={r}
            onRow={(next) => setRows((all) => all.map((x) => (x.projectId === next.projectId ? next : x)))}
          />
        ))}
      </ul>
    </div>
  );
}

function Events({ token, classId }: { token: string; classId: string }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [view, setView] = useState<ClassWorkplaceEventsView | null>(null);
  const [fired, setFired] = useState<ClassWorkplaceFireView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [queue, setQueue] = useState(false);
  useEffect(() => {
    api
      .labTasks(token)
      .workplaceEvents(classId)
      .then(setView, (e) => setError(errorText(e)));
  }, [token, classId, errorText]);
  async function fire(name: string, title: string) {
    const question = !queue
      ? "lab.workplaceClass.confirm"
      : view?.sessions
        ? "lab.workplaceClass.confirmQueue"
        : "lab.workplaceClass.confirmQueueOnly";
    if (
      !view ||
      !(await askConfirm(t(question, { event: title, sessions: view.sessions }), {
        confirm: t("lab.workplaceClass.send"),
      }))
    )
      return;
    setBusy(name);
    setError(null);
    try {
      setFired(await api.labTasks(token).fireWorkplaceEvent(classId, name, queue));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }
  if (!view) return <ErrorText error={error} />;
  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">{t("lab.workplaceClass.eventsHint", { sessions: view.sessions })}</p>
      {view.reason && <p className="text-xs text-amber-700 dark:text-amber-300">{view.reason}</p>}
      {view.seenAt && (
        <p className="text-xs text-slate-500">{t("lab.workplaceClass.seenAt", { at: dateTime(view.seenAt) })}</p>
      )}
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={queue} onChange={(e) => setQueue(e.target.checked)} />
        <span>
          {t("lab.workplaceClass.queueAlso")}
          <span className="block text-xs text-slate-500">{t("lab.workplaceClass.queueHint")}</span>
        </span>
      </label>
      <ul className="space-y-2">
        {view.events.map((e) => (
          <li key={e.name} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="min-w-0 break-words">{e.title}</span>
            <Button
              type="button"
              variant="secondary"
              className="text-xs"
              disabled={busy !== null || (view.sessions === 0 && !queue)}
              onClick={() => void fire(e.name, e.title)}
            >
              {busy === e.name ? "…" : t("lab.workplaceClass.send")}
            </Button>
          </li>
        ))}
      </ul>
      {fired && (
        <ul className="space-y-1 text-xs" data-testid="workplace-fired">
          {fired.results.map((r) => (
            <li key={r.projectId} className="break-words">
              {r.learnerName} · {t(`lab.workplaceClass.outcome.${r.outcome}`)}
              {r.reason ? <span className="text-slate-500"> · {r.reason}</span> : null}
            </li>
          ))}
        </ul>
      )}
      <ErrorText error={error} />
    </div>
  );
}

/**
 * A class's workplace lab for its trainers (ADR 0554): each learner's scenario checks and AI log, and the
 * scenario's manual events sent to the whole class at once. Nothing shows for a class without workplace tasks.
 */
export function ClassWorkplace({ token, classId }: { token: string; classId: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [rows, setRows] = useState<ClassWorkplaceRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"learners" | "events">("learners");
  // Read again on the way back to the learners, so events kept since then show in their rows.
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    if (tab !== "learners") return;
    api
      .labTasks(token)
      .workplace(classId)
      .then(
        (r) => {
          setRows(r.rows);
          setLoaded((n) => n + 1);
        },
        (e) => setError(errorText(e)),
      );
  }, [token, classId, errorText, tab]);
  if (!rows?.length) return error ? <ErrorText error={error} /> : null;
  const live = rows.filter((r) => r.running).length;
  return (
    <Fold
      title={t("lab.workplaceClass.title")}
      meta={`${t("lab.workplaceClass.copies", { count: rows.length })} · ${t("lab.workplaceClass.sessions", { count: live })}`}
      testId="class-workplace"
    >
      <div className="space-y-3">
        <PillTabs
          label={t("lab.workplaceClass.title")}
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "learners", label: t("lab.workplaceClass.learners") },
            { id: "events", label: t("lab.workplaceClass.events") },
          ]}
        />
        {tab === "learners" ? (
          <Learners key={loaded} token={token} classId={classId} initial={rows} />
        ) : (
          <Events token={token} classId={classId} />
        )}
      </div>
    </Fold>
  );
}
