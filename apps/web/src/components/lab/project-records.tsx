// A workplace lab project's records for its learner: the AI log and the stored scenario checks.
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
 * project (an editor of a shared one) sees the AI log alone, as before. Both read again when the part is
 * opened or its tab changes, and the AI log also now and then while the part is open.
 */
export function LabProjectRecords({ token, project }: { token: string; project: LabProject }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<"log" | "checks">("log");
  // Open, and each time it is opened or its tab changes, the records read again (the session may be running).
  const [open, setOpen] = useState(false);
  const [looks, setLooks] = useState(0);
  const bridge = !!project.environment?.modelBridge;
  if (project.role !== "owner" || !bridge) return <LabModelLog token={token} projectId={project.id} bridge={bridge} />;
  return (
    <Fold
      title={t("lab.records.title")}
      testId="lab-records"
      onToggle={(now) => {
        setOpen(now);
        if (now) setLooks((n) => n + 1);
      }}
    >
      <div className="space-y-3">
        <PillTabs
          label={t("lab.records.title")}
          value={tab}
          onChange={(next) => {
            setTab(next);
            setLooks((n) => n + 1);
          }}
          tabs={[
            { id: "log", label: t("lab.aiLog.title") },
            { id: "checks", label: t("lab.records.checks") },
          ]}
        />
        {tab === "log" ? (
          <LabModelLog key={looks} token={token} projectId={project.id} embedded active={open} />
        ) : (
          <WorkplaceHistory token={token} projectId={project.id} reloadKey={String(looks)} />
        )}
      </div>
    </Fold>
  );
}
