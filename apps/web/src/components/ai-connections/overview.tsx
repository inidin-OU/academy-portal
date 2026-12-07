"use client";

/** One row per task: provider, model and effort as the server takes them now (ADR 0416). */
import { Badge, Button, Card } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { type AiPurpose, type AiSetupView, aiTaskUse } from "@academy/contracts";
import { useState } from "react";
import { type InheritFrom, MAIN, SPEECH, STUDIO } from "./common";

/** The effort a task's text model thinks with, and where it comes from (ADR 0416). */
function EffortCell({ use }: { use: ReturnType<typeof aiTaskUse> }) {
  const { t } = useI18n();
  const effort = use?.effort;
  return (
    <>
      {!use || use.model.kind !== "chat" ? (
        <span className="text-slate-400">–</span>
      ) : !effort ? (
        <span className="text-slate-400">{t("aiSetup.overview.notUsed")}</span>
      ) : (
        <span>
          {t(`aiSetup.efforts.${effort.level}`)}
          <span className="ml-1 text-xs text-slate-500">
            (
            {t(
              effort.from === "task"
                ? "aiSetup.effort.fromTask"
                : effort.from === "model"
                  ? "aiSetup.effort.fromModel"
                  : "aiSetup.effort.fromDefault",
            )}
            )
          </span>
          {effort.sent !== effort.level && (
            <span className="ml-1 text-xs text-slate-500">
              · {t("aiSetup.effort.sentAs", { level: t(`aiSetup.efforts.${effort.sent}`) })}
            </span>
          )}
        </span>
      )}
    </>
  );
}

/** One row per task: provider · model · effort as the server takes them now, from the saved set-up (ADR 0416). */
export function Overview({ setup }: { setup: AiSetupView }) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const line = (p: AiPurpose) => {
    const use = aiTaskUse(setup, p);
    const c = use?.connection;
    const over = c && c.monthlyBudget !== null && c.spentThisMonth >= c.monthlyBudget;
    const via = !use
      ? null
      : use.via === "own"
        ? t("aiSetup.overview.own")
        : use.via === "factory"
          ? t("aiSetup.overview.factory")
          : t(`aiSetup.tasks.inherit.${use.from as InheritFrom}`);
    return (
      <tr
        key={p}
        className={`align-top ${use ? "" : "bg-amber-50 dark:bg-amber-950/30"}`}
        data-testid={`ai-overview-${p}`}
      >
        <th scope="row" className="py-2 pr-4 text-left font-normal">
          {t(`aiSetup.purposes.${p}`)}
        </th>
        <td className="py-2 pr-4">
          {use ? (
            <>
              <span className="font-medium">{use.connection.name}</span> ·{" "}
              <span className="font-mono text-xs break-all">{use.model.model}</span>
              <span className="block text-xs text-slate-500">
                {[
                  via,
                  use.standIn ? t("aiSetup.overview.standIn") : null,
                  use.backups ? t("aiSetup.overview.backups", { n: use.backups }) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              {(c?.checkError || over) && (
                <Badge tone="amber">
                  {c?.checkError ? t("aiSetup.overview.failing") : t("aiSetup.overview.overBudget")}
                </Badge>
              )}
            </>
          ) : (
            <span className="text-amber-700 dark:text-amber-300">{t("aiSetup.overview.missing")}</span>
          )}
        </td>
        <td className="py-2">
          <EffortCell use={use} />
        </td>
      </tr>
    );
  };
  const group = (title: string) => (
    <tr>
      <th scope="colgroup" colSpan={3} className="pt-4 pb-1 text-left text-sm font-semibold">
        {title}
      </th>
    </tr>
  );
  return (
    <Card className="space-y-3" data-testid="ai-overview">
      <div>
        <h3 className="font-semibold">{t("aiSetup.overview.title")}</h3>
        <p className="mt-0.5 max-w-3xl text-xs text-slate-500">{t("aiSetup.overview.hint")}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{t("aiSetup.overview.title")}</caption>
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500 dark:border-slate-800">
              <th scope="col" className="py-2 pr-4 font-medium">
                {t("aiSetup.overview.task")}
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                {t("aiSetup.overview.uses")}
              </th>
              <th scope="col" className="py-2 font-medium">
                {t("aiSetup.overview.effort")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {MAIN.map(line)}
            {line("embeddings")}
            {all && group(t("aiSetup.tasks.speech"))}
            {all && SPEECH.map(line)}
            {all && group(t("aiSetup.tasks.studio"))}
            {all && STUDIO.map(line)}
          </tbody>
        </table>
      </div>
      <Button
        type="button"
        variant="ghost"
        className="px-2 py-1 text-sm"
        onClick={() => setAll((v) => !v)}
        aria-expanded={all}
      >
        {all ? t("aiSetup.overview.hide") : t("aiSetup.overview.show")}
      </Button>
    </Card>
  );
}
