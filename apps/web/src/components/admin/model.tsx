"use client";

/** Advanced: learning model. */
import { Button, Card } from "@/components/ui";
import { api, type FitReport, type SkillParams } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";
import { PanelHeader, useFeedback } from "./common";

// ── Advanced: learning model ──────────────────────────────────────────────

export function ModelPanel({ token, canFit }: { token: string; canFit: boolean }) {
  const { t } = useI18n();
  const { run, quiet, view } = useFeedback();
  const [params, setParams] = useState<SkillParams[] | null>(null);
  const [report, setReport] = useState<FitReport[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    void quiet(async () => setParams((await api.skillParams(token)).params));
  }, [token, quiet]);
  useEffect(load, [load]);
  const pct = (x: number) => `${Math.round(x * 100)}%`;

  return (
    <Card className="space-y-4">
      <PanelHeader
        title={t("admin.advanced.model.title")}
        subtitle={t("admin.advanced.model.subtitle")}
        action={
          canFit && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void run(async () => {
                  setReport((await api.fitSkills(token)).skills);
                  load();
                }).finally(() => setBusy(false));
              }}
            >
              {busy ? t("admin.advanced.model.refitting") : t("admin.advanced.model.refit")}
            </Button>
          )
        }
      />
      {view}
      {report && (
        <p role="status" className="text-sm text-slate-600 dark:text-slate-400">
          {t("admin.advanced.model.result", {
            fitted: report.filter((r) => r.fitted).length,
            total: report.length,
          })}
        </p>
      )}
      {params?.length === 0 ? (
        <p className="text-sm text-slate-500">{t("admin.advanced.model.empty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="py-2">{t("admin.advanced.model.colTopic")}</th>
                <th>{t("admin.advanced.model.colPrior")}</th>
                <th>{t("admin.advanced.model.colLearn")}</th>
                <th>{t("admin.advanced.model.colSlip")}</th>
                <th>{t("admin.advanced.model.colGuess")}</th>
                <th>{t("admin.advanced.model.colData")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {params?.map((p) => (
                <tr key={p.key}>
                  <td className="py-2">{p.name}</td>
                  <td>{pct(p.init)}</td>
                  <td>{pct(p.learn)}</td>
                  <td>{pct(p.slip)}</td>
                  <td>{pct(p.guess)}</td>
                  <td className="text-xs text-slate-500">
                    {t("admin.advanced.model.data", {
                      learners: p.learners,
                      answers: p.observations,
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
