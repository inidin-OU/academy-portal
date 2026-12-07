"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { FormDialog } from "@/components/form-dialog";
import type { ComplianceRequirement, ComplianceRequirementDetail, MyTraining, TrainingState } from "@academy/contracts";
import { api, saveBlob } from "@/lib/api";
import { seesCompliance, useAuth } from "@/lib/auth";
import { toCsv } from "@/lib/csv";
import { useI18n } from "@/lib/i18n";
import { PersonDue, usePersonDay } from "@/components/person-due";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, ErrorText } from "@/components/ui";
import { RequirementsTable } from "@/components/compliance/requirements-table";

const tone: Record<TrainingState, "green" | "brand" | "amber"> = { done: "green", open: "brand", overdue: "amber" };

/**
 * Compliance: for every required training, who has done it, who still has time and who is
 * overdue; per person, every round with its date and result. CSV exports for audits.
 */
export default function CompliancePage() {
  const { session } = useAuth();
  const { t, date, number } = useI18n();
  const errorText = useErrorText();
  const [requirements, setRequirements] = useState<ComplianceRequirement[] | null>(null);
  const [detail, setDetail] = useState<ComplianceRequirementDetail | null>(null);
  const [person, setPerson] = useState<{ name: string; trainings: MyTraining[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const token = session?.token;

  useEffect(() => {
    if (!token) return;
    api.compliance.overview(token).then(
      (r) => setRequirements(r.requirements),
      (e) => setError(errorText(e)),
    );
    // errorText is recreated every render.
  }, [token, errorText]);
  const open = useCallback(
    (id: string) => {
      if (!token) return;
      setPerson(null);
      api.compliance.requirement(token, id).then(
        (r) => setDetail(r.requirement),
        (e) => setError(errorText(e)),
      );
    },
    [token, errorText],
  );
  const showPerson = (userId: string, name: string) =>
    token &&
    api.compliance.person(token, userId).then(
      (r) => setPerson({ name, trainings: r.trainings }),
      (e) => setError(errorText(e)),
    );

  if (!session) return null;
  if (!seesCompliance(session.user))
    return <p className="text-sm text-slate-500">{t("analytics.compliance.onlyStaff")}</p>;
  const day = (s: string | null) => (s ? date(s) : "");
  const personDay = usePersonDay();
  const theirDay = (s: string | null, zone: string) => (s ? personDay(s, zone) : "");
  const percent = (x: number | null) => (x === null ? "" : number(x, { style: "percent", maximumFractionDigits: 0 }));
  const stateLabel = (s: TrainingState) => t(`home.trainings.state.${s}`);

  const exportOverview = (rows: ComplianceRequirement[]) =>
    saveBlob(
      new Blob(
        [
          toCsv([
            [
              t("analytics.compliance.team"),
              t("analytics.compliance.course"),
              t("analytics.compliance.kind"),
              t("home.trainings.state.done"),
              t("home.trainings.state.open"),
              t("home.trainings.state.overdue"),
            ],
            ...rows.map((q) => [
              q.team.name,
              q.course.title,
              t(`admin.teams.kind.${q.kind}`),
              String(q.counts.done),
              String(q.counts.open),
              String(q.counts.overdue),
            ]),
          ]),
        ],
        { type: "text/csv;charset=utf-8" },
      ),
      "compliance.csv",
    );
  const exportDetail = () =>
    detail &&
    saveBlob(
      new Blob(
        [
          toCsv([
            (["name", "email", "state", "due", "completed", "score", "passed", "validUntil"] as const).map((k) =>
              t(`analytics.compliance.columns.${k}`),
            ),
            ...detail.people.map((p) => [
              p.name,
              p.email,
              stateLabel(p.state),
              theirDay(p.dueAt, p.timeZone),
              theirDay(p.completedAt, p.timeZone),
              percent(p.score),
              p.passed === null ? "" : p.passed ? "✓" : "✗",
              theirDay(p.validUntil, p.timeZone),
            ]),
          ]),
        ],
        { type: "text/csv;charset=utf-8" },
      ),
      `${detail.team.name} - ${detail.course.title}.csv`,
    );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">
          {t("analytics.compliance.title")}
        </h1>
        <p className="mt-1 text-sm text-slate-500">{t("analytics.compliance.subtitle")}</p>
      </div>
      <ErrorText error={error} />
      {requirements && (
        <RequirementsTable
          requirements={requirements}
          selected={detail?.requirementId ?? null}
          onOpen={open}
          onExport={exportOverview}
        />
      )}

      {/* A requirement's people open in a window; a person's history replaces them there, with a way back. */}
      {detail && (
        <FormDialog
          open
          onClose={() => (setDetail(null), setPerson(null))}
          size="xl"
          title={
            person
              ? t("analytics.compliance.historyOf", { name: person.name })
              : `${detail.team.name} · ${detail.course.title}`
          }
          testId="compliance-detail"
          extra={
            person ? (
              <Button variant="ghost" onClick={() => setPerson(null)}>
                ← {detail.team.name} · {detail.course.title}
              </Button>
            ) : (
              <Button variant="secondary" onClick={exportDetail}>
                {t("analytics.compliance.export")}
              </Button>
            )
          }
        >
          {!person && (
            <div className="max-w-full overflow-x-auto pb-2">
              <table className="w-full min-w-[48rem] text-left text-sm">
                <thead className="text-xs text-slate-500">
                  <tr>
                    {(["name", "state", "due", "completed", "score", "passed", "validUntil"] as const).map((k, i) => (
                      <th key={k} className={`px-3 py-2 font-medium ${i === 0 ? "pl-5" : ""}`}>
                        {t(`analytics.compliance.columns.${k}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detail.people.map((p) => (
                    <tr key={p.userId}>
                      <td className="px-3 py-2.5 pl-5">
                        <button
                          type="button"
                          className="font-medium text-brand-600 hover:underline"
                          onClick={() => void showPerson(p.userId, p.name)}
                        >
                          {p.name}
                        </button>
                        <div className="text-xs text-slate-500">{p.email}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge tone={tone[p.state]}>{stateLabel(p.state)}</Badge>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {p.dueAt && <PersonDue at={p.dueAt} zone={p.timeZone} />}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">{theirDay(p.completedAt, p.timeZone)}</td>
                      <td className="px-3 py-2.5 tabular-nums">{percent(p.score)}</td>
                      <td className="px-3 py-2.5">{p.passed === null ? "" : p.passed ? "✓" : "✗"}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">{theirDay(p.validUntil, p.timeZone)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {person && (
            <div className="space-y-3" data-testid="compliance-person">
              {person.trainings.map((x) => (
                <div key={x.requirementId} className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{x.course.title}</span>
                    <span className="text-xs text-slate-500">{x.team.name}</span>
                    <Badge tone={tone[x.state]}>{stateLabel(x.state)}</Badge>
                  </div>
                  <ul className="space-y-0.5 pl-4 text-xs text-slate-600 dark:text-slate-400">
                    {x.history.map((h) => (
                      <li key={h.id}>
                        {h.status === "completed"
                          ? t("analytics.compliance.roundDone", {
                              date: day(h.completedAt),
                              score: percent(h.score) || "—",
                              valid: day(h.validUntil) || "—",
                            })
                          : t("analytics.compliance.roundOpen", { opened: day(h.openedAt), due: day(h.dueAt) })}
                        {h.status === "completed" && (
                          <>
                            {" · "}
                            <Link href={`/certificates/${h.id}`} className="text-brand-600 hover:underline">
                              {t("badges.certificate.link")}
                            </Link>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </FormDialog>
      )}
    </div>
  );
}
