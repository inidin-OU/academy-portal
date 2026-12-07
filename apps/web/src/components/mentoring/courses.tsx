"use client";
/** A mentoring workspace's courses: assigned by the mentor or suggested by the mentee, with each one's progress. */

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  topics,
  type MentoringCourseAssignment,
  type MentoringEvent,
  type MentoringWorkspace,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTopic } from "@/lib/realtime";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, ErrorText } from "@/components/ui";
import { CourseCover } from "@/components/course-cover";
import { AssignCourseDialog } from "./assign-course";
import { ProgressBar, usePlan } from "./plan";

/**
 * Courses the two take on: the mentor assigns (and so gives access), the mentee suggests. Each card
 * shows how far its person is in that course, nothing else of their learning.
 */
export function WorkspaceCourses({ workspace: w }: { workspace: MentoringWorkspace }) {
  const { session } = useAuth();
  const { t, day, relative } = useI18n();
  const errorText = useErrorText();
  const { plan } = usePlan(w.id);
  const [list, setList] = useState<MentoringCourseAssignment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const token = session?.token;
  const mentor = w.role === "mentor";
  const active = w.status === "active";
  const people = new Map([w.mentor, w.mentee].map((p) => [p.id, p]));

  const load = useCallback(() => {
    if (token)
      api
        .mentoringCourses(token, w.id)
        .list()
        .then((r) => setList(r.assignments))
        .catch((e) => setError(errorText(e)));
  }, [token, w.id, errorText]);
  useEffect(load, [load]);
  useTopic(session ? topics.user(session.user.tenantId, session.user.id) : null, (d) => {
    const e = d as MentoringEvent;
    if (e.kind === "mentoring.courses" && e.workspaceId === w.id) load();
  });

  if (!session || !token) return null;
  const actions = api.mentoringCourses(token, w.id);
  const run = async (fn: () => Promise<{ assignments: MentoringCourseAssignment[] }>) => {
    setError(null);
    try {
      setList((await fn()).assignments);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };
  const milestones = new Map((plan?.milestones ?? []).map((m) => [m.id, m]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <p className="min-w-0 flex-1 text-sm text-[#5b6b84]">
          {mentor ? t("mentoring.courses.introMentor") : t("mentoring.courses.intro")}
        </p>
        {active && (
          <Button onClick={() => setAdding(true)}>
            {mentor ? t("mentoring.courses.assign") : t("mentoring.courses.suggest")}
          </Button>
        )}
      </div>
      {!adding && <ErrorText error={error} />}
      {adding && (
        <AssignCourseDialog
          workspace={w}
          milestones={plan?.milestones ?? []}
          error={error}
          onClose={() => setAdding(false)}
          onAssign={(body) => run(() => actions.assign(body))}
        />
      )}

      {list === null ? (
        <p className="text-sm text-[#5b6b84]">{t("common.loading")}</p>
      ) : list.length === 0 ? (
        <p className="rounded-xl border border-[#e1e8f3] bg-white p-4 text-sm text-[#5b6b84]">
          {mentor ? t("mentoring.courses.emptyMentor") : t("mentoring.courses.empty")}
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="mentoring-courses">
          {list.map((a, i) => {
            const who = people.get(a.assigneeId);
            const mine = a.assigneeId === session.user.id;
            const ms = a.milestoneId ? milestones.get(a.milestoneId) : undefined;
            const suggestion = a.status === "suggested";
            return (
              <li
                key={a.id}
                className={`flex flex-col overflow-hidden rounded-xl border bg-white ${suggestion ? "border-dashed border-[#cfd9e8]" : "border-[#e1e8f3]"}`}
              >
                <div className="relative">
                  <CourseCover coverUrl={a.course.coverUrl} index={i} className="h-24" />
                  <span className="absolute bottom-2 left-2 rounded-full bg-black/45 px-2 py-0.5 text-[11px] font-semibold text-white">
                    {badgeText(t, a, mine ? t("mentoring.tasks.me") : (who?.name ?? ""))}
                  </span>
                </div>
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <h3 className="font-semibold break-words">{a.course.title}</h3>
                  {!suggestion && (
                    <>
                      <ProgressBar
                        value={a.progress}
                        label={t("mentoring.courses.progressOf", { title: a.course.title })}
                      />
                      <p className="text-xs text-[#5b6b84] tabular-nums">{progressText(t, a, relative)}</p>
                    </>
                  )}
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {a.dueOn && (
                      <span className="rounded-full bg-[#eef3fa] px-2 py-0.5 text-[#3d4f6b]">
                        {t("mentoring.tasks.due", { date: day(a.dueOn) })}
                      </span>
                    )}
                    {ms && <span className="rounded-full bg-teal-50 px-2 py-0.5 text-teal-800">{ms.title}</span>}
                  </div>
                  <div className="mt-auto flex flex-wrap gap-2 pt-1">
                    {mine && !suggestion && (
                      <Link
                        href={`/courses/${a.course.id}`}
                        className="inline-flex min-h-9 items-center rounded-lg bg-teal-500 px-3 text-sm font-semibold text-[#06211f] hover:bg-teal-600 hover:text-white"
                      >
                        {openLabel(t, a.progress)}
                      </Link>
                    )}
                    {active && mentor && suggestion && (
                      <Button onClick={() => run(() => actions.update(a.id, { assign: true }))}>
                        {t("mentoring.courses.accept")}
                      </Button>
                    )}
                    {active && (mentor || (suggestion && a.createdBy === session.user.id)) && (
                      <Button variant="ghost" onClick={() => run(() => actions.remove(a.id))}>
                        {suggestion && !mentor ? t("mentoring.courses.withdraw") : t("common.remove")}
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {mentor && list && list.length > 0 && (
        <p className="text-xs text-[#5b6b84]">{t("mentoring.courses.removeHint")}</p>
      )}
    </div>
  );
}

type T = ReturnType<typeof useI18n>["t"];

/** The card's corner badge: a suggestion, or whose course it is (`name` already resolved, "me" or the person). */
function badgeText(t: T, a: MentoringCourseAssignment, name: string): string {
  return a.status === "suggested" ? t("mentoring.courses.suggested") : t("mentoring.courses.forName", { name });
}

/** The progress line under the bar: finished, how far and when last active, or not started. */
function progressText(t: T, a: MentoringCourseAssignment, relative: ReturnType<typeof useI18n>["relative"]): string {
  if (a.progress === 100) return t("mentoring.courses.finished");
  return a.lastActivityAt
    ? t("mentoring.courses.progress", { progress: a.progress, when: relative(a.lastActivityAt) })
    : t("mentoring.courses.notStarted");
}

/** The open link's label by progress: start, open (finished) or continue. */
function openLabel(t: T, progress: number): string {
  if (progress === 0) return t("mentoring.courses.start");
  return progress === 100 ? t("mentoring.courses.open") : t("mentoring.courses.continue");
}
