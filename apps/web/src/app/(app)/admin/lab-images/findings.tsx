"use client";

import { useI18n } from "@/lib/i18n";
import type { OrgLabImageFinding } from "@/lib/api/lab";

/** How a severity looks: critical and high stand out. */
const TONE: Record<OrgLabImageFinding["severity"], string> = {
  critical: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200",
  high: "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200",
  medium: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  low: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  unknown: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
};

/**
 * An image's open security findings (ADR 0528): what the platform's security watch found in the packages of the
 * versions your nodes built, against the known advisories. A new version on fixed packages takes them away.
 */
export function ImageFindings({ findings }: { findings: OrgLabImageFinding[] }) {
  const { t } = useI18n();
  return (
    <details className="text-sm" open={findings.some((f) => f.severity === "critical" || f.severity === "high")}>
      <summary className="cursor-pointer font-medium">
        {findings.length ? t("lab.images.findings.title", { count: findings.length }) : t("lab.images.findings.none")}
      </summary>
      {findings.length > 0 && (
        <>
          <p className="mt-1 text-xs text-slate-600">{t("lab.images.findings.hint")}</p>
          <ul className="mt-2 space-y-1">
            {findings.map((f) => (
              <li key={`${f.versionNumber}-${f.advisory}-${f.package}`} className="flex flex-wrap items-baseline gap-2">
                <span className={`rounded px-1.5 py-0.5 text-xs ${TONE[f.severity]}`}>
                  {t(`lab.images.findings.severity.${f.severity}`)}
                </span>
                <span className="font-mono text-xs">{f.advisory}</span>
                <span>
                  {t("lab.images.findings.package", {
                    pkg: f.package,
                    installed: f.installed,
                    version: f.versionNumber,
                  })}
                </span>
                <span className="text-xs text-slate-600">
                  {f.fixed.length
                    ? t("lab.images.findings.fixed", { versions: f.fixed.join(", ") })
                    : t("lab.images.findings.noFix")}
                </span>
                {f.summary && <span className="w-full text-xs text-slate-600">{f.summary}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}
