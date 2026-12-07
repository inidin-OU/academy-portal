"use client";

import { useState } from "react";
import type { LabProject } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Fold } from "@/components/fold";
import { PillTabs } from "@/components/tabs";
import { LabModelLog } from "./model-log";
import { WorkplaceHistory } from "./workplace-history";

/**
 * What a workplace lab project keeps about its work, for the learner whose copy it is: the agent's AI log
 * (ADR 0550) and the stored scenario checks (ADR 0557), as two tabs, read-only. Anyone else who opens the
 * project (an editor of a shared one) sees the AI log alone, as before.
 */
export function LabProjectRecords({ token, project }: { token: string; project: LabProject }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<"log" | "checks">("log");
  if (project.role !== "owner" || !project.environment?.modelBridge)
    return <LabModelLog token={token} projectId={project.id} />;
  return (
    <Fold title={t("lab.records.title")} testId="lab-records">
      <div className="space-y-3">
        <PillTabs
          label={t("lab.records.title")}
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "log", label: t("lab.aiLog.title") },
            { id: "checks", label: t("lab.records.checks") },
          ]}
        />
        {tab === "log" ? (
          <LabModelLog token={token} projectId={project.id} embedded />
        ) : (
          <WorkplaceHistory token={token} projectId={project.id} reloadKey="" />
        )}
      </div>
    </Fold>
  );
}
