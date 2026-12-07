"use client";

import { useEffect, useState } from "react";
import type { MentoringCourseRef, MentoringMilestone, MentoringWorkspace } from "@academy/contracts";
import { FormDialog } from "@/components/form-dialog";
import { CourseCover } from "@/components/course-cover";
import { Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** Picks a published course of the organisation, searched by title. */
function CoursePicker({
  workspaceId,
  onPick,
  picked,
}: {
  workspaceId: string;
  picked: MentoringCourseRef | null;
  onPick: (c: MentoringCourseRef) => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [options, setOptions] = useState<MentoringCourseRef[] | null>(null);
  const token = session?.token;
  useEffect(() => {
    if (!token) return;
    const timer = setTimeout(() => {
      api
        .mentoringCourses(token, workspaceId)
        .options(q)
        .then(
          (r) => setOptions(r.courses),
          () => setOptions([]),
        );
    }, 250);
    return () => clearTimeout(timer);
  }, [token, workspaceId, q]);
  return (
    <div className="space-y-2">
      <Field label={t("mentoring.courses.search")}>
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("mentoring.courses.searchPlaceholder")}
        />
      </Field>
      <ul
        className="max-h-64 divide-y divide-[#e1e8f3] overflow-y-auto rounded-lg border border-[#e1e8f3]"
        role="listbox"
        aria-label={t("mentoring.courses.choices")}
      >
        {options === null ? (
          <li className="p-3 text-sm text-[#5b6b84]">{t("common.loading")}</li>
        ) : options.length === 0 ? (
          <li className="p-3 text-sm text-[#5b6b84]">{t("mentoring.courses.noOptions")}</li>
        ) : (
          options.map((c) => (
            <li key={c.id} role="option" aria-selected={picked?.id === c.id}>
              <button
                type="button"
                onClick={() => onPick(c)}
                className={`flex w-full items-center gap-3 px-3 py-2 text-left text-sm ${picked?.id === c.id ? "bg-teal-50 font-semibold text-teal-800" : "hover:bg-[#f4f7fb]"}`}
              >
                <span className="w-14 shrink-0 overflow-hidden rounded">
                  <CourseCover coverUrl={c.coverUrl} className="h-9" />
                </span>
                <span className="min-w-0 truncate">{c.title}</span>
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

/**
 * Assign a course (the mentor, which gives access) or suggest one (the mentee), in a window: the
 * course, for whom, an optional milestone and due date. It closes once saved.
 */
export function AssignCourseDialog({
  workspace: w,
  milestones,
  error,
  onClose,
  onAssign,
}: {
  workspace: MentoringWorkspace;
  milestones: MentoringMilestone[];
  error: string | null;
  onClose: () => void;
  /** True when saved. */
  onAssign: (body: {
    courseId: string;
    assigneeId: string;
    milestoneId: string | null;
    dueOn: string | null;
  }) => Promise<boolean>;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const [picked, setPicked] = useState<MentoringCourseRef | null>(null);
  const [assignee, setAssignee] = useState(w.mentee.id);
  const [milestone, setMilestone] = useState("");
  const [due, setDue] = useState("");
  const mentor = w.role === "mentor";
  const people = new Map([w.mentor, w.mentee].map((p) => [p.id, p]));
  const me = session?.user.id;
  const label = mentor ? t("mentoring.courses.assign") : t("mentoring.courses.suggest");
  return (
    <FormDialog
      open
      onClose={onClose}
      size="lg"
      title={label}
      error={error}
      dirty={!!picked}
      submitLabel={label}
      submitDisabled={!picked}
      onSubmit={() =>
        picked
          ? onAssign({ courseId: picked.id, assigneeId: assignee, milestoneId: milestone || null, dueOn: due || null })
          : false
      }
    >
      <CoursePicker workspaceId={w.id} picked={picked} onPick={setPicked} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t("mentoring.tasks.for")}>
          <select
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
            className="min-h-10 rounded-lg border border-[#e1e8f3] bg-white px-2 text-sm"
          >
            <option value={w.mentee.id}>{w.mentee.id === me ? t("mentoring.tasks.me") : w.mentee.name}</option>
            <option value={w.mentor.id}>{w.mentor.id === me ? t("mentoring.tasks.me") : w.mentor.name}</option>
          </select>
        </Field>
        {milestones.length > 0 && (
          <Field label={t("mentoring.tasks.milestone")}>
            <select
              value={milestone}
              onChange={(e) => setMilestone(e.target.value)}
              className="min-h-10 max-w-56 rounded-lg border border-[#e1e8f3] bg-white px-2 text-sm"
            >
              <option value="">{t("mentoring.tasks.noMilestone")}</option>
              {milestones.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label={t("mentoring.tasks.dueLabel")}>
          <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="w-40" />
        </Field>
      </div>
      {mentor && (
        <p className="text-xs text-[#5b6b84]">
          {t("mentoring.courses.accessHint", { name: people.get(assignee)?.name ?? "" })}
        </p>
      )}
    </FormDialog>
  );
}
