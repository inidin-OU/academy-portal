"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { LiveMaterial, LiveSession, LiveSessionManagement } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Card } from "@/components/ui";
import { PriceTag } from "@/components/catalog";
import { useMaterialMeta } from "@/components/live-materials";

const fact = (label: string, value: ReactNode) => (
  <>
    <dt className="text-slate-500">{label}</dt>
    <dd className="min-w-0 break-words">{value}</dd>
  </>
);

/** What a planned session is: its description and the facts (time, host, audience, places, recording, files). */
export function SessionAbout({
  session,
  presenters,
}: {
  session: LiveSession;
  presenters?: LiveSessionManagement["presenters"];
}) {
  const { t, dateTime, time, number } = useI18n();
  const end = new Date(Date.parse(session.scheduledStart) + session.durationMinutes * 60_000).toISOString();
  const recording = session.recordingMode !== "off";
  return (
    <Card>
      <h2 className="font-medium">{t("live.details.about")}</h2>
      {session.description && (
        <p className="mt-2 text-sm whitespace-pre-line text-slate-700 dark:text-slate-300">{session.description}</p>
      )}
      <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
        {fact(t("live.details.when"), `${dateTime(session.scheduledStart)} – ${time(end)}`)}
        {fact(t("live.details.duration"), t("live.schedule.minutes", { count: session.durationMinutes }))}
        {fact(t("live.details.host"), session.hostName)}
        {presenters &&
          presenters.length > 0 &&
          fact(t("live.schedule.presenters"), presenters.map((p) => p.name).join(", "))}
        {session.courseTitle && fact(t("live.details.course"), session.courseTitle)}
        {fact(t("live.details.audience"), t(`live.visibility.${session.visibility}`))}
        {fact(
          t("live.details.places"),
          session.capacity === null
            ? t("live.details.registeredOpen", { count: session.registrations })
            : t("live.details.registeredOf", { count: session.registrations, capacity: session.capacity }),
        )}
        {session.priceCents !== null && fact(t("live.schedule.price"), <PriceTag course={session} />)}
        {fact(t("live.schedule.recording"), t(`live.schedule.recordingModes.${session.recordingMode}`))}
        {recording &&
          fact(t("live.schedule.recordingScope"), t(`live.schedule.recordingScopes.${session.recordingScope}`))}
        {recording &&
          session.recordingKeepDays !== null &&
          fact(t("live.schedule.recordingKeepDays"), number(session.recordingKeepDays))}
        {fact(
          t("live.details.files"),
          session.participantUploads ? t("live.details.filesAll") : t("live.details.filesTrainers"),
        )}
      </dl>
    </Card>
  );
}

/** The material prepared for the session (trainers). */
export function SessionMaterials({ materials, fromCourse }: { materials: LiveMaterial[]; fromCourse: boolean }) {
  const { t } = useI18n();
  const meta = useMaterialMeta();
  return (
    <Card>
      <h2 className="font-medium">{t("live.materials.title")}</h2>
      {fromCourse && <p className="mt-1 text-xs text-slate-500">{t("live.wizard.courseContent")}</p>}
      <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
        {materials.length === 0 && <li className="py-2 text-sm text-slate-500">{t("live.materials.empty")}</li>}
        {materials.map((m) => (
          <li key={`${m.kind}:${m.id}`} className="py-2 text-sm">
            <span className="block font-medium">{m.title}</span>
            <span className="text-xs text-slate-500">{meta(m)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** The dates of a series, the open one in bold, the others as links. */
export function SeriesDates({ dates, current }: { dates: LiveSession[]; current: string }) {
  const { t, dateTime } = useI18n();
  return (
    <Card>
      <h2 className="font-medium">{t("catalog.events.seriesDates", { count: dates.length })}</h2>
      <ol className="mt-3 space-y-1 text-sm">
        {dates.map((d) => (
          <li key={d.id} className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-xs text-slate-500">
              {t("live.series.part", { index: d.series!.index, count: d.series!.count })}
            </span>
            {d.id === current ? (
              <span className="font-medium">{dateTime(d.scheduledStart)}</span>
            ) : (
              <Link
                href={`/live/${d.id}/details`}
                className={`text-brand-600 hover:underline ${d.status === "cancelled" ? "line-through" : ""}`}
              >
                {dateTime(d.scheduledStart)}
              </Link>
            )}
            {d.status !== "scheduled" && (
              <span className="text-xs text-slate-500">· {t(`live.status.${d.status}`)}</span>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}
