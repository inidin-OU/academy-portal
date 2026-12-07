"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { LearnerLabTask } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Badge, Card } from "../ui";
import { projectLanguageName } from "./names";
import { SubmissionStatus } from "./submission";

/** My coding tasks in a class (none while they load or when there are none). */
export function useMyClassLabTasks(token: string | undefined, classId: string) {
  const [tasks, setTasks] = useState<LearnerLabTask[]>([]);
  useEffect(() => {
    if (!token) return;
    api
      .labTasks(token)
      .mineInClass(classId)
      .then(
        (r) => setTasks(r.tasks),
        () => setTasks([]),
      );
  }, [token, classId]);
  return tasks;
}

/** The coding tasks of a class, on the learner's class page. Nothing is shown while there are none. */
export function MyClassLabTasks({ tasks }: { tasks: LearnerLabTask[] }) {
  const { t, dateTime } = useI18n();
  if (tasks.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="font-semibold">{t("lab.tasks.title")}</h2>
      <ul className="space-y-3">
        {tasks.map((task) => (
          <li key={task.id}>
            <Card className="space-y-1">
              <Link href={`/lab/tasks/${task.id}`} className="font-semibold break-words text-brand-600 hover:underline">
                {task.title}
              </Link>
              <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <Badge>{projectLanguageName(task.language, t)}</Badge>
                {task.submission ? (
                  <SubmissionStatus status={task.submission.status} />
                ) : (
                  <span>{task.projectId ? t("lab.tasks.working") : t("lab.tasks.notStarted")}</span>
                )}
                {task.dueAt && (
                  <span className={task.overdue ? "font-medium text-red-600" : ""}>
                    {t("lab.due", { date: dateTime(task.dueAt) })}
                  </span>
                )}
              </p>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}
