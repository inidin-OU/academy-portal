"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { MyTraining } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Card, ErrorText } from "@/components/ui";

const stateTone = { done: "green", open: "brand", overdue: "amber" } as const;

/** Home: the person's required trainings, open and overdue first. */
export function MyTrainingsCard({ token }: { token: string }) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [trainings, setTrainings] = useState<MyTraining[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.myTrainings(token).then(
      (r) => setTrainings(r.trainings),
      (e) => setError(errorText(e)),
    );
    // errorText is recreated every render.
  }, [token, errorText]);
  if (!error && !trainings?.length) return null;
  const order = { overdue: 0, open: 1, done: 2 };
  const sorted = [...(trainings ?? [])].sort(
    (a, b) => order[a.state] - order[b.state] || (a.kind === b.kind ? 0 : a.kind === "mandatory" ? -1 : 1),
  );
  return (
    <Card className="space-y-3" data-testid="my-trainings">
      <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t("home.trainings.title")}</h2>
      <ErrorText error={error} />
      <ul className="space-y-2">
        {sorted.map((x) => (
          <li key={x.requirementId} className="space-y-0.5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/courses/${x.course.id}`} className="font-medium hover:underline">
                {x.course.title}
              </Link>
              <Badge tone={stateTone[x.state]}>{t(`home.trainings.state.${x.state}`)}</Badge>
            </div>
            <div className="text-xs text-slate-500">
              {t(`admin.teams.kind.${x.kind}`)}
              {x.state === "done" &&
                x.validUntil &&
                ` · ${t("home.trainings.validUntil", { date: date(x.validUntil) })}`}
              {x.state !== "done" && x.dueAt && ` · ${t("home.trainings.dueOn", { date: date(x.dueAt) })}`}
              {x.history.find((h) => h.status === "completed") && (
                <>
                  {" · "}
                  <Link
                    href={`/certificates/${x.history.find((h) => h.status === "completed")!.id}`}
                    className="text-brand-600 hover:underline"
                  >
                    {t("badges.certificate.link")}
                  </Link>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
