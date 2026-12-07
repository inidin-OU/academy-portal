/** A topic's structure and its blocks with their versions. */
import { askConfirm } from "@/components/dialogs";
import { Badge, Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { type MessageKey, useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import type { KitBlockView, KitJobView, KitPlanSummary, KitTopicView } from "@academy/contracts";
import { useState } from "react";
import { BlockPlan, BriefView, Bullets, Fact, Facts, Fold, Prose, SubHeading } from "../kit-views";
import { euro, VERSION_TONE } from "./common";
import { VersionDetail } from "./version";

export function Structure({
  token,
  topic,
  jobs,
  canWrite,
  canReview,
  onChanged,
}: {
  token: string;
  topic: KitTopicView;
  jobs: Map<string, KitJobView>;
  canWrite: boolean;
  canReview: boolean;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const byKey = new Map(topic.blockList.map((b) => [b.key, b]));
  const inModules = new Set(topic.modules.flatMap((m) => m.blocks));
  const loose = topic.blockList.filter((b) => !inModules.has(b.key));
  // What the design planned for each block: shown as parts; a block it doesn't name shows its brief.
  const planned = new Map(
    (topic.plan?.structure.modules ?? []).flatMap((m) => m.blocks.map((b) => [b.key, b] as const)),
  );
  const didactics = new Map((topic.plan?.didactics.blocks ?? []).map((b) => [b.key, b]));
  const env = topic.plan?.didactics.environment
    ? [topic.plan.didactics.environment.base, ...topic.plan.didactics.environment.blocks].join(" + ")
    : null;
  const row = (b: KitBlockView, n: string) => (
    <BlockRow
      key={b.key}
      n={n}
      token={token}
      topicId={topic.id}
      block={b}
      plan={planned.get(b.key)}
      didactics={didactics.get(b.key)}
      environment={env}
      job={jobs.get(b.key)}
      canWrite={canWrite}
      canReview={canReview}
      onChanged={onChanged}
    />
  );
  const progress = (list: KitBlockView[]) =>
    t("kits.structure.progress", {
      written: list.filter((b) => b.versions.length > 0).length,
      approved: list.filter((b) => b.versions.some((v) => v.status === "approved")).length,
      all: list.length,
      minutes: list.reduce((n, b) => n + b.minutes, 0),
    });
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600 dark:text-slate-400">{progress(topic.blockList)}</p>
      {topic.modules.map((m, i) => {
        const list = m.blocks.map((k) => byKey.get(k)).filter((b): b is KitBlockView => !!b);
        return (
          <Fold
            key={m.key}
            testId="kit-structure-module"
            title={`${i + 1}. ${m.title}`}
            meta={progress(list)}
            aside={
              m.orderGaps.length > 0 ? (
                <Badge tone="amber">{t("kits.structure.orderGapsBadge", { count: m.orderGaps.length })}</Badge>
              ) : undefined
            }
          >
            <Facts>
              <Fact label={t("kits.design.moduleGoal")}>
                <Prose text={m.goal} />
              </Fact>
              {m.orderGaps.length > 0 && (
                <Fact label={t("kits.structure.orderGaps")}>
                  <Bullets
                    items={m.orderGaps.map((g) =>
                      t("kits.structure.orderGap", {
                        block: byKey.get(g.block)?.title ?? g.block,
                        missing: g.missing.join(", "),
                      }),
                    )}
                  />
                </Fact>
              )}
            </Facts>
            <div className="space-y-2">{list.map((b, j) => row(b, `${i + 1}.${j + 1}`))}</div>
          </Fold>
        );
      })}
      {loose.length > 0 && (
        <Fold title={t("kits.structure.loose")} meta={progress(loose)}>
          <div className="space-y-2">{loose.map((b, j) => row(b, `${j + 1}`))}</div>
        </Fold>
      )}
      {topic.competencyList.length > 0 && (
        <Fold
          title={t("kits.competencies.heading")}
          meta={t("kits.design.competencyMeta", {
            count: topic.competencyList.length,
            mandatory: topic.competencyList.filter((c) => c.mandatory).length,
          })}
        >
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {topic.competencyList.map((c) => (
              <li key={c.id} className="space-y-0.5 py-2 text-sm first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{c.title}</span>
                  <Badge tone={c.mandatory ? "brand" : "slate"}>{t(`kits.levels.${c.level}` as MessageKey)}</Badge>
                </div>
                <div className="leading-relaxed text-slate-700 dark:text-slate-300">{c.observable}</div>
                <div className="text-xs text-slate-500">
                  {t("kits.competencies.evidence")}: {c.evidence}
                  {c.requires.length > 0 && ` · ${t("kits.competencies.requires")}: ${c.requires.join(", ")}`}
                  {` · ${t("kits.competencies.taughtBy")}: ${c.taughtBy.join(", ") || "–"}`}
                </div>
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </div>
  );
}

function BlockRow({
  n,
  token,
  topicId,
  block,
  plan,
  didactics,
  environment,
  job,
  canWrite,
  canReview,
  onChanged,
}: {
  n: string;
  token: string;
  topicId: string;
  block: KitBlockView;
  plan?: { outline: string[] };
  didactics?: KitPlanSummary["didactics"]["blocks"][number];
  environment: string | null;
  job?: KitJobView;
  canWrite: boolean;
  canReview: boolean;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [version, setVersion] = useState<string | null>(null);
  const [stepwise, setStepwise] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = block.versions[0];
  const working = job && ["queued", "running", "waiting"].includes(job.status);

  async function start(kind: "write" | "check") {
    if (!(await askConfirm(t("kits.structure.startConfirm", { cap: euro(2) })))) return;
    setBusy(true);
    setError(null);
    try {
      await api.topicKits.startJob(
        token,
        topicId,
        block.key,
        kind === "check" ? { kind, versionId: latest!.id, stepwise } : { kind, stepwise },
      );
      onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const meta = [
    t("kits.design.minutes", { count: block.minutes }),
    didactics && t(`kits.design.kinds.${didactics.practice.kind}` as MessageKey),
    latest?.status === "draft" && latest.gaps.length > 0 && t("kits.structure.gaps", { count: latest.gaps.length }),
  ];
  return (
    <Fold
      testId="kit-block"
      title={`${n} ${block.title}`}
      meta={meta.filter(Boolean).join(" · ")}
      aside={
        <>
          {working && <Badge tone="brand">{t(`kits.jobs.status.${job!.status}`)}</Badge>}
          {latest ? (
            <Badge tone={VERSION_TONE[latest.status]}>
              v{latest.contentVersion} {t(`kits.version.status.${latest.status}`)}
            </Badge>
          ) : (
            <Badge>{t("kits.structure.noVersion")}</Badge>
          )}
        </>
      }
    >
      <div className="space-y-2">
        <SubHeading>{t("kits.structure.planned")}</SubHeading>
        {plan ? (
          <BlockPlan block={plan} didactics={didactics} environment={environment} />
        ) : block.brief ? (
          <BriefView brief={block.brief} />
        ) : (
          <p className="text-sm text-slate-500">–</p>
        )}
      </div>
      {block.versions.length > 0 && (
        <div className="space-y-2">
          <SubHeading>{t("kits.structure.versions")}</SubHeading>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-800">
            {block.versions.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <button
                  type="button"
                  className="font-medium text-brand-600 hover:underline"
                  aria-expanded={version === v.id}
                  onClick={() => setVersion(version === v.id ? null : v.id)}
                >
                  v{v.contentVersion} · {v.variant} · {v.language.toUpperCase()}
                </button>
                <Badge tone={VERSION_TONE[v.status]}>{t(`kits.version.status.${v.status}`)}</Badge>
                {v.gaps.length > 0 && (
                  <span className="text-xs text-amber-700 dark:text-amber-400">
                    {v.gaps.map((g) => t(`kits.version.gaps.${g}`)).join(" · ")}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {version && <VersionDetail token={token} id={version} canReview={canReview} onChanged={onChanged} />}
      {canWrite && !working && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" disabled={busy} onClick={() => start("write")}>
            {t(latest ? "kits.structure.rewrite" : "kits.structure.write")}
          </Button>
          {latest?.status === "draft" && (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => start("check")}>
              {t("kits.structure.check")}
            </Button>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={stepwise} onChange={(e) => setStepwise(e.target.checked)} />
            {t("kits.structure.stepwise")}
          </label>
        </div>
      )}
      <ErrorText error={error} />
    </Fold>
  );
}
