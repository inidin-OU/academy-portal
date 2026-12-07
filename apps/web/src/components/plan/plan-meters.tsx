"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { OrganisationPlanView } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";

const GB = 1024 ** 3,
  MB = 1024 ** 2;

/** A small tile: what is counted, used / limit, a thin bar (amber from 80 %, red at 100 %) and a note below. */
function Meter({
  label,
  used,
  limit,
  unit,
  note,
  testId,
}: {
  label: string;
  used: number;
  limit: number;
  unit?: string;
  note?: ReactNode;
  testId?: string;
}) {
  const { number } = useI18n();
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  const tone = pct >= 100 ? "bg-red-500" : pct >= 80 ? "bg-amber-500" : "bg-brand-600";
  const fmt = (n: number) => number(n, { maximumFractionDigits: 1 });
  return (
    <div className="space-y-1 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800" data-testid={testId}>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
        {fmt(used)} / {fmt(limit)}
        {unit ? ` ${unit}` : ""}
      </dd>
      <dd className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800">
        <div className={`h-1.5 rounded-full ${tone}`} style={{ width: `${pct}%` }} />
      </dd>
      {note && <dd className="text-xs text-slate-500">{note}</dd>}
    </div>
  );
}

/** Admin → Plan: this month's use against the plan's quotas, as compact tiles. */
export function PlanMeters({ view }: { view: OrganisationPlanView }) {
  return (
    <>
      <Tiles view={view} />
      <MonthZone zone={view.usage.timeZone} />
    </>
  );
}

/** The plan month is the organisation's, in its own zone (ADR 0535, stage 2); the setting is under Profile → General. */
function MonthZone({ zone }: { zone: string }) {
  const { t } = useI18n();
  return (
    <p className="text-xs text-slate-500" data-testid="plan-month-zone">
      {t("admin.plan.monthZone.text", { zone })}{" "}
      <Link href="/admin/organisation#profile/general" className="underline">
        {t("admin.plan.monthZone.change")}
      </Link>
    </p>
  );
}

function Tiles({ view }: { view: OrganisationPlanView }) {
  const { t } = useI18n();
  const u = view.usage,
    q = view.quotas;
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" data-testid="plan-meters">
      <Meter
        label={t("admin.plan.meters.learners", { month: u.month })}
        used={u.activeLearners}
        limit={view.learners}
        note={
          u.lmsGuests > 0 && (
            <span data-testid="plan-lms-guests">{t("admin.plan.meters.lmsGuests", { count: u.lmsGuests })}</span>
          )
        }
      />
      <Meter label={t("admin.plan.meters.media")} used={u.mediaBytes / GB} limit={q.mediaGb} unit="GB" />
      <Meter label={t("admin.plan.meters.knowledge")} used={u.knowledgeBytes / MB} limit={q.knowledgeMb} unit="MB" />
      <Meter label={t("admin.plan.meters.documents")} used={u.knowledgeDocuments} limit={q.knowledgeDocuments} />
      <Meter label={t("admin.plan.meters.sources")} used={u.knowledgeSources} limit={q.knowledgeSources} />
      <Meter label={t("admin.plan.meters.live")} used={u.liveMinutes / 60} limit={q.liveHours} unit="h" />
      <Meter label={t("admin.plan.meters.creative")} used={u.creativeRooms} limit={q.creativeRooms} />
      <Meter label={t("admin.plan.meters.labPlaces")} used={u.labPeakPlaces} limit={q.labPlaces ?? 0} />
      <Meter label={t("admin.plan.meters.labStorage")} used={u.labBytes / GB} limit={q.labStorageGb ?? 0} unit="GB" />
      {q.factoryRuns !== undefined && (
        <Meter
          label={t("admin.plan.meters.factoryRuns")}
          used={u.factoryRuns}
          limit={q.factoryRuns}
          note={u.runCredits > 0 && t("admin.plan.runCredits", { count: u.runCredits })}
        />
      )}
    </dl>
  );
}
