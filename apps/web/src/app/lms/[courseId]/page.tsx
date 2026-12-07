"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { lmsOf, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** The launched course's first lesson not done yet, for a person from a foreign LMS. */
export default function LmsCoursePage() {
  const { courseId } = useParams<{ courseId: string }>();
  const { session, ready } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!session || !lmsOf(session)?.course) return;
    Promise.all([api.getCourse(session.token, courseId), api.courseProgress(session.token, courseId)])
      .then(([c, p]) => {
        const lessons = c.course.modules.flatMap((m) => m.learningObjects);
        const done = new Set(p.progress.completedLearningObjectIds);
        const first = lessons.find((l) => !done.has(l.id)) ?? lessons[0];
        if (first) router.replace(`/lms/${courseId}/${first.id}`);
        else setFailed(true);
      })
      .catch(() => setFailed(true));
  }, [session, courseId, router]);
  if (!ready) return null;
  if (!session || !lmsOf(session)?.course || failed)
    return <p className="p-6 text-sm text-slate-600">{t("launch.lmsStartAgain")}</p>;
  return <p className="p-6 text-sm text-slate-600">{t("common.loading")}</p>;
}
