"use client";

import { useState } from "react";
import type { CourseSummary } from "@academy/contracts";
import { Fold } from "@/components/fold";
import { matches } from "@/components/summary-list";
import { Button, Field, Input, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

export interface DraftBlock {
  title: string;
  kind: "required" | "elective";
  minCount: number | null;
  locked: boolean;
  courseIds: string[];
}

/**
 * One block of a programme (ADR 0042), folded with its name, kind and how many courses it holds;
 * open, its fields and the courses to choose from, with a search above them.
 */
export function ProgramBlockFold({
  index,
  block: b,
  courses,
  onChange,
  onRemove,
}: {
  index: number;
  block: DraftBlock;
  courses: CourseSummary[];
  onChange: (b: Partial<DraftBlock>) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const shown = courses.filter((c) => matches(query, c.title));
  const needed = b.minCount ?? (b.kind === "required" ? b.courseIds.length : Math.min(1, b.courseIds.length));
  return (
    <Fold
      title={`${t("author.programs.block", { number: index + 1 })}${b.title ? `: ${b.title}` : ""}`}
      meta={t("author.programs.blockMeta", {
        kind: b.kind === "required" ? t("author.programs.required") : t("author.programs.elective"),
        needed,
        count: b.courseIds.length,
      })}
      defaultOpen={b.courseIds.length === 0}
      testId="program-block"
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("author.programs.blockTitle")}>
          <Input value={b.title} maxLength={200} onChange={(e) => onChange({ title: e.target.value })} />
        </Field>
        <Field label={t("author.programs.kind")}>
          <Select value={b.kind} onChange={(e) => onChange({ kind: e.target.value as DraftBlock["kind"] })}>
            <option value="required">{t("author.programs.required")}</option>
            <option value="elective">{t("author.programs.elective")}</option>
          </Select>
        </Field>
        <Field label={t("author.programs.minCount")} hint={t("author.programs.minCountHint")}>
          <Input
            type="number"
            min={1}
            max={50}
            value={b.minCount ?? ""}
            onChange={(e) => onChange({ minCount: e.target.value ? Number(e.target.value) : null })}
            className="w-24"
          />
        </Field>
      </div>
      {index > 0 && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={b.locked} onChange={(e) => onChange({ locked: e.target.checked })} />
          {t("author.programs.locked")}
        </label>
      )}
      <div className="space-y-2">
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("author.programs.searchCourses")}
          aria-label={t("author.programs.searchCourses")}
          className="!w-full sm:!w-64"
        />
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {shown.map((c) => (
            <label key={c.id} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={b.courseIds.includes(c.id)}
                onChange={(e) =>
                  onChange({
                    courseIds: e.target.checked ? [...b.courseIds, c.id] : b.courseIds.filter((x) => x !== c.id),
                  })
                }
              />
              {c.title}
            </label>
          ))}
          {shown.length === 0 && <span className="text-slate-500">{t("author.programs.noCourseFound")}</span>}
        </div>
      </div>
      <Button variant="ghost" className="px-2 py-1 text-xs text-red-600" onClick={onRemove}>
        {t("author.programs.removeBlock")}
      </Button>
    </Fold>
  );
}
