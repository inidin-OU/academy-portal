"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import type {
  CourseBranchPoint,
  CourseBranchProgress,
  CourseDetail,
  CourseModule,
  CourseProgress,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { offersAt, type RoomPath } from "@/lib/course-path";

// What learners see of deep dives and choices (ADR 0559): the offer where a branch hangs, a band inside one, and
// the choice's buttons.

const minutes = (m: CourseModule) =>
  Math.max(1, Math.round(m.learningObjects.reduce((n, lo) => n + lo.durationSeconds, 0) / 60));

/** How many ways a choice needs, never more than it has. */
export const needOf = (p: CourseBranchPoint) => Math.min(p.minCount ?? 1, p.ways.length);

/** Inside a deep dive or a way: what it is, where in it, and the way back to the main path. */
export function BranchBand({ path, href }: { path: RoomPath; href: (lessonId: string) => string }) {
  const { t } = useI18n();
  if (!path.branch) return null;
  const { point, way, back } = path.branch;
  // Where in the way, not in the whole path (a chosen way is part of the person's path).
  const where = {
    index: way.learningObjects.findIndex((lo) => lo.id === path.lo?.id) + 1,
    count: way.learningObjects.length,
  };
  return (
    <div
      role="note"
      className="mb-4 flex flex-col gap-2 rounded-xl border-l-4 border-violet-400 bg-violet-50 px-4 py-3 text-sm text-[#2b2350] sm:flex-row sm:items-center sm:justify-between dark:bg-violet-950/40 dark:text-violet-100"
    >
      <span>
        {point.kind === "deepening"
          ? t("learn.branches.bandDeepening", { title: way.title, ...where })
          : t("learn.branches.bandWay", { title: way.title, ...where })}
      </span>
      {back && (
        <Link href={href(back.id)} className="font-semibold underline underline-offset-2">
          {t("learn.branches.backToMain")}
        </Link>
      )}
    </div>
  );
}

/**
 * Below a lesson: the deep dives and choices that branch off after it, if any, offered while it is read. Links stay in the room the
 * lesson is shown in (the portal's or an LMS's).
 */
export function RoomOffers({
  course,
  progress,
  lessonId,
  onChosen,
}: {
  course: CourseDetail;
  progress: CourseProgress;
  lessonId: string;
  onChosen: () => void;
}) {
  const { session } = useAuth();
  const pathname = usePathname();
  const points = offersAt(course, lessonId);
  if (!session || !points.length) return null;
  return (
    <div className="max-h-[45%] shrink-0 overflow-y-auto">
      <BranchOffers
        points={points}
        branches={progress.branches ?? []}
        token={session.token}
        href={(id) => pathname.replace(/[^/]+$/, id)}
        onChosen={onChosen}
      />
    </div>
  );
}

/**
 * The deep dives and choices that branch off after this lesson, below its content. Going on with the main path
 * stays the footer's button; these are offers beside it.
 */
export function BranchOffers({
  points,
  branches,
  token,
  href,
  onChosen,
}: {
  points: CourseBranchPoint[];
  branches: CourseBranchProgress[];
  token: string;
  href: (lessonId: string) => string;
  onChosen: () => void;
}) {
  const { t } = useI18n();
  if (!points.length) return null;
  return (
    <section aria-label={t("learn.branches.offers")} className="space-y-3">
      {points.map((p) =>
        p.kind === "deepening" ? (
          <DeepDiveOffer key={p.id} point={p} branches={branches} href={href} />
        ) : (
          <ChoiceOffer key={p.id} point={p} branches={branches} token={token} href={href} onChosen={onChosen} />
        ),
      )}
    </section>
  );
}

function DeepDiveOffer({
  point,
  branches,
  href,
}: {
  point: CourseBranchPoint;
  branches: CourseBranchProgress[];
  href: (lessonId: string) => string;
}) {
  const { t } = useI18n();
  const way = point.ways[0]!;
  const first = way.learningObjects[0];
  const done = branches.find((b) => b.branchPointId === point.id)?.completedWayIds.includes(way.id);
  return (
    <div className="rounded-2xl border border-violet-200 bg-white p-4 dark:border-violet-800 dark:bg-slate-900">
      <p className="text-xs font-semibold tracking-wide text-violet-700 uppercase dark:text-violet-300">
        {t("learn.branches.offerTitle")}
        {way.recommended && (
          <span className="ml-2 rounded-full bg-violet-100 px-2 py-0.5 normal-case dark:bg-violet-900">
            {t("learn.branches.recommended")}
          </span>
        )}
      </p>
      <h3 className="mt-1 text-base font-semibold">{way.title}</h3>
      {way.teaser && <p className="mt-1 text-sm text-[#3d4f6b] dark:text-slate-300">{way.teaser}</p>}
      <p className="mt-1 text-xs text-[#5b6b84]">
        {t("learn.branches.size", { lessons: way.learningObjects.length, minutes: minutes(way) })} ·{" "}
        {t("learn.branches.voluntary")}
      </p>
      {first && (
        <Link
          href={href(first.id)}
          className="mt-3 inline-flex min-h-11 items-center rounded-full border border-violet-400 px-4 text-sm font-semibold text-violet-800 hover:bg-violet-50 max-sm:w-full max-sm:justify-center dark:text-violet-200 dark:hover:bg-violet-950"
        >
          {done ? t("learn.branches.again") : t("learn.branches.start")}
        </Link>
      )}
    </div>
  );
}

function ChoiceOffer({
  point,
  branches,
  token,
  href,
  onChosen,
}: {
  point: CourseBranchPoint;
  branches: CourseBranchProgress[];
  token: string;
  href: (lessonId: string) => string;
  onChosen: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const mine = branches.find((b) => b.branchPointId === point.id);
  const chosen = new Set(mine?.chosenWayIds ?? []);
  const completed = new Set(mine?.completedWayIds ?? []);
  const choose = async (wayId: string, yes: boolean, first?: string) => {
    setError(null);
    try {
      await api.chooseWay(token, point.ways[0]!.courseId, wayId, yes);
      onChosen();
      if (yes && first) router.push(href(first));
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <div className="rounded-2xl border border-violet-200 bg-white p-4 dark:border-violet-800 dark:bg-slate-900">
      <p className="text-xs font-semibold tracking-wide text-violet-700 uppercase dark:text-violet-300">
        {t("learn.branches.choiceNeed", { need: needOf(point), of: point.ways.length })}
      </p>
      <h3 className="mt-1 text-base font-semibold">{point.title || t("learn.branches.choiceUntitled")}</h3>
      <ul className="mt-3 space-y-2">
        {point.ways.map((w) => {
          const first = w.learningObjects[0];
          return (
            <li
              key={w.id}
              className="flex flex-col gap-2 rounded-xl bg-[#f5f8fc] p-3 sm:flex-row sm:items-center sm:justify-between dark:bg-slate-800"
            >
              <span className="min-w-0">
                <span className="font-medium">{w.title}</span>
                <span className="block text-xs text-[#5b6b84]">
                  {t("learn.branches.size", { lessons: w.learningObjects.length, minutes: minutes(w) })}
                  {completed.has(w.id) && ` · ${t("learn.completed")}`}
                </span>
              </span>
              {chosen.has(w.id) ? (
                <span className="flex flex-wrap gap-2">
                  {first && (
                    <Link
                      href={href(first.id)}
                      className="inline-flex min-h-11 items-center rounded-full bg-teal-500 px-4 text-sm font-semibold text-[#06211f] max-sm:flex-1 max-sm:justify-center"
                    >
                      {t("learn.branches.continueWay")}
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => void choose(w.id, false)}
                    className="min-h-11 rounded-full px-3 text-sm underline"
                  >
                    {t("learn.branches.unchoose")}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void choose(w.id, true, first?.id)}
                  className="min-h-11 rounded-full border border-violet-400 px-4 text-sm font-semibold text-violet-800 max-sm:w-full dark:text-violet-200"
                >
                  {t("learn.branches.chooseWay")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * On the course page, under a module: its deep dives and choices, each a line saying what it is and whether it
 * counts, with a link to its first lesson (ADR 0559).
 */
export function ModuleBranches({
  course,
  moduleId,
  progress,
}: {
  course: CourseDetail;
  moduleId: string;
  progress: CourseProgress | null;
}) {
  const { t } = useI18n();
  const points = (course.branchPoints ?? []).filter((p) => p.anchor.moduleId === moduleId);
  if (!points.length) return null;
  return (
    <ul className="mt-2 space-y-1 border-l-4 border-violet-300 pl-3 dark:border-violet-700">
      {points.map((p) => {
        const mine = progress?.branches?.find((b) => b.branchPointId === p.id);
        const taken = new Set([...(mine?.chosenWayIds ?? []), ...(mine?.completedWayIds ?? [])]).size;
        return (
          <li key={p.id} className="text-sm">
            <span className="font-medium">
              {p.kind === "deepening"
                ? t("learn.branches.outlineDeepening", { title: p.ways[0]!.title })
                : t("learn.branches.outlineChoice", { title: p.title || t("learn.branches.choiceUntitled") })}
            </span>
            <span className="text-slate-500">
              {" · "}
              {p.kind === "deepening"
                ? t("learn.branches.voluntary")
                : t("learn.branches.choiceOpen", { taken: Math.min(taken, needOf(p)), need: needOf(p) })}
            </span>
            <span className="block">
              {p.ways
                .filter((w) => w.learningObjects.length)
                .map((w) => (
                  <Link
                    key={w.id}
                    href={`/learn/${course.id}/${w.learningObjects[0]!.id}`}
                    className="mr-3 inline-flex min-h-11 items-center text-brand-600 underline underline-offset-2"
                  >
                    {w.title}
                  </Link>
                ))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
