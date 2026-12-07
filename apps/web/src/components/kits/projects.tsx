/** A topic's projects and one project with its milestones and paths. */
import { Markdown } from "@/components/markdown";
import { Badge, Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import type { KitProjectView, KitTopicView } from "@academy/contracts";
import { useEffect, useState } from "react";
import { KIT_SECTIONS } from "../kit-next";
import { Chips } from "../kit-views";
import { Section } from "./common";
import { Panel } from "./design";
import { LessonView, PathBriefView, StartPath, TestList } from "./paths";

/** A project template of the kit: its path, milestones with lessons and tests, and the way into the lab's play-through. */
function ProjectDetail({
  token,
  topic,
  projectKey,
  canWrite,
  onBack,
}: {
  token: string;
  topic: KitTopicView;
  projectKey: string;
  canWrite: boolean;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [project, setProject] = useState<KitProjectView | null>(null);
  const [lab, setLab] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.topicKits.project(token, topic.id, projectKey).then(
      (r) => setProject(r.project),
      (e) => setError(errorText(e)),
    );
    // errorText is recreated each render.
  }, [token, topic.id, projectKey, errorText]);

  if (!project)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  const ready =
    project.milestoneList.length > 0 && project.milestoneList.every((m) => m.reference && m.tests.length > 0);

  /** A lab project of the caller in the topic's environment, with the milestones, their tests and reference states (ADR 0192). */
  async function intoLab() {
    if (!project || !topic.labEnvironment || !topic.labLanguage) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.labProjects(token).create({
        title: `${project.title} (${t("kits.path.playthrough")})`,
        language: topic.labLanguage as never,
        environmentId: topic.labEnvironment.id,
      });
      await api.labMilestones(token).set(created.project.id, {
        milestones: project.milestoneList.map((m) => ({
          key: m.key.slice(0, 40),
          title: m.title,
          goal: m.goal,
          tests: m.tests,
          reference: m.reference ?? undefined,
        })),
      });
      setLab(created.project.id);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" type="button" onClick={onBack}>
          ← {t("kits.projects.back")}
        </Button>
        <span className="font-semibold">{project.title}</span>
        <Badge tone={project.status === "approved" ? "green" : "slate"}>
          {t(`kits.projects.status.${project.status}`)}
        </Badge>
        {project.gaps.map((g) => (
          <Badge key={g} tone="amber">
            {t(`kits.projects.gaps.${g}`)}
          </Badge>
        ))}
      </div>
      <p className="text-sm text-slate-600 dark:text-slate-400">{project.summary}</p>
      {project.path && (
        <details className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <summary className="cursor-pointer text-sm font-semibold">{t("kits.path.heading")}</summary>
          <div className="mt-3 space-y-3">
            <PathBriefView b={project.path.brief} />
            <Panel title={t("kits.path.learnerShort")}>{project.path.learner}</Panel>
            <div className="grid gap-3 md:grid-cols-2">
              <Panel title={t("kits.path.basics")}>
                <Chips items={project.path.basics} />
              </Panel>
              <Panel title={t("kits.path.electives")}>
                <Chips items={project.path.electives} />
              </Panel>
            </div>
          </div>
        </details>
      )}
      <details className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <summary className="cursor-pointer text-sm font-semibold">{t("kits.path.spec")}</summary>
        <div className="mt-3 text-sm">
          <Markdown>{project.spec}</Markdown>
        </div>
      </details>
      {project.milestoneList.map((m, i) => (
        <details key={m.key} open={i === 0} className="rounded-lg border border-slate-200 dark:border-slate-800">
          <summary className="flex cursor-pointer flex-wrap items-center gap-2 p-3">
            <Badge>{i + 1}</Badge>
            <span className="font-semibold">{m.title}</span>
            <span className="text-xs text-slate-500">{t("kits.path.testsCount", { count: m.tests.length })}</span>
          </summary>
          <div className="space-y-3 border-t border-slate-200 p-3 text-sm dark:border-slate-800">
            <p>{m.goal}</p>
            {m.competencies.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                {t("kits.path.bringsIn")}: <Chips items={m.competencies} tone="brand" />
              </div>
            )}
            {m.lesson && (
              <Panel title={t("kits.path.lesson")}>
                <LessonView l={m.lesson} />
              </Panel>
            )}
            <Panel title={t("kits.path.tests")}>
              {m.tests.length ? <TestList tests={m.tests} /> : t("kits.path.noTests")}
            </Panel>
          </div>
        </details>
      ))}
      {canWrite && (
        <Panel title={t("kits.path.labHeading")}>
          {lab ? (
            <a href={`/lab/${lab}`} className="font-medium text-brand-600 hover:underline">
              {t("kits.path.openLab")}
            </a>
          ) : (
            <>
              <span className="block">
                {t(
                  topic.labEnvironment
                    ? ready
                      ? "kits.path.labIntro"
                      : "kits.path.labNotReady"
                    : "kits.path.labNoEnvironment",
                )}
              </span>
              <Button
                type="button"
                className="mt-2"
                disabled={busy || !ready || !topic.labEnvironment}
                onClick={intoLab}
              >
                {t("kits.path.intoLab")}
              </Button>
            </>
          )}
        </Panel>
      )}
      <ErrorText error={error} />
    </div>
  );
}

export function ProjectsSection({
  token,
  topic,
  canWrite,
  pathRunning,
  onChanged,
}: {
  token: string;
  topic: KitTopicView;
  canWrite: boolean;
  pathRunning: boolean;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Section title={t("kits.projects.heading")} id={KIT_SECTIONS.projects}>
      {open ? (
        <ProjectDetail token={token} topic={topic} projectKey={open} canWrite={canWrite} onBack={() => setOpen(null)} />
      ) : (
        <>
          {topic.projects.length === 0 ? (
            <p className="text-sm text-slate-500">{t("kits.projects.empty")}</p>
          ) : (
            <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
              {topic.projects.map((p) => (
                <li key={p.key} className="flex flex-wrap items-center gap-2 py-2">
                  <button
                    type="button"
                    className="font-medium text-brand-600 hover:underline"
                    onClick={() => setOpen(p.key)}
                  >
                    {p.title}
                  </button>
                  <span className="text-xs text-slate-500">{p.key}</span>
                  <Badge tone={p.status === "approved" ? "green" : "slate"}>
                    {t(`kits.projects.status.${p.status}`)}
                  </Badge>
                  <span className="text-xs text-slate-500">
                    {t("kits.projects.milestones", { count: p.milestones })}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {pathRunning && <p className="text-sm text-slate-500">{t("kits.path.running")}</p>}
          {canWrite && <StartPath token={token} id={topic.id} onStarted={onChanged} />}
        </>
      )}
    </Section>
  );
}
