"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { LabProject } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ProjectEditor } from "@/components/lab/project-editor";
import { Badge, Button, ErrorText } from "@/components/ui";
import { projectLanguageName } from "@/components/lab/names";
import { askConfirm } from "@/components/dialogs";

export default function LabProjectPage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [project, setProject] = useState<LabProject | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api
      .labProjects(session.token)
      .get(id)
      .then(
        (r) => setProject(r.project),
        (e) => setError(errorText(e)),
      );
  }, [session, id, errorText]);

  async function remove() {
    if (!session || !project || !(await askConfirm(t("lab.deleteConfirm", { title: project.title })))) return;
    try {
      await api.labProjects(session.token).remove(project.id);
      router.push("/lab");
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (!session || !project)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/lab" className="text-sm text-slate-500 hover:text-brand-600">
            ← {t("lab.title")}
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight break-words">{project.title}</h1>
          <p className="mt-1">
            <Badge>{projectLanguageName(project.language, t)}</Badge>
          </p>
        </div>
        {project.editable && !project.taskId && (
          <Button type="button" variant="ghost" className="text-red-600! dark:text-red-400!" onClick={remove}>
            {t("lab.delete")}
          </Button>
        )}
      </div>
      <ErrorText error={error} />
      <ProjectEditor token={session.token} initial={project} />
    </div>
  );
}
