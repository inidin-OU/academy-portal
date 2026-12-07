"use client";

/** A design's steps: what was understood, the objectives, a block's plan and the brief. */
import { useMemo } from "react";
import type { KitPlanSummary } from "@academy/contracts";
import { Badge } from "@/components/ui";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { SubHeading, Facts, Fact, Bullets, BULLET, Prose, Callout, Chips } from "./basics";

export const hours = (minutes: number) =>
  (Math.round(minutes / 6) / 10).toLocaleString(undefined, { maximumFractionDigits: 1 });
export const moduleMinutes = (m: KitPlanSummary["structure"]["modules"][number]) =>
  m.blocks.reduce((x, b) => x + b.minutes, 0);

// ── The design ──

export function UnderstandingView({ u }: { u: KitPlanSummary["understanding"] }) {
  const { t } = useI18n();
  return (
    <div className="space-y-4">
      <Facts>
        <Fact label={t("kits.design.subject")}>
          <Prose text={u.subject} />
        </Fact>
        <Fact label={t("kits.design.context")}>
          <Prose text={u.context} />
        </Fact>
        <Fact label={t("kits.design.meaning")}>
          <Prose text={u.meaning} />
        </Fact>
        <Fact label={t("kits.design.practice")}>
          <Prose text={u.practice} />
        </Fact>
        <Fact label={t("kits.design.learner")}>
          <Prose text={u.learner} />
        </Fact>
        <Fact label={t("kits.design.mustBeAbleTo")}>
          <Bullets items={u.mustBeAbleTo} />
        </Fact>
        <Fact label={t("kits.design.boundaries")}>
          <Prose text={u.boundaries} />
        </Fact>
      </Facts>
      {u.openQuestions.length > 0 && (
        <Callout title={t("kits.design.openQuestions")}>
          <Bullets items={u.openQuestions} />
        </Callout>
      )}
    </div>
  );
}

export function ObjectivesView({ o }: { o: KitPlanSummary["objectives"] }) {
  const { t } = useI18n();
  return (
    <div className="space-y-5">
      <Facts>
        <Fact label={t("kits.design.courseTitle")}>
          <span className="font-medium">{o.title}</span>
        </Fact>
        <Fact label={t("kits.design.description")}>
          <Prose text={o.summary} />
        </Fact>
        {o.audience && (
          <Fact label={t("kits.design.learner")}>
            <Prose text={o.audience} />
          </Fact>
        )}
        <Fact label={t("kits.design.prerequisites")}>
          {o.prerequisites.length ? <Bullets items={o.prerequisites} /> : "–"}
        </Fact>
      </Facts>
      <div className="space-y-2">
        <SubHeading>{t("kits.design.objectivesCount", { count: o.objectives.length })}</SubHeading>
        <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {o.objectives.map((x, i) => (
            <li key={x.key} className="flex gap-3 px-3 py-2.5">
              <span className="w-5 shrink-0 text-right text-sm tabular-nums text-slate-400">{i + 1}</span>
              <span className="min-w-0 flex-1 text-sm leading-relaxed">
                {x.statement}
                <span className="mt-0.5 block text-xs text-slate-500">
                  {t("kits.design.assessedBy")}: {x.assessedBy}
                </span>
              </span>
              <span className="shrink-0">
                <Badge tone="brand">{t(`kits.design.bloom.${x.level}` as MessageKey)}</Badge>
              </span>
            </li>
          ))}
        </ol>
      </div>
      <div className="space-y-2">
        <SubHeading>{t("kits.design.assessment")}</SubHeading>
        <Facts>
          <Fact label={t("kits.design.assessmentKind")}>
            {t(`kits.design.final.${o.assessment.final}` as MessageKey)}
          </Fact>
          <Fact label={t("kits.design.passMark")}>{o.assessment.passMark}</Fact>
          <Fact label={t("kits.design.assessmentParts")}>
            <Prose text={o.assessment.description} />
          </Fact>
          <Fact label={t("kits.design.alongTheWay")}>
            <Prose text={o.assessment.alongTheWay} />
          </Fact>
        </Facts>
      </div>
    </div>
  );
}

export type PlanBlock = KitPlanSummary["structure"]["modules"][number]["blocks"][number];
export type BlockDidactics = KitPlanSummary["didactics"]["blocks"][number];

/** A block as the design plans it: what it covers, how it is taught and practised, what its author must look up. */
export function BlockPlan({
  block,
  didactics,
  environment,
}: {
  block: Pick<PlanBlock, "outline">;
  didactics?: BlockDidactics;
  environment?: string | null;
}) {
  const { t } = useI18n();
  return (
    <Facts>
      <Fact label={t("kits.design.covers")}>
        <Bullets items={block.outline} />
      </Fact>
      {didactics && (
        <>
          <Fact label={t("kits.design.approach")}>
            <Prose text={didactics.approach} />
          </Fact>
          <Fact label={t("kits.design.practiceKind")}>
            <div className="space-y-1.5">
              <Badge tone="brand">{t(`kits.design.kinds.${didactics.practice.kind}` as MessageKey)}</Badge>
              <Prose text={didactics.practice.task} />
              {(didactics.practice.checks ?? []).length > 0 && (
                <div className="text-xs text-slate-500">
                  {t("kits.design.checks")}: <Chips items={didactics.practice.checks} />
                </div>
              )}
              {environment && didactics.practice.kind.startsWith("lab") && (
                <div className="text-xs text-slate-500">{t("kits.design.environmentIs", { env: environment })}</div>
              )}
            </div>
          </Fact>
          {(didactics.quizQuestions > 0 || didactics.video) && (
            <Fact label={t("kits.design.media")}>
              <Bullets
                items={[
                  didactics.quizQuestions > 0 && t("kits.design.quiz", { count: didactics.quizQuestions }),
                  didactics.video && t("kits.design.video"),
                ].filter((x): x is string => !!x)}
              />
            </Fact>
          )}
          {didactics.diagrams.length > 0 && (
            <Fact label={t("kits.design.diagrams")}>
              <Bullets
                items={didactics.diagrams.map((g, i) => (
                  <span key={i}>
                    <span className="font-medium">{g.kind}</span>: {g.purpose}
                  </span>
                ))}
              />
            </Fact>
          )}
          {didactics.images.length > 0 && (
            <Fact label={t("kits.design.images")}>
              <Bullets items={didactics.images} />
            </Fact>
          )}
          {didactics.research.length > 0 && (
            <Fact label={t("kits.design.researchHints")}>
              <Bullets items={didactics.research} />
            </Fact>
          )}
        </>
      )}
    </Facts>
  );
}

/**
 * A block's brief as the factory wrote it from an older design (label: value lines, dashed lists):
 * shown as labelled parts, for blocks the topic's design no longer names.
 */
export function BriefView({ brief }: { brief: string }) {
  const parts = useMemo(() => {
    const out: { label: string; text: string[] }[] = [];
    for (const raw of brief.split("\n")) {
      const line = raw.trimEnd();
      if (!line.trim()) continue;
      const head = /^([^:\-–•][^:]{0,80}):\s*(.*)$/.exec(line);
      if (head && !BULLET.test(line)) out.push({ label: head[1]!.trim(), text: head[2] ? [head[2]] : [] });
      else if (out.length) out.at(-1)!.text.push(line);
      else out.push({ label: "", text: [line] });
    }
    return out;
  }, [brief]);
  return (
    <Facts>
      {parts.map((p, i) => (
        <Fact key={i} label={p.label || "–"}>
          <Prose text={p.text.join("\n")} />
        </Fact>
      ))}
    </Facts>
  );
}
