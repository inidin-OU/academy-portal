"use client";

/**
 * The results tab: choosing a form version to compare its closed rounds, and the results shown as a table of
 * averages and, per round, the written answers (hidden below the threshold).
 */

import type { EvaluationResult } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Field, Select } from "@/components/ui";
import { Fold, Folds } from "@/components/fold";
import type { FormVersion } from "./common";

/** The choice of a form version to compare. The page fetches the results of its rounds. */
export function ResultsCompare({
  versions,
  compareVersion,
  busy,
  setCompareVersion,
  onCompare,
}: {
  versions: FormVersion[];
  compareVersion: string;
  busy: boolean;
  setCompareVersion: (id: string) => void;
  onCompare: () => void;
}) {
  const { t } = useI18n();
  return (
    <Card className="space-y-4">
      <h3 className="font-semibold">{t("evaluations.compare")}</h3>
      <p className="text-sm text-slate-500">{t("evaluations.compareHint")}</p>
      <Field label={t("evaluations.formTitle")}>
        <Select value={compareVersion} onChange={(e) => setCompareVersion(e.target.value)}>
          <option value="">{t("evaluations.choose")}</option>
          {versions.map((v) => (
            <option key={v.id} value={v.id}>
              {v.title} · {t("evaluations.version", { version: v.version })}
            </option>
          ))}
        </Select>
      </Field>
      <Button disabled={busy || !compareVersion} onClick={onCompare}>
        {t("evaluations.compare")}
      </Button>
    </Card>
  );
}

/** The results being looked at, or a note that there are none yet. A single round's answers start unfolded. */
export function ResultsView({ results }: { results: EvaluationResult[] }) {
  const { t, dateTime, number } = useI18n();
  if (results.length === 0) return <p className="text-sm text-slate-500">{t("evaluations.noResults")}</p>;
  return (
    <section className="space-y-4" aria-live="polite">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th className="p-3">{t("evaluations.target")}</th>
              <th className="p-3">{t("evaluations.period")}</th>
              <th className="p-3">{t("evaluations.responses")}</th>
              <th className="p-3">{t("evaluations.scale")}</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => (
              <tr key={r.campaign.id} className="border-t">
                <td className="p-3">{r.campaign.targetTitle}</td>
                <td className="p-3">
                  {dateTime(r.campaign.openedAt)} –{" "}
                  {r.campaign.closedAt ? dateTime(r.campaign.closedAt) : t("evaluations.open")}
                </td>
                <td className="p-3">
                  {r.responseCount === null ? t(`evaluations.${r.state}`) : number(r.responseCount)}
                </td>
                <td className="p-3">
                  {r.questions
                    .filter((q) => q.kind === "scale")
                    .map((q) => (
                      <p key={q.id}>
                        {q.label}: {q.average === null ? "—" : number(q.average)} / 5
                      </p>
                    ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Folds>
        {results.map((r) => (
          <Fold
            key={r.campaign.id}
            title={`${r.campaign.targetTitle} · ${r.campaign.title}`}
            meta={
              r.responseCount === null
                ? t(`evaluations.${r.state}`)
                : t("evaluations.answersCount", { count: r.responseCount })
            }
            defaultOpen={results.length === 1}
          >
            {r.state !== "ready" && <p>{t(`evaluations.${r.state}`)}</p>}
            {r.questions
              .filter((q) => q.kind === "text")
              .map((q) => (
                <div key={q.id}>
                  <h4 className="font-medium">{q.label}</h4>
                  {q.count === null ? (
                    <p className="text-sm text-slate-500">{t("evaluations.textHidden")}</p>
                  ) : (
                    <>
                      <ul className="list-disc space-y-2 pl-5">
                        {q.texts.map((text, i) => (
                          <li className="whitespace-pre-wrap break-words" key={i}>
                            {text}
                          </li>
                        ))}
                      </ul>
                      {q.truncated && <p>{t("evaluations.truncated")}</p>}
                    </>
                  )}
                </div>
              ))}
          </Fold>
        ))}
      </Folds>
    </section>
  );
}
