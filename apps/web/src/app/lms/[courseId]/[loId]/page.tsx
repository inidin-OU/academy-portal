"use client";

import { LessonRoom } from "@/components/lesson-room";
import { lmsOf, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** A lesson for a person from a foreign LMS: the course it launched, nothing else. */
export default function LmsLessonPage() {
  const { session, ready } = useAuth();
  const { t } = useI18n();
  if (!ready) return null;
  if (!session || !lmsOf(session)?.course)
    return <p className="p-6 text-sm text-slate-600">{t("launch.lmsStartAgain")}</p>;
  return <LessonRoom base="/lms" guest />;
}
