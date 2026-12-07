"use client";

/** What the development panels share: the table cell, the levels, the estimate note and the gap table. */
import type { SkillGap, StaffEstimateState } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Badge, Button } from "@/components/ui";

export const cell = "px-3 py-3 text-left align-top text-sm";
export const levelKeys = [
  "development.level0",
  "development.level1",
  "development.level2",
  "development.level3",
  "development.level4",
  "development.level5",
] as const;
/** Why others see no learning estimates here (ADR 0328), or nothing when they do. */
export function StaffEstimateNote({ state }: { state: StaffEstimateState }) {
  const { t } = useI18n();
  if (state === "shown") return null;
  return (
    <p className="text-sm text-slate-500" data-testid="staff-estimate-note">
      {t(state === "off" ? "development.staffEstimateOff" : "development.staffEstimateUnconfirmed")}
    </p>
  );
}
export function GapTable({
  skills,
  assess,
  notShown = false,
}: {
  skills: SkillGap[];
  assess?: (s: SkillGap) => void;
  notShown?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <caption className="sr-only">{t("development.comparison")}</caption>
        <thead>
          <tr>
            {(["skill", "target", "actual", "status", "learning"] as const).map((k) => (
              <th scope="col" className={cell} key={k}>
                {t(`development.${k}`)}
              </th>
            ))}
            {assess && (
              <th scope="col" className={cell}>
                {t("development.actions")}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {skills.map((s) => (
            <tr key={s.skillId} className="border-t border-slate-200 dark:border-slate-800">
              <th scope="row" className={cell}>
                {s.name}
              </th>
              <td className={cell}>{t(levelKeys[s.target] ?? levelKeys[0])}</td>
              <td className={cell}>{s.level === null ? "—" : t(levelKeys[s.level] ?? levelKeys[0])}</td>
              <td className={cell}>
                <Badge tone={s.status === "met" ? "green" : s.status === "gap" ? "amber" : "slate"}>
                  {t(`development.${s.status}`)}
                </Badge>
              </td>
              <td className={cell}>
                {notShown ? (
                  t("development.notShown")
                ) : s.learningEstimateWithheld ? (
                  <span title={t("development.withheldHint")} data-testid="estimate-withheld">
                    {t("development.withheld")}
                  </span>
                ) : s.learningEstimate === null ? (
                  t("development.noEvidence")
                ) : (
                  t("development.estimate", {
                    percent: Math.round(s.learningEstimate * 100),
                    count: s.learningEvidence,
                  })
                )}
              </td>
              {assess && (
                <td className={cell}>
                  <Button variant="secondary" onClick={() => assess(s)}>
                    {t("development.assess")}
                  </Button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
