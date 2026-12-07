"use client";

import { useCallback, useEffect, useState } from "react";
import type { WorkplaceCheckRunView, WorkplaceHistoryView, WorkplaceQueuedEventView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { Badge, Button, ErrorText } from "../ui";

/** One stored run: when, how, the count, what changed since the run before, and its checks on request. */
function RunEntry({ run }: { run: WorkplaceCheckRunView }) {
  const { t, dateTime } = useI18n();
  const how =
    run.trigger === "milestone"
      ? t("lab.workplaceHistory.trigger.milestone", { key: run.milestoneKey ?? "" })
      : t(`lab.workplaceHistory.trigger.${run.trigger}`);
  return (
    <li className="space-y-1 rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{dateTime(run.at)}</span>
        <span className="text-slate-500">{how}</span>
        {run.by && <span className="text-slate-500">{t("lab.workplaceHistory.by", { name: run.by })}</span>}
        {run.ok ? (
          <Badge>{t("lab.workplaceClass.passed", { passed: run.passed, total: run.total })}</Badge>
        ) : (
          <Badge>{t("lab.workplaceHistory.unread")}</Badge>
        )}
      </p>
      {!run.ok && run.error && <p className="break-words text-amber-700 dark:text-amber-300">{run.error}</p>}
      {run.changes &&
        (run.changes.length ? (
          <ul className="space-y-0.5">
            {run.changes.map((c) => (
              <li key={c.key} className="break-words">
                {c.passed ? "↑" : "↓"} {c.title} ·{" "}
                {c.passed ? t("lab.workplaceHistory.nowPassing") : t("lab.workplaceHistory.nowFailing")}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-slate-500">{t("lab.workplaceHistory.noChange")}</p>
        ))}
      {run.results.length > 0 && (
        <details>
          <summary className="cursor-pointer text-slate-500">{t("lab.workplaceHistory.results")}</summary>
          <ul className="mt-1 space-y-0.5">
            {run.results.map((c) => (
              <li key={c.key} className="break-words">
                {c.passed ? "✓" : "✗"} {c.title}
                {c.message ? <span className="text-slate-500"> · {c.message}</span> : null}
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

/** A class event kept for the learner's next session, with its state; a waiting one can be withdrawn. */
function QueuedEntry({ item, onCancel }: { item: WorkplaceQueuedEventView; onCancel?: () => void }) {
  const { t, dateTime } = useI18n();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 text-xs">
      <span className="min-w-0 break-words">
        {item.title || item.name} · {t(`lab.workplaceHistory.status.${item.status}`)}
        <span className="text-slate-500">
          {" · "}
          {item.status === "queued"
            ? t("lab.workplaceHistory.until", { at: dateTime(item.expiresAt) })
            : dateTime(item.doneAt ?? item.createdAt)}
        </span>
        {item.reason ? <span className="text-slate-500"> · {item.reason}</span> : null}
      </span>
      {item.status === "queued" && onCancel && (
        <Button type="button" variant="ghost" className="text-xs" onClick={onCancel}>
          {t("lab.workplaceHistory.cancel")}
        </Button>
      )}
    </li>
  );
}

/**
 * A learner's workplace history for the class's trainers (ADR 0557): the stored check runs, newest first, with
 * what changed since the run before, and the class events waiting for (or sent at) the learner's next session.
 * A new `reloadKey` (the newest run's time in the overview) reads it again.
 */
export function WorkplaceHistory({
  token,
  classId,
  projectId,
  reloadKey,
  onWithdrawn,
}: {
  token: string;
  /** The class, for its trainers: waiting events can be withdrawn. Without it, read-only (the learner's own view). */
  classId?: string;
  projectId: string;
  reloadKey: string;
  /** A waiting event was withdrawn (the overview's count). */
  onWithdrawn?: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [view, setView] = useState<WorkplaceHistoryView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    () => api.labWorkplaceHistory(token, projectId).then(setView, (e) => setError(errorText(e))),
    [token, projectId, errorText],
  );
  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  async function more(before: number) {
    try {
      const page = await api.labWorkplaceHistory(token, projectId, before);
      setView((prev) => (prev ? { ...prev, runs: [...prev.runs, ...page.runs], next: page.next } : page));
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function cancel(item: WorkplaceQueuedEventView, classId: string) {
    const question = t("lab.workplaceHistory.confirmCancel", { event: item.title || item.name });
    if (!(await askConfirm(question, { confirm: t("lab.workplaceHistory.cancel") }))) return;
    try {
      await api.labTasks(token).cancelQueuedWorkplaceEvent(classId, item.id);
      onWithdrawn?.();
      await load();
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (!view) return <ErrorText error={error} />;
  const next = view.next;
  return (
    <div className="space-y-3" data-testid="workplace-history">
      {view.queued.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-medium">{t("lab.workplaceHistory.queuedTitle")}</p>
          <ul className="space-y-1">
            {view.queued.map((q) => (
              <QueuedEntry key={q.id} item={q} onCancel={classId ? () => void cancel(q, classId) : undefined} />
            ))}
          </ul>
        </div>
      )}
      {view.runs.length ? (
        <ul className="space-y-2">
          {view.runs.map((r) => (
            <RunEntry key={r.id} run={r} />
          ))}
        </ul>
      ) : (
        <p className="text-xs text-slate-500">{t("lab.workplaceHistory.empty")}</p>
      )}
      {next && (
        <Button type="button" variant="secondary" className="text-xs" onClick={() => void more(next)}>
          {t("lab.workplaceHistory.more")}
        </Button>
      )}
      <ErrorText error={error} />
    </div>
  );
}
