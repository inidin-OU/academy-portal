"use client";

import { useEffect, useState } from "react";
import type { DemandTopic } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Card } from "./ui";

/**
 * For trainers (ADR 0146): topics people of the organisation asked the companion for and found no
 * course for, reported by them on purpose, counted, from 5 people on. Never who.
 */
export function DemandCard({ token }: { token: string }) {
  const { t } = useI18n();
  const [topics, setTopics] = useState<DemandTopic[]>([]);
  useEffect(() => {
    api.teachingDemand(token).then(
      (r) => setTopics(r.topics),
      () => setTopics([]),
    );
  }, [token]);
  if (!topics.length) return null;
  return (
    <Card className="space-y-2" data-testid="demand-card">
      <h2 className="font-semibold">{t("mentor.demand.title")}</h2>
      <p className="text-xs text-slate-500">{t("mentor.demand.hint")}</p>
      <ul className="space-y-1 text-sm">
        {topics.map((d) => (
          <li key={d.topicKey} className="flex justify-between gap-3">
            <span>{d.label}</span>
            <span className="text-slate-500">{t("mentor.demand.count", { count: d.count })}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
