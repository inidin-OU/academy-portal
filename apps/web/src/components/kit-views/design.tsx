"use client";

/** A topic's design: its structure, its didactics, the tabs and a step's design. */
import { useState } from "react";
import type { KitPlanSummary } from "@academy/contracts";
import { Badge } from "@/components/ui";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { SubHeading, Facts, Fact, Bullets, Prose, Stats, Chips, Fold } from "./basics";
import { hours, moduleMinutes, UnderstandingView, ObjectivesView, BlockPlan } from "./design-steps";

export const environmentOf = (d: KitPlanSummary["didactics"]) =>
  d.environment ? [d.environment.base, ...d.environment.blocks].join(" + ") : null;

export function StructureView({ plan }: { plan: KitPlanSummary }) {
  const { t } = useI18n();
  const s = plan.structure;
  const byBlock = new Map(plan.didactics.blocks.map((b) => [b.key, b]));
  const closing = new Map(plan.didactics.modules.map((m) => [m.key, m]));
  const env = environmentOf(plan.didactics);
  return (
    <div className="space-y-3">
      <SubHeading>{t("kits.design.modulesHeading")}</SubHeading>
      {s.modules.map((m, i) => (
        <Fold
          key={m.key}
          testId="kit-design-module"
          title={`${i + 1}. ${m.title}`}
          meta={t("kits.design.moduleMeta", { blocks: m.blocks.length, hours: hours(moduleMinutes(m)) })}
        >
          <Facts>
            <Fact label={t("kits.design.moduleGoal")}>
              <Prose text={m.goal} />
            </Fact>
            <Fact label={t("kits.design.finalTask")}>
              <span className="font-medium">{m.finalTask.title}</span>
              <Prose text={m.finalTask.task} />
            </Fact>
            {closing.get(m.key) && (
              <Fact label={t("kits.design.moduleClosing")}>
                {t("kits.design.quiz", { count: closing.get(m.key)!.quiz })}
                <Prose text={closing.get(m.key)!.assessment} />
              </Fact>
            )}
          </Facts>
          <div className="space-y-2">
            <SubHeading>{t("kits.design.blocksHeading")}</SubHeading>
            {m.blocks.map((b, j) => {
              const d = byBlock.get(b.key);
              return (
                <Fold
                  key={b.key}
                  title={`${i + 1}.${j + 1} ${b.title}`}
                  meta={[
                    t("kits.design.minutes", { count: b.minutes }),
                    d && t(`kits.design.kinds.${d.practice.kind}` as MessageKey),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                >
                  <BlockPlan block={b} didactics={d} environment={env} />
                </Fold>
              );
            })}
          </div>
        </Fold>
      ))}
      <SubHeading>{t("kits.design.moreHeading")}</SubHeading>
      <Fold
        title={`${t("kits.design.project")}: ${s.project.title}`}
        meta={t("kits.projects.milestones", { count: s.project.milestones.length })}
      >
        <Facts>
          <Fact label={t("kits.design.projectSummary")}>
            <Prose text={s.project.summary} />
          </Fact>
          <Fact label={t("kits.design.projectSpec")}>
            <Prose text={s.project.spec} />
          </Fact>
        </Facts>
        <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {s.project.milestones.map((x, i) => (
            <li key={x.key} className="flex gap-3 px-3 py-2.5 text-sm">
              <span className="w-5 shrink-0 text-right tabular-nums text-slate-400">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="font-medium">{x.title}</span>
                <span className="block leading-relaxed text-slate-700 dark:text-slate-300">{x.goal}</span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  {t("kits.design.inModule", { module: s.modules.find((m) => m.key === x.module)?.title ?? x.module })}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </Fold>
      <Fold
        title={t("kits.competencies.heading")}
        meta={t("kits.design.competencyMeta", {
          count: s.competencies.length,
          mandatory: s.competencies.filter((c) => c.mandatory).length,
        })}
      >
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {s.competencies.map((c) => (
            <li key={c.key} className="space-y-0.5 py-2 text-sm first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{c.title}</span>
                <Badge tone={c.mandatory ? "brand" : "slate"}>{t(`kits.levels.${c.level}` as MessageKey)}</Badge>
              </div>
              <div className="leading-relaxed text-slate-700 dark:text-slate-300">{c.observable}</div>
              <div className="text-xs text-slate-500">
                {t("kits.competencies.evidence")}: {c.evidence}
                {c.requires.length > 0 && ` · ${t("kits.competencies.requires")}: ${c.requires.join(", ")}`}
              </div>
            </li>
          ))}
        </ul>
      </Fold>
      <Fold title={t("kits.design.rationale")}>
        <div className="text-sm leading-relaxed">
          <Prose text={s.rationale} />
        </div>
      </Fold>
    </div>
  );
}

export function DidacticsView({ plan }: { plan: KitPlanSummary }) {
  const { t } = useI18n();
  const d = plan.didactics;
  const byBlock = new Map(d.blocks.map((b) => [b.key, b]));
  const milestones = new Map(plan.structure.project.milestones.map((x) => [x.key, x.title]));
  const local = d.localEnvironment ?? null;
  const env = environmentOf(d);
  return (
    <div className="space-y-5">
      <Facts>
        <Fact label={t("kits.design.environment")}>
          {d.environment ? (
            <div className="space-y-1.5">
              <Chips items={[d.environment.base, ...d.environment.blocks]} tone="brand" />
              <Prose text={d.environment.why} />
            </div>
          ) : (
            t("kits.design.noEnvironment")
          )}
        </Fact>
        {local && (
          <Fact label={t("kits.design.localEnvironment")}>
            <div className="space-y-1.5">
              <Bullets
                items={local.services.map((x) => (
                  <span key={x.name}>
                    <span className="font-medium">{x.name}</span> <code className="text-xs">{x.image}</code>:{" "}
                    {x.purpose}
                  </span>
                ))}
              />
              <p>{t("kits.design.localWhy", { why: local.labCannot })}</p>
              <p className="text-xs text-slate-500">
                {t("kits.design.localSetup", { block: local.setupBlock, needs: local.requirements })}
              </p>
            </div>
          </Fact>
        )}
        <Fact label={t("kits.design.finalExam")}>
          <Bullets
            items={[
              t("kits.design.examQuestions", { count: d.finalExam.questions, minutes: d.finalExam.minutes }),
              t("kits.design.examPractical", { practical: d.finalExam.practical }),
            ]}
          />
        </Fact>
        {d.milestones?.length > 0 && (
          <Fact label={t("kits.design.milestoneChecks")}>
            <ul className="space-y-1">
              {d.milestones.map((m) => (
                <li key={m.key} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{milestones.get(m.key) ?? m.key}</span>
                  {m.checks.length ? (
                    <Chips items={m.checks} />
                  ) : (
                    <span className="text-xs text-slate-500">{t("kits.design.byPerson")}</span>
                  )}
                  {m.keepsData && <span className="text-xs text-slate-500">{t("kits.design.keepsData")}</span>}
                </li>
              ))}
            </ul>
          </Fact>
        )}
      </Facts>
      <div className="space-y-2">
        <SubHeading>{t("kits.design.byModuleHeading")}</SubHeading>
        {plan.structure.modules.map((m, i) => {
          const closing = d.modules.find((x) => x.key === m.key);
          const kinds = [
            ...new Set(
              m.blocks.map((b) => byBlock.get(b.key)?.practice.kind).filter((k): k is NonNullable<typeof k> => !!k),
            ),
          ];
          return (
            <Fold
              key={m.key}
              title={`${i + 1}. ${m.title}`}
              meta={kinds.map((k) => t(`kits.design.kinds.${k}` as MessageKey)).join(" · ")}
            >
              {closing && (
                <Facts>
                  <Fact label={t("kits.design.moduleClosing")}>
                    {t("kits.design.quiz", { count: closing.quiz })}
                    <Prose text={closing.assessment} />
                  </Fact>
                </Facts>
              )}
              {m.blocks.map((b, j) => (
                <Fold
                  key={b.key}
                  title={`${i + 1}.${j + 1} ${b.title}`}
                  meta={
                    byBlock.get(b.key)
                      ? t(`kits.design.kinds.${byBlock.get(b.key)!.practice.kind}` as MessageKey)
                      : undefined
                  }
                >
                  <BlockPlan block={b} didactics={byBlock.get(b.key)} environment={env} />
                </Fold>
              ))}
            </Fold>
          );
        })}
      </div>
      <Fold title={t("kits.design.rationale")}>
        <div className="text-sm leading-relaxed">
          <Prose text={d.rationale} />
        </div>
      </Fold>
    </div>
  );
}

export const DESIGN_TABS = ["understand", "objectives", "structure", "didactics"] as const;

/** The design a topic was built from: the brief and its size at a glance, then each step on its tab. */
export function DesignView({ plan }: { plan: KitPlanSummary }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<(typeof DESIGN_TABS)[number]>("understand");
  const minutes = plan.structure.modules.reduce((n, m) => n + moduleMinutes(m), 0);
  return (
    <div className="space-y-4" data-testid="kit-design">
      <Facts>
        <Fact label={t("kits.plan.goal")}>
          <Prose text={plan.goal} />
        </Fact>
        <Fact label={t("kits.plan.audience")}>
          <Prose text={plan.audience} />
        </Fact>
      </Facts>
      <Stats
        items={[
          {
            label: t("kits.design.statHours"),
            value: t("kits.design.hoursOf", { planned: hours(minutes), asked: plan.hours }),
          },
          { label: t("kits.plan.level"), value: t(`kits.levels.${plan.targetLevel}`) },
          { label: t("kits.design.statModules"), value: plan.structure.modules.length },
          {
            label: t("kits.design.statBlocks"),
            value: plan.structure.modules.reduce((n, m) => n + m.blocks.length, 0),
          },
          { label: t("kits.design.statObjectives"), value: plan.objectives.objectives.length },
          { label: t("kits.design.statMilestones"), value: plan.structure.project.milestones.length },
        ]}
      />
      <div role="tablist" className="flex flex-wrap gap-x-4 gap-y-1 border-b border-slate-200 dark:border-slate-800">
        {DESIGN_TABS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-1 pb-2 text-sm ${tab === k ? "border-brand-600 font-semibold text-slate-900 dark:text-slate-100" : "border-transparent text-slate-500 hover:text-slate-700"}`}
          >
            {t(`kits.stages.${k}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === "understand" && <UnderstandingView u={plan.understanding} />}
        {tab === "objectives" && <ObjectivesView o={plan.objectives} />}
        {tab === "structure" && <StructureView plan={plan} />}
        {tab === "didactics" && <DidacticsView plan={plan} />}
      </div>
    </div>
  );
}

/** A step's result for approval, before it is in the topic: the same views, from what the step made so far. */
export function StepDesign({
  stage,
  data,
}: {
  stage: string;
  data: Partial<Pick<KitPlanSummary, "understanding" | "objectives" | "structure" | "didactics">>;
}) {
  const partial = {
    goal: "",
    audience: "",
    targetLevel: "advanced",
    hours: 0,
    plannedAt: "",
    jobId: "",
    ...data,
  } as KitPlanSummary;
  if (stage === "understand" && data.understanding) return <UnderstandingView u={data.understanding} />;
  if (stage === "objectives" && data.objectives) return <ObjectivesView o={data.objectives} />;
  if ((stage === "structure" || stage === "revise") && data.structure)
    return (
      <StructureView
        plan={{
          ...partial,
          didactics: data.didactics ?? {
            blocks: [],
            modules: [],
            finalExam: { questions: 0, practical: "", minutes: 0 },
            environment: null,
            localEnvironment: null,
            milestones: [],
            rationale: "",
          },
        }}
      />
    );
  if (stage === "didactics" && data.didactics && data.structure) return <DidacticsView plan={partial} />;
  return null;
}
