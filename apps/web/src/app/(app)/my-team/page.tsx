"use client";

import Link from "next/link";
import { AttendanceLinks } from "@/components/live-attendance";
import { useEffect, useState } from "react";
import type { MyTeamOverview } from "@academy/contracts";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { PersonDue } from "@/components/person-due";
import { api } from "@/lib/api";
import { useFeedback } from "@/components/admin";
import { Badge, Button, Input, Select } from "@/components/ui";
import { Fold, Folds } from "@/components/fold";
import { ListToolbar, matches } from "@/components/summary-list";

export default function MyTeamPage() {
  const { session } = useAuth();
  const { t, date } = useI18n();
  const { run, quiet, view } = useFeedback();
  const [overview, setOverview] = useState<MyTeamOverview | null>(null);
  const [dueBefore, setDueBefore] = useState("");
  const [department, setDepartment] = useState("");
  const [search, setSearch] = useState("");
  const [state, setState] = useState<"" | "overdue" | "open" | "done">("");
  const token = session?.token;
  useEffect(() => {
    let active = true;
    setOverview(null);
    if (token)
      void quiet(async () => {
        const value = await api.management.overview(token, dueBefore);
        if (active) setOverview(value);
      });
    return () => {
      active = false;
    };
  }, [token, dueBefore, quiet]);
  if (!token) return null;
  // One folded line per person (no unbounded open list); people with overdue trainings first open.
  const people = (overview?.people ?? []).filter(
    (p) =>
      (!department || p.department?.toLocaleLowerCase().includes(department.toLocaleLowerCase())) &&
      matches(search, p.name, p.jobTitle, p.department) &&
      (!state || p.trainings.some((x) => x.state === state)),
  );
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{t("management.myTeam")}</h1>
      {view}
      <ListToolbar
        search={search}
        onSearch={setSearch}
        count={overview?.people.length}
        shown={people.length}
        filters={
          <>
            <Select
              value={state}
              onChange={(e) => setState(e.target.value as typeof state)}
              aria-label={t("management.state")}
              className="!w-auto"
            >
              <option value="">{t("management.allStates")}</option>
              {(["overdue", "open", "done"] as const).map((x) => (
                <option key={x} value={x}>
                  {t(`management.${x}`)}
                </option>
              ))}
            </Select>
            <Input
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder={t("management.department")}
              aria-label={t("management.department")}
              className="!w-44"
            />
            <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
              {t("management.dueBefore")}
              <Input type="date" value={dueBefore} onChange={(e) => setDueBefore(e.target.value)} className="!w-auto" />
            </label>
          </>
        }
      />
      <AttendanceLinks />
      {overview?.people.length === 0 && <p>{t("management.empty")}</p>}
      <Folds>
        {people.map((p) => {
          const overdue = p.trainings.filter((x) => x.state === "overdue").length;
          const open = p.trainings.filter((x) => x.state === "open").length;
          return (
            <Fold
              key={p.userId}
              title={p.name}
              meta={[p.jobTitle, p.department, p.location].filter(Boolean).join(" · ")}
              defaultOpen={overdue > 0 && people.length <= 10}
              aside={
                <>
                  {overdue > 0 && <Badge tone="amber">{t("management.overdueCount", { count: overdue })}</Badge>}
                  {open > 0 && <Badge>{t("management.openCount", { count: open })}</Badge>}
                </>
              }
            >
              {!p.trainings.length && <p className="text-sm text-slate-500">{t("management.noTrainings")}</p>}
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {p.trainings.map((training) => (
                  <li key={training.requirementId} className="space-y-2 py-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-medium">{training.course.title}</span>
                      <Badge
                        tone={training.state === "overdue" ? "amber" : training.state === "done" ? "green" : "slate"}
                      >
                        {t(`management.${training.state}`)}
                      </Badge>
                      {training.dueAt && (
                        <span className="text-sm">
                          {t("management.due")}: <PersonDue at={training.dueAt} zone={p.timeZone} />
                        </span>
                      )}
                      {training.kind === "mandatory" && training.history.some((r) => r.status === "open") && (
                        <Button
                          variant="secondary"
                          onClick={() =>
                            void run(async () => {
                              const result = await api.management.remind(token, p.userId, training.requirementId);
                              return t(result.sent ? "management.reminded" : "management.alreadyReminded");
                            })
                          }
                        >
                          {t("management.remind")}
                        </Button>
                      )}
                    </div>
                    <details className="text-sm">
                      <summary className="cursor-pointer">{t("management.history")}</summary>
                      <ul className="mt-2 space-y-1">
                        {training.history.map((round) => (
                          <li key={round.id}>
                            {date(round.completedAt ?? round.dueAt)} —{" "}
                            {round.status === "completed" ? (
                              <Link className="text-brand-600 underline" href={`/certificates/${round.id}`}>
                                {t("management.certificate")}
                              </Link>
                            ) : (
                              t("management.open")
                            )}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                ))}
              </ul>
            </Fold>
          );
        })}
      </Folds>
    </div>
  );
}
