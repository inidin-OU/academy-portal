"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ownedCourseExports, type OwnedCourseExport, type OwnedCourseView } from "@academy/contracts";
import { Fold } from "@/components/fold";
import { CourseFeatures } from "@/components/course-features";
import { CourseAudioPlayer } from "@/components/course-audio";
import { Badge, buttonClass, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Courses made for the person on request (ADR 0147, 0159): theirs to open and to keep, as a script,
 * slides, checks with and without solutions, Anki cards, Markdown or a cmi5 package for another LMS.
 * One made in their organisation (ADR 0161) downloads as it allows, and they may share it with its trainers.
 */
export function OwnedCourses() {
  const { t, date } = useI18n();
  const { session } = useAuth();
  const errorText = useErrorText();
  const [courses, setCourses] = useState<OwnedCourseView[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api.myOwnedCourses(session.token).then(
      (r) => setCourses(r.courses),
      () => setCourses([]),
    );
  }, [session]);

  if (!session || !courses.length) return null;

  const share = async (course: OwnedCourseView) => {
    setError(null);
    try {
      await api.shareMyCourse(session.token, course.id);
      setCourses((all) => all.map((c) => (c.id === course.id ? { ...c, shared: true } : c)));
    } catch (err) {
      setError(errorText(err));
    }
  };

  const download = async (course: OwnedCourseView, format: OwnedCourseExport) => {
    setBusy(`${course.id}:${format}`);
    setError(null);
    try {
      await api.myCourseExport(session.token, course.id, format);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    // Folded with their count, above the course tabs (no stacked page).
    <section data-testid="owned-courses">
      <Fold title={t("commons.owned.title")} meta={t("commons.owned.hint")} count={courses.length}>
        <div className="space-y-3">
          {courses.map((c) => (
            <Card key={c.id} className="space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Link href="/learning" className="font-semibold text-brand-600 hover:underline">
                  {c.title}
                </Link>
                <Badge tone="brand">{t("commons.owned.ai")}</Badge>
                {c.revisedAt && <Badge tone="amber">{t("commons.owned.revised", { date: date(c.revisedAt) })}</Badge>}
                {c.organisation && (
                  <Badge>{c.shared ? t("commons.owned.shared") : t("commons.owned.organisation")}</Badge>
                )}
              </div>
              {c.summary && <p className="line-clamp-2 text-sm text-slate-500">{c.summary}</p>}
              <p className="text-xs text-slate-500">
                {t("commons.owned.meta", { lessons: c.lessons, date: date(c.createdAt) })}
              </p>
              {c.organisation && !c.shared && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className={buttonClass("secondary", "px-3 py-1.5 text-xs")}
                    onClick={() => void share(c)}
                    data-testid="share-course"
                  >
                    {t("commons.owned.share")}
                  </button>
                  <span className="text-xs text-slate-500">{t("commons.owned.shareHint")}</span>
                </div>
              )}
              {/* Its audio versions, once made (ADR 0438). */}
              {!c.organisation && <CourseAudioPlayer courseId={c.id} courseTitle={c.title} />}
              {/* Its features (ADR 0437): only for the person's own course, never an organisation's. */}
              {!c.organisation && (
                <Fold title={t("commons.owned.features.title")} meta={t("commons.owned.features.hint")} lazy>
                  <CourseFeatures courseId={c.id} />
                </Fold>
              )}
              {!c.downloadable && <p className="text-xs text-slate-500">{t("commons.owned.noDownloads")}</p>}
              {c.downloadable && (
                <Fold title={t("commons.owned.downloads")} count={ownedCourseExports.length} lazy>
                  <div className="flex flex-wrap gap-2">
                    {ownedCourseExports.map((f) => (
                      <button
                        key={f}
                        type="button"
                        className={buttonClass("secondary", "px-3 py-1.5 text-xs")}
                        disabled={busy !== null}
                        onClick={() => void download(c, f)}
                        data-testid={`export-${f}`}
                      >
                        {busy === `${c.id}:${f}`
                          ? t("commons.owned.preparing")
                          : t(`commons.owned.formats.${f.replace(".", "_") as "script_pdf"}`)}
                      </button>
                    ))}
                  </div>
                </Fold>
              )}
            </Card>
          ))}
        </div>
        <ErrorText error={error} />
      </Fold>
    </section>
  );
}
