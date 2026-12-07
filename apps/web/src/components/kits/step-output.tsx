/** What a step shows for approval, by stage. */
import { Badge } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { KitPathBrief, KitPathPlan, KitPathSpec, KitPlanSummary, KitTest } from "@academy/contracts";
import { IssueList, scoreTone, type ShownIssue } from "../kit-checks";
import { Bullets, Fact, Facts, Fold, Prose, ResearchView, StepDesign, SubHeading } from "../kit-views";
import { List } from "./common";
import { Panel } from "./design";
import { PathBriefView, PathPlanView, PathSpecView, TestList } from "./paths";

type Shown = {
  research?: { question: string; answer: string | null; sources: string[] }[];
  problems?: string[];
  understanding?: KitPlanSummary["understanding"];
  objectives?: KitPlanSummary["objectives"];
  structure?: KitPlanSummary["structure"];
  didactics?: KitPlanSummary["didactics"];
  titles?: { blocks: Record<string, string>; modules: Record<string, string> };
  brief?: KitPathBrief;
  spec?: KitPathSpec;
  plan?: KitPathPlan;
  lessons?: { key: string; title: string; why: string; files: string[]; deletes: string[] }[];
  tests?: Record<string, KitTest[]>;
  passed?: boolean;
  summary?: string;
  by?: string;
  issues?: ShownIssue[];
  /** The critique piece by piece (ADR 0214): the whole's score, each module's verdict, the modules a revision rewrote. */
  score?: number;
  modules?: { key: string; title: string; score: number; summary: string; strengths: string[]; by: string }[];
  revised?: string[];
  results?: { key: string; passed: boolean; note?: string }[];
  fixed?: string[];
  versionId?: string;
  examples?: number;
  exercises?: number;
  claims?: number;
  notes?: string;
};

/** A path step's result: brief, specification, milestones, lessons or tests (ADR 0196). */
function PathOutput({ stage, d }: { stage: string; d: Shown }) {
  const { t } = useI18n();
  return (
    <>
      {stage === "brief" && d.brief && <PathBriefView b={d.brief} />}
      {stage === "spec" && d.spec && <PathSpecView s={d.spec} />}
      {stage === "milestones" && d.plan && <PathPlanView p={d.plan} />}
      {stage === "lessons" && d.lessons && (
        <Panel title={t("kits.path.lessons")} aside={d.by && <span className="text-xs text-slate-500">{d.by}</span>}>
          <ol className="divide-y divide-slate-200 dark:divide-slate-800">
            {d.lessons.map((l, i) => (
              <li key={l.key} className="py-2 first:pt-0 last:pb-0">
                <span className="font-medium">
                  {i + 1}. {l.title}
                </span>
                <span className="block">{l.why}</span>
                <code className="text-xs text-slate-500">{l.files.join(", ")}</code>
              </li>
            ))}
          </ol>
        </Panel>
      )}
      {stage === "tests" && d.tests && (
        <Panel title={t("kits.path.tests")} aside={d.by && <span className="text-xs text-slate-500">{d.by}</span>}>
          <div className="space-y-3">
            {Object.entries(d.tests).map(([k, list]) => (
              <div key={k}>
                <div className="font-medium">{k}</div>
                <TestList tests={list} />
              </div>
            ))}
          </div>
        </Panel>
      )}
    </>
  );
}

/** A check's verdict, score and summary. */
function VerdictOutput({ d }: { d: Shown }) {
  const { t } = useI18n();
  return (
    <>
      {d.passed !== undefined && (
        <Panel title={t("kits.design.verdict")} aside={d.by && <span className="text-xs text-slate-500">{d.by}</span>}>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={d.passed ? "green" : "amber"}>
              {t(d.passed ? "kits.step.passed" : "kits.step.notPassed")}
            </Badge>
            {d.score !== undefined && (
              <Badge tone={scoreTone(d.score)}>{t("kits.design.score", { score: d.score })}</Badge>
            )}
          </div>
          {d.summary && <span className="mt-1.5 block">{d.summary}</span>}
          {d.notes && <span className="mt-1.5 block">{d.notes}</span>}
        </Panel>
      )}
    </>
  );
}

/** The critique piece by piece (ADR 0214), and the findings on the whole. */
function ModulesOutput({ d }: { d: Shown }) {
  const { t } = useI18n();
  return (
    <>
      {d.modules && (
        <div className="space-y-2">
          <SubHeading>{t("kits.design.byModule")}</SubHeading>
          {d.modules.map((m) => {
            const issues = (d.issues ?? []).filter((i) => i.scope === m.key);
            const high = issues.filter((i) => i.severity === "high").length;
            return (
              <Fold
                key={m.key}
                title={m.title}
                meta={[m.by, issues.length ? t("kits.checks.open", { high, low: issues.length - high }) : null]
                  .filter(Boolean)
                  .join(" · ")}
                aside={<Badge tone={scoreTone(m.score)}>{t("kits.design.score", { score: m.score })}</Badge>}
              >
                <Facts>
                  <Fact label={t("kits.checks.verdict")}>
                    <Prose text={m.summary} />
                  </Fact>
                  {m.strengths.length > 0 && (
                    <Fact label={t("kits.checks.strengths")}>
                      <Bullets items={m.strengths} />
                    </Fact>
                  )}
                  {issues.length > 0 && (
                    <Fact label={t("kits.checks.openFindings")}>
                      <IssueList issues={issues} />
                    </Fact>
                  )}
                </Facts>
              </Fold>
            );
          })}
        </div>
      )}
      {(() => {
        // With the modules' verdicts, the list keeps what concerns the whole; an older critique shows all.
        const whole = d.modules ? (d.issues ?? []).filter((i) => !i.scope || i.scope === "course") : (d.issues ?? []);
        return whole.length > 0 ? (
          <Panel title={t(d.modules ? "kits.design.courseIssues" : "kits.design.issues")}>
            <IssueList issues={whole} />
          </Panel>
        ) : null;
      })()}
    </>
  );
}

/** What a revision or repair changed, a run's results, and what was written. */
function ChangesOutput({ stage, d }: { stage: string; d: Shown }) {
  const { t } = useI18n();
  return (
    <>
      {stage === "revise" && d.revised && (
        <Panel title={t("kits.design.revised")}>
          {d.revised.length ? (
            <List items={d.revised.map((k) => d.structure?.modules.find((m) => m.key === k)?.title ?? k)} />
          ) : (
            t("kits.design.revisedFrame")
          )}
        </Panel>
      )}
      {d.results && (
        <Panel>
          <ul className="space-y-1">
            {d.results.map((r) => (
              <li key={r.key}>
                {r.passed ? "✓" : "✗"} <span className="font-medium">{r.key}</span>
                {r.note && <span className="text-slate-500"> – {r.note}</span>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {d.fixed && (
        <Panel title={t("kits.step.fixed")}>
          <List items={d.fixed} />
        </Panel>
      )}
      {d.versionId && (
        <p className="text-sm">
          {t("kits.step.written", { examples: d.examples ?? 0, exercises: d.exercises ?? 0, claims: d.claims ?? 0 })}
        </p>
      )}
    </>
  );
}

/** A design step's problems, and the research behind the step. */
function ProblemsOutput({ d, plan }: { d: Shown; plan: boolean }) {
  const { t } = useI18n();
  return (
    <>
      {d.problems && plan && (
        <Panel title={t("kits.step.problems")} tone={d.problems.length ? "warn" : "plain"}>
          {d.problems.length ? <List items={d.problems} /> : t("kits.step.noProblems")}
        </Panel>
      )}
      {d.research && d.research.length > 0 && (
        <Fold
          title={t("kits.step.research")}
          meta={t("kits.research.summary", {
            count: d.research.length,
            open: d.research.filter((r) => !r.answer).length,
          })}
        >
          <ResearchView items={d.research} grouped={false} />
        </Fold>
      )}
    </>
  );
}

/** What a step shows for approval: the design step's result, a check's findings, and the research. */
export function StepOutput({ stage, data }: { stage: string; data: unknown }) {
  const d = (data ?? {}) as Shown;
  const plan = [
    "understand",
    "objectives",
    "structure",
    "didactics",
    "critique",
    "revise",
    "milestones",
    "lessons",
    "tests",
  ].includes(stage);
  return (
    <div className="space-y-4">
      <StepDesign stage={stage} data={d} />
      <PathOutput stage={stage} d={d} />
      <VerdictOutput d={d} />
      <ModulesOutput d={d} />
      <ChangesOutput stage={stage} d={d} />
      <ProblemsOutput d={d} plan={plan} />
    </div>
  );
}
