"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

type Topic = { id: string; title: string; workPath: "org_internal" | "org_public" };

/**
 * Which topics of the organisation's course factory read a knowledge source (ADR 0402): none
 * chosen, every internal topic reads it and no public one; chosen, only those.
 */
export function KitTopicPicker({
  token,
  value,
  onChange,
}: {
  token: string;
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const { t } = useI18n();
  const [topics, setTopics] = useState<Topic[] | null>(null);
  useEffect(() => {
    api.knowledge.kitTopics(token).then(
      (r) => setTopics(r.topics),
      () => setTopics([]),
    );
  }, [token]);
  return (
    <fieldset className="space-y-2" data-testid="kit-topic-picker">
      <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">
        {t("knowledge.kitTopics.title")}
      </legend>
      <p className="text-xs text-slate-500">
        {value.length ? t("knowledge.kitTopics.chosen") : t("knowledge.kitTopics.none")}
      </p>
      {topics && !topics.length && <p className="text-xs text-slate-500">{t("knowledge.kitTopics.empty")}</p>}
      <div className="grid gap-1 sm:grid-cols-2">
        {(topics ?? []).map((topic) => (
          <label key={topic.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={value.includes(topic.id)}
              onChange={(e) => onChange(e.target.checked ? [...value, topic.id] : value.filter((x) => x !== topic.id))}
            />
            <span>
              {topic.title}{" "}
              <span className="text-xs text-slate-500">({t(`knowledge.kitTopics.path.${topic.workPath}`)})</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
