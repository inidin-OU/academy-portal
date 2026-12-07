"use client";

import { useCallback, useEffect, useState } from "react";
import type { CourseDetail, Skill } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Button, Card, ErrorText, Select } from "./ui";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Prerequisites between the course's skills. The adaptive path orders content
 * by this graph, and the placement check skips what builds on a gap.
 */
export function SkillGraphEditor({ course }: { course: CourseDetail }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [skills, setSkills] = useState<Skill[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<Record<string, string>>({});

  const tagsKey = course.modules.flatMap((m) => m.learningObjects.flatMap((lo) => lo.skillTags)).join(",");
  const load = useCallback(() => {
    if (!session) return;
    api
      .skills(session.token)
      .then((r) => setSkills(r.skills))
      .catch((e) => setError(errorText(e)));
    // Reload when the course's tags change: new tags become new skills.
  }, [session, tagsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);

  if (!session || !skills) return null;
  const courseKeys = new Set(tagsKey.split(",").filter(Boolean));
  const inCourse = skills.filter((s) => courseKeys.has(s.key));
  if (!inCourse.length) return null;
  const byId = new Map(skills.map((s) => [s.id, s]));

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      load();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-medium">{t("author.graph.title")}</h2>
        <p className="text-sm text-slate-500">{t("author.graph.hint")}</p>
      </div>
      <ErrorText error={error} />
      <ul className="divide-y divide-slate-100 dark:divide-slate-800" data-testid="skill-graph">
        {inCourse.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
            <span className="min-w-0">
              <span className="font-medium">{s.name}</span>
              <span className="block text-xs text-slate-500">
                {s.prerequisiteIds.length ? `${t("author.graph.seeFirst")} ` : t("author.graph.noneFirst")}
                {s.prerequisiteIds.map((pid, i) => (
                  <span key={pid}>
                    {i > 0 && ", "}
                    {byId.get(pid)?.name ?? "?"}
                    <button
                      type="button"
                      aria-label={t("author.graph.remove", { first: byId.get(pid)?.name ?? "?", name: s.name })}
                      className="ml-1 text-slate-400 hover:text-red-600"
                      onClick={() => act(() => api.removePrerequisite(session.token, s.id, pid))}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </span>
            </span>
            <span className="flex w-full items-center gap-2 sm:w-auto">
              <Select
                aria-label={t("author.graph.mustKnowFirst", { name: s.name })}
                className="min-w-0 flex-1 sm:w-44 sm:flex-none"
                value={adding[s.id] ?? ""}
                onChange={(e) => setAdding((a) => ({ ...a, [s.id]: e.target.value }))}
              >
                <option value="">{t("author.graph.choose")}</option>
                {skills
                  .filter((o) => o.id !== s.id && !s.prerequisiteIds.includes(o.id))
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
              </Select>
              <Button
                variant="secondary"
                disabled={!adding[s.id]}
                onClick={() =>
                  act(async () => {
                    await api.addPrerequisite(session.token, s.id, adding[s.id]!);
                    setAdding((a) => ({ ...a, [s.id]: "" }));
                  })
                }
              >
                {t("author.graph.add")}
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
