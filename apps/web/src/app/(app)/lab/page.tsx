"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { LabProjectSummary, ProStatus } from "@academy/contracts";
import { projectLanguageName } from "@/components/lab/names";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Card, ErrorText } from "@/components/ui";
import { TabBar, useTab } from "@/components/tabs";
import { GitArea } from "@/components/lab/git-area";
import { NewProjectButton } from "@/components/lab/new-project";

/** The page's parts (#projects, #tasks, #probes, #git). */
const PARTS = ["projects", "tasks", "probes", "git"] as const;

/**
 * My own projects: in an organisation a note that they live in the courses, without Pro the
 * teaser, otherwise "New project" and the list.
 */
function OwnProjects({
  token,
  inCourses,
  pro,
  projects,
  own,
}: {
  token: string;
  inCourses: boolean;
  pro: ProStatus | null;
  projects: LabProjectSummary[] | null;
  own: LabProjectSummary[];
}) {
  const { t } = useI18n();
  if (inCourses)
    return (
      <Card className="max-w-2xl">
        <p className="text-sm text-slate-600 dark:text-slate-300">{t("lab.ownInOrg")}</p>
      </Card>
    );
  if (pro?.eligible && !pro.pro)
    return (
      <Card className="max-w-2xl space-y-3">
        <p className="flex items-center gap-2 text-sm">
          <Badge tone="brand">{t("pro.badge")}</Badge>
          {t("lab.proTeaser")}
        </p>
        <Link className="inline-flex rounded-xl bg-brand-600 px-4 py-2 text-sm font-medium text-white" href="/premium">
          {t("pro.toPremium")}
        </Link>
      </Card>
    );
  return (
    <div className="space-y-4">
      <div>
        <NewProjectButton token={token} />
      </div>
      {projects && own.length === 0 && <p className="text-sm text-slate-500">{t("lab.empty")}</p>}
      {own.length > 0 && <ProjectList projects={own} />}
    </div>
  );
}

/** "Mein Labor": the person's own projects, their copies of class tasks, probes and Git repositories. */
export default function LabPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [projects, setProjects] = useState<LabProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [part, setPart] = useTab(PARTS);
  // Free learners have the lab with Pro (ADR 0107); people of an organisation through it.
  const [pro, setPro] = useState<ProStatus | null>(null);

  useEffect(() => {
    if (!session) return;
    api
      .labProjects(session.token)
      .list()
      .then(
        (r) => setProjects(r.projects),
        (e) => setError(errorText(e)),
      );
    api.pro.status(session.token).then(setPro, () => setPro({ pro: false, eligible: false }));
  }, [session, errorText]);

  if (!session) return null;
  const own = projects?.filter((p) => !p.taskId && !p.probeOf) ?? [];
  const tasks = projects?.filter((p) => p.taskId) ?? [];
  const probes = projects?.filter((p) => p.probeOf) ?? [];
  // In an organisation the lab is for courses, classes and tasks (ADR 0201); its teaching staff
  // keeps own projects to prepare them, learners have theirs in their platform account.
  const inCourses = session.kind !== "account" && (session.kind === "learner" || !can(session.user, "teach"));
  const tabs = [
    { id: "projects" as const, label: t("lab.myProjects") },
    ...(tasks.length > 0 ? [{ id: "tasks" as const, label: `${t("lab.taskCopies")} (${tasks.length})` }] : []),
    ...(probes.length > 0 ? [{ id: "probes" as const, label: `${t("lab.probes")} (${probes.length})` }] : []),
    { id: "git" as const, label: t("lab.git.title") },
  ];
  const shown = tabs.some((x) => x.id === part) ? part : "projects";
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("lab.title")}</h1>
        <p className="mt-1 text-sm text-slate-500">{t("lab.subtitle")}</p>
      </div>
      <ErrorText error={error} />
      {projects === null && !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>}
      <TabBar tabs={tabs} value={shown} onChange={setPart} label={t("lab.title")} />
      {shown === "projects" && (
        <OwnProjects token={session.token} inCourses={inCourses} pro={pro} projects={projects} own={own} />
      )}
      {shown === "tasks" && <ProjectList projects={tasks} />}
      {shown === "probes" && <ProjectList projects={probes} />}
      {shown === "git" && <GitArea token={session.token} />}
    </div>
  );
}

function ProjectList({ projects }: { projects: LabProjectSummary[] }) {
  const { t, relative } = useI18n();
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {projects.map((p) => (
        <li key={p.id}>
          <Link href={p.taskId ? `/lab/tasks/${p.taskId}` : `/lab/${p.id}`} className="block h-full">
            <Card className="h-full space-y-1 transition hover:border-brand-400">
              <p className="font-semibold break-words text-brand-600">{p.title}</p>
              <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <Badge>{projectLanguageName(p.language, t)}</Badge>
                {relative(p.updatedAt)}
              </p>
            </Card>
          </Link>
        </li>
      ))}
    </ul>
  );
}
