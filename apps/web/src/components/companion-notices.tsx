"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { CompanionNotice } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** The texts of the notices about a course on request (ADR 0148). */
const ORDER_NOTICES = {
  course_ready: "courseReady",
  course_objectives: "courseObjectives",
  course_delayed: "courseDelayed",
  course_failed: "courseFailed",
} as const;

/**
 * What the companion has to say (ADR 0145): a new course for one of the person's wishes, a
 * learning path that has rested. Only the person sees them.
 */
export function CompanionNotices() {
  const { session } = useAuth();
  const { t, date } = useI18n();
  const [notices, setNotices] = useState<CompanionNotice[]>([]);

  useEffect(() => {
    if (!session) return;
    api
      .companionNotices(session.token)
      .then((r) => setNotices(r.notices))
      .catch(() => setNotices([]));
  }, [session]);

  const update = async (n: CompanionNotice, body: { read?: boolean; dismiss?: boolean; mute?: boolean }) => {
    if (!session) return;
    await api.updateCompanionNotice(session.token, n.id, body).catch(() => {});
    setNotices((all) =>
      body.dismiss || body.mute
        ? all.filter((x) => x.id !== n.id)
        : all.map((x) => (x.id === n.id ? { ...x, read: true } : x)),
    );
  };

  if (!notices.length) return null;
  return (
    <section className="space-y-2" aria-label={t("mentor.notices.title")} data-testid="companion-notices">
      <h2 className="text-sm font-semibold">{t("mentor.notices.title")}</h2>
      {notices.map((n) => (
        <div
          key={n.id}
          className={`flex flex-wrap items-start justify-between gap-2 rounded-xl border p-3 text-sm ${n.read ? "border-slate-200 dark:border-slate-800" : "border-brand-500 bg-brand-50/50 dark:bg-brand-700/10"}`}
        >
          <div className="min-w-0">
            <p>
              {n.kind === "course"
                ? t("mentor.notices.course", { course: n.courseTitle ?? "", topic: n.topic ?? "" })
                : n.kind === "path_reminder"
                  ? t("mentor.notices.pathReminder")
                  : t(`mentor.notices.${ORDER_NOTICES[n.kind]}`, { course: n.courseTitle ?? n.topic ?? "" })}
            </p>
            <p className="text-xs text-slate-400">{date(n.createdAt)}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-3 text-xs">
            <Link
              href={
                n.kind === "course_ready"
                  ? // The course is in the Persönliche Akademie: "My learning" switches there.
                    "/learning"
                  : n.kind === "course_objectives" || n.kind === "course_delayed" || n.kind === "course_failed"
                    ? "/mentor/memory#orders"
                    : n.courseId
                      ? `/courses/${n.courseId}`
                      : n.kind === "path_reminder"
                        ? "/mentor/memory"
                        : "/mentor?mode=plan"
              }
              onClick={() => void update(n, { read: true })}
              className="text-brand-700 hover:underline dark:text-brand-100"
            >
              {t("mentor.notices.open")}
            </Link>
            <button
              type="button"
              className="text-slate-500 hover:underline"
              onClick={() => void update(n, { dismiss: true })}
            >
              {t("mentor.notices.dismiss")}
            </button>
            {n.kind === "course" && n.wishId && (
              <button
                type="button"
                className="text-slate-500 hover:underline"
                onClick={() => void update(n, { mute: true })}
              >
                {t("mentor.notices.mute")}
              </button>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
