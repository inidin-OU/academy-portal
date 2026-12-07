"use client";

import { ClassCommunityLink } from "@/components/community";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { MyClassDetail, MyClassmate } from "@academy/contracts";
import { Avatar } from "@/components/avatar";
import { Badge, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { MyClassLabTasks, useMyClassLabTasks } from "@/components/lab/my-class-tasks";
import { StudyGroup } from "@/components/classes/study-group";
import { TabBar, useTab } from "@/components/tabs";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

function People({ title, people }: { title: string; people: MyClassmate[] }) {
  const { t } = useI18n();
  if (!people.length) return null;
  return (
    <Card>
      <h2 className="font-semibold">{title}</h2>
      <ul className="mt-3 space-y-2">
        {people.map((p) => (
          <li key={p.userId} className="flex items-center gap-3 text-sm">
            <Avatar name={p.name} url={p.avatarUrl} size="sm" />
            <span className="min-w-0 truncate">{p.name}</span>
            {p.me && <Badge>{t("portal.classes.you")}</Badge>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Courses({ cls }: { cls: MyClassDetail }) {
  const { t, date } = useI18n();
  if (cls.courses.length === 0)
    return (
      <Card>
        <p className="text-sm text-slate-500">{t("portal.classes.noCourses")}</p>
      </Card>
    );
  return (
    <ul className="space-y-3">
      {cls.courses.map((c) => (
        <li key={c.courseId}>
          <Card className="space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <Link
                href={`/courses/${c.courseId}`}
                className="min-w-0 font-semibold break-words text-brand-600 hover:underline"
              >
                {c.title}
              </Link>
              {c.completedAt ? (
                <Badge tone="green">{t("portal.classes.done")}</Badge>
              ) : c.overdue ? (
                <Badge tone="amber">{t("portal.classes.overdue")}</Badge>
              ) : null}
            </div>
            <div
              className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
              role="img"
              aria-label={t("portal.classes.percent", { percent: c.percent })}
            >
              <div className="h-full rounded-full bg-teal-500" style={{ width: `${c.percent}%` }} />
            </div>
            <p className="text-xs text-slate-500">
              {t("portal.classes.percent", { percent: c.percent })}
              {c.dueAt && <> · {t("portal.classes.due", { date: date(c.dueAt) })}</>}
            </p>
          </Card>
        </li>
      ))}
    </ul>
  );
}

/** The page's parts (#courses, #tasks, #people). */
const PARTS = ["courses", "tasks", "people"] as const;

export default function MyClassPage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [cls, setCls] = useState<MyClassDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [part, setPart] = useTab(PARTS);
  const tasks = useMyClassLabTasks(session?.token, id);

  useEffect(() => {
    if (!session) return;
    api.myClass(session.token, id).then(
      (r) => setCls(r.class),
      (e) => setError(errorText(e)),
    );
  }, [session, id, errorText]);

  if (!cls)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  const shown = part === "tasks" && tasks.length === 0 ? "courses" : part;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/my-classes" className="text-sm text-slate-500 hover:text-brand-600">
            ← {t("portal.classes.title")}
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight break-words">{cls.name}</h1>
          {cls.creativeSpaceId && (
            <Link
              href={`/creative/${cls.creativeSpaceId}`}
              className="mt-1 inline-block text-sm font-medium text-brand-600"
            >
              {t("portal.classes.creative")} →
            </Link>
          )}
          {cls.description && (
            <p className="mt-1 text-sm break-words whitespace-pre-line text-slate-500">{cls.description}</p>
          )}
          {session && (
            <div className="mt-2">
              <ClassCommunityLink token={session.token} classId={id} name={cls.name} />
            </div>
          )}
        </div>
        {/* Groups are the organisation's own (ADR 0023): a learner from its catalog has none. */}
        {session?.kind !== "learner" && <StudyGroup cls={cls} />}
      </div>
      <TabBar
        tabs={[
          { id: "courses" as const, label: `${t("portal.classes.coursesTab")} (${cls.courses.length})` },
          ...(tasks.length > 0 ? [{ id: "tasks" as const, label: `${t("lab.tasks.title")} (${tasks.length})` }] : []),
          {
            id: "people" as const,
            label: `${t("portal.classes.peopleTab")} (${cls.teachers.length + cls.learners.length})`,
          },
        ]}
        value={shown}
        onChange={setPart}
        label={cls.name}
      />
      {shown === "courses" && <Courses cls={cls} />}
      {shown === "tasks" && <MyClassLabTasks tasks={tasks} />}
      {shown === "people" && (
        <div className="grid gap-4 md:grid-cols-2">
          <People title={t("portal.classes.teachersTitle")} people={cls.teachers} />
          <People title={t("portal.classes.learnersTitle", { count: cls.learners.length })} people={cls.learners} />
        </div>
      )}
    </div>
  );
}
