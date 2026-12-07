"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { topics, type CourseDetail, type CoursePath, type PathItem, type TodayPlan } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTopic } from "@/lib/realtime";
import { saveCourseOffline } from "@/lib/offline";
import { useI18n, type I18n } from "@/lib/i18n";
import { MascotStill } from "./mascot";
import { Badge, Button, Card } from "./ui";

/** Calls `onChange` whenever the learner's mastery moves (pushed to their private inbox). */
export function useMasteryUpdates(onChange: () => void) {
  const { session } = useAuth();
  useTopic(session ? topics.user(session.user.tenantId, session.user.id) : null, (data) => {
    if ((data as { kind?: string }).kind === "mastery") onChange();
  });
}

const reasonTone: Record<PathItem["reason"], "amber" | "brand" | "slate"> = {
  review: "amber",
  next: "brand",
  optional: "slate",
};

/**
 * The server explains each step in English ("Builds on X", "X: 40% mastered", …).
 * Rebuild that explanation in the learner's language; unknown wording is shown as is.
 */
/** The path explanation in the learner's language (structured `why` from the API; older servers send English only). */
function explain(item: PathItem, t: I18n["t"], locale: string): string {
  const why = item.why;
  if (!why) return item.detail;
  switch (why.code) {
    case "next":
      return t("course.path.detail.next");
    case "buildsOn":
      return t("course.path.detail.buildsOn", { skill: why.skill });
    case "progress":
      return t("course.path.detail.progress", { skill: why.skill, percent: why.percent });
    case "review":
      return t("course.path.detail.review", { skill: why.skill });
    case "optional":
      return t("course.path.detail.optional", {
        skills: new Intl.ListFormat(locale, { type: "conjunction" }).format(why.skills),
      });
  }
}

function PathRow({ item, href, prefix }: { item: PathItem; href: string; prefix?: string }) {
  const { t, locale } = useI18n();
  const detail = explain(item, t, locale);
  return (
    <li>
      <Link
        href={href}
        className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
      >
        <span className="min-w-0">
          <span className="block truncate font-medium">{item.title}</span>
          <span className="block truncate text-xs text-slate-500">{prefix ? `${prefix} · ${detail}` : detail}</span>
        </span>
        <span className="shrink-0">
          <Badge tone={reasonTone[item.reason]}>{t(`course.path.reason.${item.reason}`)}</Badge>
        </span>
      </Link>
    </li>
  );
}

/** The learner's adaptive path through one course, re-planned live as mastery changes. */
export function PathPanel({ courseId, onPath }: { courseId: string; onPath?: (p: CoursePath) => void }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const [path, setPath] = useState<CoursePath | null>(null);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(() => {
    if (!session) return;
    api
      .coursePath(session.token, courseId)
      .then((r) => {
        setPath(r.path);
        onPath?.(r.path);
      })
      .catch(() => {});
  }, [session, courseId, onPath]);
  useEffect(load, [load]);
  useMasteryUpdates(load);

  if (!path) return null;
  const items = showAll ? path.items : path.items.filter((i) => i.reason !== "optional").slice(0, 5);
  const optional = path.items.filter((i) => i.reason === "optional").length;
  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-medium">{t("course.path.title")}</h2>
        <p className="text-sm text-slate-500">{t("course.path.hint")}</p>
      </div>
      {path.mastery.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={t("course.path.skills")}>
          {path.mastery.map((m) => (
            <li
              key={m.key}
              className="flex max-w-full items-center gap-2 rounded-full border border-slate-200 px-2.5 py-1 text-xs dark:border-slate-700"
              data-testid="mastery-chip"
            >
              <span className="min-w-0 truncate">{m.name}</span>
              <span
                className="h-1.5 w-12 shrink-0 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
                aria-hidden
              >
                <span
                  className="block h-full rounded-full"
                  style={{ width: `${Math.round(m.pMastery * 100)}%`, background: "var(--series-1)" }}
                />
              </span>
              <span className="shrink-0 tabular-nums text-slate-600 dark:text-slate-400">
                {m.mastered
                  ? t("course.path.known")
                  : t("course.path.learning", { percent: Math.round(m.pMastery * 100) })}
              </span>
            </li>
          ))}
        </ul>
      )}
      {items.length ? (
        <ol className="divide-y divide-slate-100 dark:divide-slate-800" data-testid="path">
          {items.map((i) => (
            <PathRow key={i.learningObjectId} item={i} href={`/learn/${courseId}/${i.learningObjectId}`} />
          ))}
        </ol>
      ) : (
        <p className="flex items-center gap-3 text-sm text-slate-500">
          <MascotStill slot="emoji.cheer" size={40} />
          {t("course.path.allDone")}
        </p>
      )}
      {(optional > 0 || path.items.length > items.length) && (
        <button type="button" className="text-sm text-brand-600 hover:underline" onClick={() => setShowAll((s) => !s)}>
          {showAll
            ? t("course.path.showLess")
            : optional
              ? t("course.path.showAllOptional", { count: path.items.length, optional })
              : t("course.path.showAll", { count: path.items.length })}
        </button>
      )}
    </Card>
  );
}

/** Today across courses: due reviews first, then the next steps of each course in progress. */
export function TodayPlanCard() {
  const { session } = useAuth();
  const { t } = useI18n();
  const [plan, setPlan] = useState<TodayPlan | null>(null);
  const load = useCallback(() => {
    if (!session) return;
    api
      .todayPlan(session.token)
      .then((r) => setPlan(r.plan))
      .catch(() => {});
  }, [session]);
  useEffect(load, [load]);
  useMasteryUpdates(load);

  if (!plan || plan.items.length === 0) return null;
  return (
    <Card className="space-y-2">
      <h2 className="font-medium">{t("course.path.today")}</h2>
      <ol className="divide-y divide-slate-100 dark:divide-slate-800" data-testid="today-plan">
        {plan.items.map((i) => (
          <PathRow
            key={`${i.courseId}-${i.learningObjectId}`}
            item={i}
            prefix={i.courseTitle}
            href={`/learn/${i.courseId}/${i.learningObjectId}`}
          />
        ))}
      </ol>
    </Card>
  );
}

/** Keeps a copy of the course's pages and data for offline study. */
export function SaveOfflineButton({ course }: { course: CourseDetail }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [progress, setProgress] = useState(0);
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const check = () => setSupported(!!navigator.serviceWorker.controller);
    check();
    navigator.serviceWorker.addEventListener("controllerchange", check);
    return () => navigator.serviceWorker.removeEventListener("controllerchange", check);
  }, []);
  if (!session) return null;
  return (
    <Button
      variant="secondary"
      disabled={state === "saving" || !supported}
      title={supported ? t("course.offline.hint") : t("course.offline.unsupported")}
      onClick={async () => {
        setState("saving");
        try {
          const los = course.modules.flatMap((m) => m.learningObjects.map((lo) => lo.id));
          await saveCourseOffline(session.token, course.id, los, setProgress);
          setState("saved");
        } catch {
          setState("error");
        }
      }}
    >
      {state === "saving"
        ? t("course.offline.saving", { percent: Math.round(progress * 100) })
        : state === "saved"
          ? t("course.offline.saved")
          : state === "error"
            ? t("course.offline.failed")
            : t("course.offline.save")}
    </Button>
  );
}
