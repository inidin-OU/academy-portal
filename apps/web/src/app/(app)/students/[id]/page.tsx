"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { StudentOverview } from "@academy/contracts";
import { api } from "@/lib/api";
import { isStaff, useAuth } from "@/lib/auth";
import { useRoleNames } from "@/lib/roles";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Card, ErrorText } from "@/components/ui";
import { TabBar, useTab } from "@/components/tabs";
import { StudentBadges, StudentCourses, StudentQuizzes, StudentStats } from "@/components/classes/student-parts";

/** The page's parts (#courses, #quizzes, #badges). */
const PARTS = ["courses", "quizzes", "badges"] as const;

export default function StudentPage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const { t, relative } = useI18n();
  const roleNames = useRoleNames();
  const errorText = useErrorText();
  const router = useRouter();
  const [data, setData] = useState<StudentOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const allowed = isStaff(session?.user);
  const [part, setPart] = useTab(PARTS);

  useEffect(() => {
    if (!session || !allowed) return;
    api
      .student(session.token, id)
      .then(setData)
      .catch((e) => setError(errorText(e)));
  }, [session, id, allowed, errorText]);

  if (!session) return null;
  if (!allowed) return <p className="text-sm text-slate-500">{t("classes.onlyTeachers")}</p>;

  const back = (
    <button type="button" onClick={() => router.back()} className="text-sm text-brand-600 hover:underline">
      ← {t("classes.student.back")}
    </button>
  );
  if (!data)
    return (
      <div className="space-y-4">
        {back}
        <ErrorText error={error} />
        {!error && <p className="text-sm text-slate-500">{t("common.loading")}</p>}
      </div>
    );

  const { user } = data;

  return (
    <div className="min-w-0 space-y-6">
      {back}
      <Card className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 text-2xl font-semibold tracking-tight break-words">{user.name}</h1>
          <Badge tone={user.status === "active" ? "green" : "amber"}>
            {t(`classes.student.status.${user.status}`)}
          </Badge>
        </div>
        <p className="text-sm break-all text-slate-600 dark:text-slate-400">
          <a href={`mailto:${user.email}`} className="hover:text-brand-600">
            {user.email}
          </a>
        </p>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-slate-500">{t("classes.student.role")}</dt>
            <dd>{roleNames(user)}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">{t("classes.student.lastSignIn")}</dt>
            <dd>{user.lastSignInAt ? relative(user.lastSignInAt) : t("classes.members.neverSignedIn")}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">{t("classes.student.lastActivity")}</dt>
            <dd>{data.lastActivityAt ? relative(data.lastActivityAt) : t("classes.student.noActivity")}</dd>
          </div>
        </dl>
        {data.classes.length > 0 && (
          <div className="pt-2">
            <h2 className="text-xs text-slate-500">{t("classes.student.classes")}</h2>
            <ul className="mt-1 flex flex-wrap gap-2">
              {data.classes.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/classes/${c.id}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1 text-sm hover:border-brand-500 dark:border-slate-700"
                  >
                    <span className="break-words">{c.name}</span>
                    <span className="text-xs text-slate-500">{t(`classes.roles.${c.role}`)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <StudentStats data={data} />
      <TabBar
        tabs={[
          { id: "courses" as const, label: `${t("classes.student.courses")} (${data.courses.length})` },
          { id: "quizzes" as const, label: `${t("classes.student.quizzes")} (${data.quizzes.length})` },
          { id: "badges" as const, label: `${t("classes.student.badges")} (${data.badges.length})` },
        ]}
        value={part}
        onChange={setPart}
        label={user.name}
      />
      {part === "courses" && <StudentCourses courses={data.courses} />}
      {part === "quizzes" && <StudentQuizzes quizzes={data.quizzes} />}
      {part === "badges" && <StudentBadges badges={data.badges} />}
    </div>
  );
}
