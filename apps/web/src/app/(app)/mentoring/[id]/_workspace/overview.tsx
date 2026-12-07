"use client";
/**
 * The overview area of a mentoring workspace: the goal (edited in a window), the plan summary, the numbers, the
 * latest next steps and archiving. Its own part because it holds its own edit state.
 */
import { useState } from "react";
import type { MentoringWorkspace } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, ErrorText, Field, Input, Textarea } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";
import { FormDialog } from "@/components/form-dialog";
import { PlanSummary } from "@/components/mentoring/plan";
import { NextSession, Panel } from "./panel";

/** The workspace's start page: goal, plan, numbers and next steps; the mentor archives or reopens it here. */
export function Overview({
  workspace: w,
  onChange,
  onPlan,
  onOpen,
}: {
  workspace: MentoringWorkspace;
  onChange: (w: MentoringWorkspace) => void;
  onPlan: () => void;
  onOpen: (tab: "tasks" | "milestones") => void;
}) {
  const { session } = useAuth();
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(w.title);
  const [goal, setGoal] = useState(w.goal);
  const [error, setError] = useState<string | null>(null);
  if (!session) return null;
  const active = w.status === "active";
  const other = w.role === "mentor" ? w.mentee : w.mentor;
  // The latest appointment with notes: its next steps are what the mentee works on now.
  const lastNotes = w.bookings.find((b) => b.notes && b.notes.actionItems.length > 0)?.notes;

  async function save(body: Parameters<typeof api.updateMentoringWorkspace>[2]) {
    setError(null);
    try {
      const { workspace } = await api.updateMentoringWorkspace(session!.token, w.id, body);
      onChange(workspace);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  }

  return (
    <div className="space-y-4">
      <ErrorText error={error} />
      <Panel>
        {/* Title and goal are changed in a window (no form in the page). */}
        <FormDialog
          open={editing}
          onClose={() => (setEditing(false), setTitle(w.title), setGoal(w.goal), setError(null))}
          title={t("mentoring.workspace.edit")}
          onSubmit={() => save({ title, goal })}
          submitLabel={t("common.save")}
          error={error}
          dirty={title !== w.title || goal !== w.goal}
        >
          <div className="space-y-3">
            <Field label={t("mentoring.workspace.titleLabel")}>
              <Input
                value={title}
                maxLength={200}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("mentoring.workspace.titleFallback", { mentor: w.mentor.name, mentee: w.mentee.name })}
              />
            </Field>
            <Field label={t("mentoring.workspace.goalLabel")}>
              <Textarea
                rows={3}
                maxLength={2000}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder={t("mentoring.workspace.goalPlaceholder")}
              />
            </Field>
          </div>
        </FormDialog>
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold tracking-wide text-[#5b6b84] uppercase">
              {t("mentoring.workspace.goalLabel")}
            </p>
            <p className={`mt-1 whitespace-pre-line ${w.goal ? "text-lg font-semibold" : "text-sm text-[#5b6b84]"}`}>
              {w.goal || t("mentoring.workspace.goalEmpty")}
            </p>
          </div>
          {active && (
            <Button
              variant="secondary"
              onClick={() => (setTitle(w.title), setGoal(w.goal), setError(null), setEditing(true))}
            >
              {t("mentoring.workspace.edit")}
            </Button>
          )}
        </div>
      </Panel>

      <PlanSummary workspace={w} onOpen={onOpen} />

      <div className="grid gap-4 md:grid-cols-2">
        <div className="xl:hidden">
          <NextSession workspace={w} onPlan={onPlan} />
        </div>
        <Panel title={t("mentoring.workspace.statsTitle")}>
          <dl className="grid grid-cols-3 gap-2 text-center">
            {[
              [t("mentoring.workspace.held"), String(w.sessionsHeld)],
              [t("mentoring.workspace.planned"), String(w.sessionsPlanned)],
              [t("mentoring.workspace.sinceShort"), date(w.createdAt)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-[#f4f7fb] px-2 py-3">
                <dt className="text-xs text-[#5b6b84]">{k}</dt>
                <dd className="mt-0.5 font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </Panel>
        {lastNotes && (
          <Panel title={t("mentoring.workspace.stepsTitle")}>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {lastNotes.actionItems.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </Panel>
        )}
      </div>

      {w.role === "mentor" && (
        <Panel>
          {active ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-[#5b6b84]">{t("mentoring.workspace.archiveHint")}</p>
              <Button
                variant="secondary"
                onClick={async () => {
                  if (
                    await askConfirm(t("mentoring.workspace.archiveConfirm", { name: other.name }), {
                      confirm: t("mentoring.workspace.archiveYes"),
                    })
                  )
                    void save({ status: "archived" });
                }}
              >
                {t("mentoring.workspace.archive")}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-[#5b6b84]">{t("mentoring.workspace.reopenHint")}</p>
              <Button variant="secondary" onClick={() => save({ status: "active" })}>
                {t("mentoring.workspace.reopen")}
              </Button>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
