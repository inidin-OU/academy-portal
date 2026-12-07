/** A topic: its parts (next steps, design, blocks, jobs, languages, projects, research, sources) and where a link goes. */
import { askConfirm } from "@/components/dialogs";
import { Badge, Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { type MessageKey, useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import type { KitJobView, KitResearchView, KitTopicSourcesView, KitTopicView } from "@academy/contracts";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { KitLanguagesSection } from "../kit-languages";
import { KIT_GO, KIT_SECTIONS, NextSteps } from "../kit-next";
import { ApproveSource, SourcesView } from "../kit-sources";
import { DesignView, ResearchView } from "../kit-views";
import { PillTabs, useSubTab } from "../tabs";
import { Structure } from "./blocks";
import { active, Section } from "./common";
import { StartPlan } from "./design";
import { JobCard } from "./jobs";
import { ProjectsSection } from "./projects";

/** A topic's parts, one at a time; the next steps lead to the part they name. */
const KIT_PARTS = ["next", "plan", "blocks", "jobs", "languages", "projects", "research", "sources"] as const;
type KitPart = (typeof KIT_PARTS)[number];
const KIT_PART_LABEL: Record<KitPart, MessageKey> = {
  next: "kits.next.heading",
  plan: "kits.plan.heading",
  blocks: "kits.structure.heading",
  jobs: "kits.jobs.heading",
  languages: "kits.translations.heading",
  projects: "kits.projects.heading",
  research: "kits.research.heading",
  sources: "kits.sources.heading",
};

/** "To the job", "Start the design" in the next steps: open the part that holds it. */
function useKitGo(select: (p: KitPart) => void) {
  useEffect(() => {
    const go = (e: Event) => {
      const part = String((e as CustomEvent).detail).replace(/^kit-section-/, "") as KitPart;
      if (KIT_PARTS.includes(part)) select(part);
    };
    window.addEventListener(KIT_GO, go);
    return () => window.removeEventListener(KIT_GO, go);
  }, [select]);
}

export function TopicDetail({
  token,
  id,
  canWrite,
  canReview,
  onBack,
}: {
  token: string;
  id: string;
  canWrite: boolean;
  canReview: boolean;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [topic, setTopic] = useState<KitTopicView | null>(null);
  const [jobs, setJobs] = useState<KitJobView[]>([]);
  const [research, setResearch] = useState<KitResearchView[]>([]);
  const [sources, setSources] = useState<KitTopicSourcesView | null>(null);
  const [part, setPart] = useSubTab(KIT_PARTS);
  useKitGo(setPart);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.all([
      api.topicKits.topic(token, id),
      api.topicKits.jobs(token, id),
      api.topicKits.research(token, id),
      api.topicKits.sources(token, id),
    ]).then(
      ([a, b, c, d]) => (setTopic(a.topic), setJobs(b.jobs), setResearch(c.research), setSources(d), setError(null)),
      (e) => setError(errorText(e)),
    );
    // errorText is recreated each render.
  }, [token, id, errorText]);
  useEffect(load, [load]);

  // Every 3 seconds while a job works; a job waiting at a step waits for a person, not for us.
  const going = jobs.some(active);
  useEffect(() => {
    if (!going) return;
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [going, load]);

  if (!topic)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  const planRunning = jobs.some((j) => j.kind === "plan" && (active(j) || j.status === "waiting"));
  const byBlock = new Map<string, KitJobView>();
  for (const j of jobs) if (j.blockKey && !byBlock.has(j.blockKey)) byBlock.set(j.blockKey, j);
  const moduleTitles = Object.fromEntries(topic.modules.map((m) => [m.key, m.title]));

  async function archive(on: boolean) {
    setBusy(true);
    setError(null);
    try {
      setTopic((await api.topicKits.archive(token, id, on)).topic);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!(await askConfirm(t("kits.archive.deleteConfirm", { title: topic!.title, blocks: topic!.blockList.length }))))
      return;
    setBusy(true);
    setError(null);
    try {
      await api.topicKits.remove(token, id);
      onBack();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const panes: Record<KitPart, () => ReactNode> = {
    next: () => (
      <Section title={t("kits.next.heading")}>
        <NextSteps token={token} topic={topic} jobs={jobs} canWrite={canWrite} onChanged={load} />
      </Section>
    ),
    jobs: () => (
      <Section title={t("kits.jobs.heading")} id={KIT_SECTIONS.jobs}>
        {jobs.length === 0 ? (
          <p className="text-sm text-slate-500">{t("kits.jobs.empty")}</p>
        ) : (
          jobs
            .slice(0, 12)
            .map((j) => (
              <JobCard key={j.id} token={token} job={j} canWrite={canWrite} titles={moduleTitles} onChanged={load} />
            ))
        )}
      </Section>
    ),
    plan: () => (
      <Section title={t("kits.plan.heading")} id={KIT_SECTIONS.plan}>
        {topic.plan && <DesignView plan={topic.plan} />}
        {canWrite && !planRunning && <StartPlan token={token} id={topic.id} again={!!topic.plan} onStarted={load} />}
        {planRunning && <p className="text-sm text-slate-500">{t("kits.plan.running")}</p>}
        {!topic.plan && !canWrite && <p className="text-sm text-slate-500">{t("kits.plan.none")}</p>}
      </Section>
    ),
    blocks: () => (
      <Section title={t("kits.structure.heading")} id={KIT_SECTIONS.blocks}>
        {topic.modules.length === 0 && topic.blockList.length === 0 ? (
          <p className="text-sm text-slate-500">{t("kits.structure.empty")}</p>
        ) : (
          <Structure
            token={token}
            topic={topic}
            jobs={byBlock}
            canWrite={canWrite}
            canReview={canReview}
            onChanged={load}
          />
        )}
      </Section>
    ),
    languages: () => (
      <Section title={t("kits.translations.heading")}>
        <KitLanguagesSection
          token={token}
          topic={topic}
          canWrite={canWrite}
          refresh={jobs.map((j) => `${j.id}:${j.status}`).join()}
          onStarted={load}
        />
      </Section>
    ),
    projects: () => (
      <ProjectsSection
        token={token}
        topic={topic}
        canWrite={canWrite}
        pathRunning={jobs.some((j) => j.kind === "path" && (active(j) || j.status === "waiting"))}
        onChanged={load}
      />
    ),
    research: () => (
      <Section title={t("kits.research.heading")}>
        {research.length === 0 ? (
          <p className="text-sm text-slate-500">{t("kits.research.empty")}</p>
        ) : (
          <ResearchView
            items={research}
            approve={
              canWrite
                ? (url, done) => <ApproveSource token={token} url={url} onDone={() => (done(), load())} />
                : undefined
            }
          />
        )}
      </Section>
    ),
    sources: () => (
      <Section title={t("kits.sources.heading")} id={KIT_SECTIONS.sources}>
        {sources && (
          <SourcesView token={token} topicId={topic.id} data={sources} canWrite={canWrite} onChanged={load} />
        )}
      </Section>
    ),
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="ghost"
          type="button"
          onClick={() => {
            setPart("next");
            onBack();
          }}
        >
          ← {t("kits.back")}
        </Button>
        <h2 className="text-lg font-semibold">{topic.title}</h2>
        <Badge>{topic.key}</Badge>
        {/* An organisation's topic: for its own people, or for everyone by the platform's method (ADR 0245). */}
        {topic.workPath !== "public" && (
          <Badge tone={topic.workPath === "org_public" ? "green" : "slate"}>
            {t(`kits.org.paths.${topic.workPath}`)}
          </Badge>
        )}
        {topic.labLanguage && (
          <Badge tone="brand">{[topic.labLanguage, topic.runtimeVersion].filter(Boolean).join(" ")}</Badge>
        )}
        {topic.archivedAt && <Badge tone="amber">{t("kits.archive.archived")}</Badge>}
        {canWrite && (
          <span className="ml-auto flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => archive(!topic.archivedAt)}>
              {t(topic.archivedAt ? "kits.archive.restore" : "kits.archive.archive")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={remove}
              className="text-red-700 dark:text-red-400"
            >
              {t("kits.archive.delete")}
            </Button>
          </span>
        )}
      </div>
      {topic.archivedAt && <p className="text-sm text-slate-600 dark:text-slate-400">{t("kits.archive.hint")}</p>}
      <ErrorText error={error} />

      {/* One part of the topic at a time, kept in the address (#topics/plan …), instead of eight stacked sections. */}
      <PillTabs
        tabs={KIT_PARTS.map((p) => ({
          id: p,
          label: t(KIT_PART_LABEL[p]),
          count: p === "jobs" ? jobs.length : undefined,
        }))}
        value={part}
        onChange={setPart}
        label={topic.title}
      />
      {panes[part]()}
    </div>
  );
}
