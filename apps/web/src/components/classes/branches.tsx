"use client";

import { useState } from "react";
import type { ClassBranchWay } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Under a course of a class: its deep dives and the ways of its choices, each switched on or off for this class
 * (ADR 0559, per class). Folded; loads when opened. A choice keeps the number of ways it asks for on (the server
 * refuses otherwise and says why).
 */
export function ClassBranches({ token, classId, courseId }: { token: string; classId: string; courseId: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [ways, setWays] = useState<ClassBranchWay[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => {
    if (ways === null)
      api.branches.forClass(token, classId, courseId).then(
        (r) => setWays(r.ways),
        (e) => setError(errorText(e)),
      );
  };
  const toggle = async (w: ClassBranchWay, enabled: boolean) => {
    setError(null);
    try {
      setWays((await api.branches.setForClass(token, classId, courseId, { moduleId: w.moduleId, enabled })).ways);
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <details className="mt-1 text-sm" onToggle={(e) => (e.currentTarget.open ? load() : undefined)}>
      <summary className="cursor-pointer text-xs text-brand-600">{t("classes.branches.title")}</summary>
      {ways !== null && ways.length === 0 && (
        <p className="mt-1 text-xs text-slate-500">{t("classes.branches.none")}</p>
      )}
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-700">
          {error}
        </p>
      )}
      <ul className="mt-1 space-y-1">
        {(ways ?? []).map((w) => (
          <li key={w.moduleId}>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={w.enabled} onChange={(e) => void toggle(w, e.target.checked)} />
              <span>
                {w.kind === "deepening"
                  ? t("classes.branches.deepening", { title: w.title })
                  : t("classes.branches.way", { title: w.title, point: w.pointTitle || "–", need: w.need })}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </details>
  );
}
