"use client";

import { useEffect, useState } from "react";
import type { LabNodeView, LabPoolStats, OrgLabUsage } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Badge, Card } from "../ui";

/** The lab nodes' statistics (ADR 0189): an organisation's own use. */

function PoolFigures({ stats }: { stats: LabPoolStats }) {
  const { t, number } = useI18n();
  const figures: [string, string][] = [
    [t("lab.nodes.nodesUp"), `${stats.nodesUp} / ${stats.nodes}`],
    [t("lab.nodes.sessionsNow"), String(stats.sessionsNow)],
    [t("lab.nodes.learningHours"), number(stats.learningHours, { maximumFractionDigits: 1 })],
    [t("lab.nodes.peak"), String(stats.peakSessions)],
    [t("lab.nodes.refused"), String(stats.refusedStarts)],
    [
      t("lab.nodes.wait"),
      stats.startWaitSeconds === null ? "–" : t("lab.nodes.seconds", { count: stats.startWaitSeconds }),
    ],
    [
      t("lab.nodes.memory"),
      stats.memUsedPct === null ? "–" : `${number(stats.memUsedPct, { maximumFractionDigits: 0 })} %`,
    ],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
      {figures.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-slate-500">{k}</dt>
          <dd className="font-semibold">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function NodeCard({ node }: { node: LabNodeView }) {
  const { t, relative, number } = useI18n();
  const days = node.uptimeSeconds === null ? null : Math.floor(node.uptimeSeconds / 86_400);
  return (
    <Card className="space-y-3" data-testid="lab-node">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex min-w-0 flex-wrap items-center gap-2 font-semibold">
          <span
            className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${node.up ? "bg-green-500" : "bg-red-500"}`}
            aria-hidden
          />
          <span className="break-all">{node.name}</span>
          {node.status !== "active" && <Badge tone="amber">{t(`lab.nodes.status.${node.status}`)}</Badge>}
          <span className="text-xs font-normal text-slate-500">
            {node.tunnelIp ? t("lab.nodes.remote", { ip: node.tunnelIp }) : t("lab.nodes.mainServer")}
          </span>
        </p>
        <span className="text-xs text-slate-500">
          {node.up
            ? t("lab.nodes.up")
            : node.lastSeenAt
              ? t("lab.nodes.lastSeen", { when: relative(node.lastSeenAt) })
              : t("lab.nodes.never")}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
        <div>
          <dt className="text-slate-500">{t("lab.nodes.load")}</dt>
          <dd>
            {node.load1 === null ? "–" : `${number(node.load1, { maximumFractionDigits: 2 })} / ${node.cpus ?? "?"}`}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">{t("lab.nodes.memory")}</dt>
          <dd>{node.memUsedPct === null ? "–" : `${number(node.memUsedPct, { maximumFractionDigits: 0 })} %`}</dd>
        </div>
        <div>
          <dt className="text-slate-500">{t("lab.nodes.disk")}</dt>
          <dd>{node.diskUsedPct === null ? "–" : `${number(node.diskUsedPct, { maximumFractionDigits: 0 })} %`}</dd>
        </div>
        <div>
          <dt className="text-slate-500">{t("lab.nodes.work")}</dt>
          <dd>
            {t("lab.nodes.workValue", { sessions: node.sessions, running: node.running, slots: node.slots ?? "?" })}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">{t("lab.nodes.availability")}</dt>
          <dd>
            {node.availabilityPct === null ? "–" : `${number(node.availabilityPct, { maximumFractionDigits: 1 })} %`}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">{t("lab.nodes.uptime")}</dt>
          <dd>{days === null ? "–" : t("lab.nodes.days", { count: days })}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-slate-500">{t("lab.nodes.version")}</dt>
          <dd className="break-all">
            {node.version ?? "–"} · {t("lab.nodes.images", { count: node.images })}
          </dd>
        </div>
      </dl>
    </Card>
  );
}

/** Administration → Plan & usage: the organisation's lab use this month, and its own pool's nodes. */
export function OrgLabUsageCard({ token }: { token: string }) {
  const { t } = useI18n();
  const [usage, setUsage] = useState<OrgLabUsage | null>(null);
  useEffect(() => {
    api.orgLabUsage(token).then(setUsage, () => setUsage(null));
  }, [token]);
  if (!usage) return null;
  return (
    <Card className="space-y-3" data-testid="org-lab-usage">
      <div>
        <h2 className="font-semibold">{t("lab.nodes.orgTitle")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">
          {usage.ownPool ? t("lab.nodes.orgOwn") : t("lab.nodes.orgShared")}
        </p>
      </div>
      <PoolFigures stats={usage.usage} />
      {usage.nodes.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-2">
          {usage.nodes.map((n) => (
            <NodeCard key={n.id} node={n} />
          ))}
        </div>
      )}
    </Card>
  );
}
