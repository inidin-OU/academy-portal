"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type {
  CourseBranchPoint,
  CourseBranchProgress,
  CourseDetail,
  CourseModule,
  CourseProgress,
  LearningObject,
} from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Icon } from "@/components/live-room/shell";
import { readChoice, writeChoice } from "@/lib/device-storage";

/** A small layout setting (the side panel's tab): for this session, on this device only when asked (ADR 0314). */
export function useStoredState<T extends string>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    const stored = readChoice(key);
    if (stored) setValue(stored as T);
  }, [key]);
  const set = (v: T) => {
    setValue(v);
    writeChoice(key, v);
  };
  return [value, set];
}

/** The course's progress as a teal bar. */
function ProgressBar({ percent }: { percent: number }) {
  const { t } = useI18n();
  return (
    <div
      className="h-1.5 shrink-0 overflow-hidden rounded-full bg-[#e1e8f3]"
      role="img"
      aria-label={t("learn.percentDone", { percent })}
    >
      <div className="h-full bg-teal-500 transition-all" style={{ width: `${percent}%` }} />
    </div>
  );
}

/**
 * The course's lessons, to jump between them, with the progress bar: the side panel's "Course" tab. Deep dives
 * and choices (ADR 0559) stand indented under the lesson or module they branch off, saying what they are.
 */
export function LessonOutline({
  course,
  currentId,
  done,
  progress,
  base = "/learn",
}: {
  course: CourseDetail;
  currentId: string;
  done: Set<string>;
  progress: Pick<CourseProgress, "percentComplete" | "branches">;
  base?: string;
}) {
  const { t } = useI18n();
  const percent = progress.percentComplete;
  const item = (lo: LearningObject) => (
    <OutlineItem key={lo.id} course={course} item={lo} currentId={currentId} done={done} base={base} />
  );
  const branches = (moduleId: string, lessonId: string | null) =>
    (course.branchPoints ?? [])
      .filter((p) => p.anchor.moduleId === moduleId && p.anchor.learningObjectId === lessonId)
      .map((p) => (
        <OutlineBranch key={p.id} point={p} mine={progress.branches ?? []} item={item} currentId={currentId} />
      ));
  const deep = (course.branchPoints ?? []).filter((p) => p.kind === "deepening");
  const deepDone = deep.filter((p) =>
    progress.branches?.some((b) => b.branchPointId === p.id && b.completedWayIds.length),
  ).length;
  return (
    <nav aria-label={t("learn.outline")} className="space-y-4 p-3">
      <div className="space-y-2 px-1">
        <p className="text-xs text-[#5b6b84]">{t("learn.percentDone", { percent })}</p>
        <ProgressBar percent={percent} />
        {deep.length > 0 && (
          <p className="text-xs text-[#5b6b84]">
            {t("learn.branches.deepDivesDone", { done: deepDone, count: deep.length })}
          </p>
        )}
      </div>
      {course.modules.map((m) => (
        <div key={m.id}>
          <h3 className="mb-1 px-1 text-xs font-semibold tracking-wide text-[#5b6b84] uppercase">{m.title}</h3>
          <ul className="space-y-0.5">
            {m.learningObjects.map((lo) => [item(lo), ...branches(m.id, lo.id)])}
            {branches(m.id, null)}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** One lesson in the outline: done or not, the current one marked. */
function OutlineItem({
  course,
  item,
  currentId,
  done,
  base,
}: {
  course: CourseDetail;
  item: LearningObject;
  currentId: string;
  done: Set<string>;
  base: string;
}) {
  const { t } = useI18n();
  return (
    <li>
      <Link
        href={`${base}/${course.id}/${item.id}`}
        aria-current={item.id === currentId ? "page" : undefined}
        className={`flex items-center gap-2.5 rounded-xl px-2 py-2 text-sm transition ${
          item.id === currentId ? "bg-teal-50 font-medium text-[#142c50]" : "text-[#3d4f6b] hover:bg-[#eef3fa]"
        }`}
      >
        <span
          className={`grid size-5 shrink-0 place-items-center rounded-full border ${done.has(item.id) ? "border-teal-500 bg-teal-500 text-[#06211f]" : "border-[#c9d5e6]"}`}
          aria-label={done.has(item.id) ? t("learn.completed") : t("learn.notCompleted")}
          role="img"
        >
          {done.has(item.id) && <Icon name="check" className="size-3" />}
        </span>
        <span className="truncate">{item.title}</span>
      </Link>
    </li>
  );
}

/**
 * A deep dive or choice in the outline, indented and named in words (not by indent or colour alone): what it is,
 * whether it counts, and its lessons – for a choice per way, saying which the person chose.
 */
function OutlineBranch({
  point,
  mine,
  item,
  currentId,
}: {
  point: CourseBranchPoint;
  mine: CourseBranchProgress[];
  item: (lo: LearningObject) => ReactNode;
  currentId: string;
}) {
  const { t } = useI18n();
  const b = mine.find((x) => x.branchPointId === point.id);
  const need = Math.min(point.minCount ?? 1, point.ways.length);
  const taken = new Set([...(b?.chosenWayIds ?? []), ...(b?.completedWayIds ?? [])]).size;
  return (
    <li className="ml-3 border-l-2 border-violet-300 pl-2">
      {/* Open while the person is in it. */}
      <details open={point.ways.some((w) => w.learningObjects.some((lo) => lo.id === currentId)) || undefined}>
        <summary className="cursor-pointer rounded-lg px-1 py-1.5 text-xs text-[#3d4f6b]">
          <span className="font-semibold">
            {point.kind === "deepening"
              ? t("learn.branches.outlineDeepening", { title: point.ways[0]!.title })
              : t("learn.branches.outlineChoice", { title: point.title || t("learn.branches.choiceUntitled") })}
          </span>{" "}
          ·{" "}
          {point.kind === "deepening"
            ? t("learn.branches.voluntary")
            : taken < need
              ? t("learn.branches.choiceOpen", { taken, need })
              : t("learn.branches.choiceDone")}
        </summary>
        {point.ways.map((w) => (
          <div key={w.id}>
            {point.kind === "choice" && (
              <p className="px-1 pt-1 text-xs text-[#5b6b84]">
                {w.title}
                {b?.chosenWayIds.includes(w.id) && ` · ${t("learn.branches.chosen")}`}
              </p>
            )}
            <ul className="space-y-0.5">{w.learningObjects.map((lo) => item(lo))}</ul>
          </div>
        ))}
      </details>
    </li>
  );
}

/** Facts about the course and this lesson: the side panel's "Info" tab. */
export function LessonInfo({
  course,
  module,
  lesson,
  index,
  count,
  doneCount,
  percent,
}: {
  course: CourseDetail;
  module: CourseModule | undefined;
  lesson: LearningObject;
  index: number;
  count: number;
  doneCount: number;
  percent: number;
}) {
  const { t, maybe, date } = useI18n();
  const live = typeof lesson.content.liveSessionId === "string" ? lesson.content.liveSessionId : null;
  return (
    <div className="space-y-5 p-4 text-sm">
      <div>
        <Link href={`/courses/${course.id}`} className="font-semibold text-[#142c50] hover:underline">
          {course.title}
        </Link>
        {course.summary && <p className="mt-1 text-[#5b6b84]">{course.summary}</p>}
      </div>
      <div className="space-y-2">
        <p className="flex justify-between gap-3">
          <span className="text-[#5b6b84]">{t("learn.room.progress")}</span>
          <span className="font-medium tabular-nums">{t("learn.room.doneOf", { done: doneCount, count })}</span>
        </p>
        <ProgressBar percent={percent} />
      </div>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2">
        {module && (
          <>
            <dt className="text-[#5b6b84]">{t("learn.room.module")}</dt>
            <dd className="min-w-0 break-words">{module.title}</dd>
          </>
        )}
        <dt className="text-[#5b6b84]">{t("learn.room.lesson")}</dt>
        <dd className="min-w-0 break-words">
          {lesson.title}
          <span className="block text-xs text-[#5b6b84]">{t("learn.room.position", { index: index + 1, count })}</span>
        </dd>
        <dt className="text-[#5b6b84]">{t("learn.room.kind")}</dt>
        <dd>{maybe(`common.types.${lesson.type}`) ?? lesson.type.replace("_", " ")}</dd>
        {lesson.durationSeconds > 0 && (
          <>
            <dt className="text-[#5b6b84]">{t("learn.room.duration")}</dt>
            <dd>{t("common.minutes", { count: Math.max(1, Math.round(lesson.durationSeconds / 60)) })}</dd>
          </>
        )}
        {course.dueAt && (
          <>
            <dt className="text-[#5b6b84]">{t("learn.room.due")}</dt>
            <dd>{date(course.dueAt)}</dd>
          </>
        )}
      </dl>
      {live && (
        <p className="rounded-xl bg-[#eef3fa] px-3 py-2.5 text-[#3d4f6b]">
          {t("learn.recordedLive")}{" "}
          <Link href={`/live/${live}`} className="font-medium text-brand-600 hover:underline">
            {t("learn.liveLink")}
          </Link>
        </p>
      )}
    </div>
  );
}
