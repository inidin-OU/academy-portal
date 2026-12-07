"use client";

import { useCallback, useEffect, useState } from "react";
import type { LabMilestoneCheck, LabMilestoneView, LabProject } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { Badge, Button, ErrorText } from "../ui";

/**
 * A project's milestones in the lab (ADR 0190): check one in the running session with its tests,
 * see what each test saw, and go back to the checkpoint a passed check kept.
 */
export function LabMilestones({
  token,
  project,
  beforeCheck,
  onProject,
}: {
  token: string;
  project: LabProject;
  beforeCheck: () => Promise<void>;
  onProject: (p: LabProject) => void;
}) {
  const { t, relative } = useI18n();
  const errorText = useErrorText();
  const [milestones, setMilestones] = useState<LabMilestoneView[] | null>(null);
  const [checks, setChecks] = useState<Record<string, LabMilestoneCheck>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .labMilestones(token)
      .list(project.id)
      .then(
        (r) => setMilestones(r.milestones),
        (e) => setError(errorText(e)),
      );
  }, [token, project.id, errorText]);
  useEffect(load, [load]);

  async function act(what: string, fn: () => Promise<void>) {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  if (!milestones || milestones.length === 0) return error ? <ErrorText error={error} /> : null;
  return (
    <section
      className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800"
      data-testid="lab-milestones"
    >
      <div>
        <h2 className="font-semibold">{t("lab.milestones.title")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t("lab.milestones.hint")}</p>
      </div>
      <ErrorText error={error} />
      <ol className="space-y-3">
        {milestones.map((m, i) => {
          const check = checks[m.key];
          return (
            <li
              key={m.key}
              className="space-y-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-900"
              data-testid="lab-milestone"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium break-words">
                    {i + 1}. {m.title}
                  </p>
                  {m.goal && <p className="text-sm text-slate-600 dark:text-slate-400">{m.goal}</p>}
                </div>
                {m.lastCheck ? (
                  <Badge tone={m.lastCheck.passed ? "green" : "amber"}>
                    {m.lastCheck.passed ? t("lab.milestones.passed") : t("lab.milestones.failed")}
                  </Badge>
                ) : (
                  <Badge>{t("lab.milestones.open")}</Badge>
                )}
              </div>
              <p className="text-xs text-slate-500">
                {t("lab.milestones.tests", { count: m.tests })}
                {m.checkpoint && ` · ${t("lab.milestones.kept", { when: relative(m.checkpoint.at) })}`}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  className="text-xs"
                  disabled={busy !== null}
                  onClick={() =>
                    void act(`check:${m.key}`, async () => {
                      await beforeCheck();
                      const { check } = await api.labMilestones(token).check(project.id, m.key);
                      setChecks((c) => ({ ...c, [m.key]: check }));
                      load();
                    })
                  }
                >
                  {busy === `check:${m.key}` ? t("lab.milestones.checking") : t("lab.milestones.check")}
                </Button>
                {m.checkpoint && (
                  <Button
                    type="button"
                    variant="secondary"
                    className="text-xs"
                    disabled={busy !== null}
                    onClick={async () => {
                      if (!(await askConfirm(t("lab.milestones.restoreConfirm", { title: m.title })))) return;
                      await act(`restore:${m.key}`, async () => {
                        onProject((await api.labMilestones(token).restore(project.id, m.key)).project);
                        load();
                      });
                    }}
                  >
                    {t("lab.milestones.restore")}
                  </Button>
                )}
              </div>
              {check?.git && (
                <p className="text-xs text-slate-600 dark:text-slate-400" data-testid="lab-milestone-tag">
                  {check.git.tag && !check.git.note
                    ? t("lab.milestones.tagged", { tag: check.git.tag })
                    : (check.git.note ?? "")}
                </p>
              )}
              {check && (
                <ul className="space-y-1 text-sm" data-testid="lab-milestone-results">
                  {check.results.map((r) => (
                    <li key={r.key}>
                      <details>
                        <summary className="cursor-pointer">
                          <span
                            className={
                              r.passed ? "text-green-700 dark:text-green-400" : "text-red-700 dark:text-red-400"
                            }
                            aria-hidden
                          >
                            {r.passed ? "✓" : "✗"}
                          </span>{" "}
                          <span className="sr-only">
                            {r.passed ? t("lab.milestones.passed") : t("lab.milestones.failed")}:{" "}
                          </span>
                          {r.title}
                          {r.detail && <span className="text-slate-500"> · {r.detail}</span>}
                        </summary>
                        {r.output && (
                          <pre className="mt-1 max-h-60 overflow-auto rounded-lg bg-slate-950 p-2 text-xs whitespace-pre-wrap text-slate-100">
                            {r.output}
                          </pre>
                        )}
                      </details>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
