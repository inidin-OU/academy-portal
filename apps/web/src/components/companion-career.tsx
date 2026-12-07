"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { CareerSkill, CareerView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ErrorText, Field, Select } from "./ui";
import { MascotStill } from "./mascot";

function Skills({ skills }: { skills: CareerSkill[] }) {
  const { t } = useI18n();
  return (
    <ul className="space-y-1 text-sm">
      {skills.map((s) => (
        <li key={s.skillId} className="flex flex-wrap items-baseline justify-between gap-2">
          <span>
            {s.name}
            {s.esco && (
              <a
                href={s.esco.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-1 text-xs text-slate-400 hover:underline"
                title={s.esco.label}
              >
                ESCO
              </a>
            )}
          </span>
          <span
            className={`text-xs ${s.status === "met" ? "text-emerald-700 dark:text-emerald-400" : "text-slate-500"}`}
          >
            {t(`mentor.career.status.${s.status}`, { target: s.target, level: s.level ?? 0 })}
          </span>
          {s.courses.length > 0 && (
            <span className="w-full text-xs text-slate-500">
              {t("mentor.career.courses")}{" "}
              {s.courses.map((c, i) => (
                <span key={c.id}>
                  {i > 0 && ", "}
                  <Link href={`/courses/${c.id}`} className="hover:underline">
                    {c.title}
                  </Link>
                </span>
              ))}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * My role, the role I aim for and my required trainings (ADR 0146). Only the person sees this: the
 * target role is kept in their vault, and the companion advises them alone.
 */
export function CompanionCareer() {
  const { session } = useAuth();
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [view, setView] = useState<CareerView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api.companionCareer(session.token).then(setView, (err) => setError(errorText(err)));
  }, [session, errorText]);

  if (!view?.inOrganisation) return <ErrorText error={error} />;
  const setTarget = async (profileId: string | null) => {
    if (!session) return;
    try {
      setView(await api.setCareerTarget(session.token, profileId));
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <section className="space-y-3" data-testid="companion-career">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        {/* The figure with its explorer's accessory (ADR 0368, plan 7.1). */}
        <MascotStill slot="role.plan.pose" size={48} />
        {t("mentor.career.title")}
      </h2>
      <p className="text-sm text-slate-500">{t("mentor.career.intro")}</p>
      {view.trainings.length > 0 && (
        <div className="rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800">
          <p className="mb-1 font-medium">{t("mentor.career.trainings")}</p>
          <ul className="space-y-1">
            {view.trainings.map((tr) => (
              <li key={tr.courseId} className="flex flex-wrap justify-between gap-2">
                <Link href={`/courses/${tr.courseId}`} className="hover:underline">
                  {tr.title}
                </Link>
                {tr.dueAt && (
                  <span className={`text-xs ${tr.overdue ? "text-red-700 dark:text-red-400" : "text-slate-500"}`}>
                    {t(tr.overdue ? "mentor.career.overdue" : "mentor.career.due", {
                      date: date(tr.dueAt),
                    })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {view.role && (
        <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
          <p className="mb-1 text-sm font-medium">{t("mentor.career.role", { name: view.role.name })}</p>
          <Skills skills={view.role.skills} />
        </div>
      )}
      {view.profiles.length > 0 && (
        <Field label={t("mentor.career.target")} hint={t("mentor.career.targetHint")}>
          <Select
            value={view.target?.profileId ?? ""}
            onChange={(e) => void setTarget(e.target.value || null)}
            data-testid="career-target"
          >
            <option value="">{t("mentor.career.noTarget")}</option>
            {view.profiles
              .filter((p) => p.id !== view.role?.profileId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </Select>
        </Field>
      )}
      {view.target && (
        <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
          <p className="mb-1 text-sm font-medium">{t("mentor.career.toward", { name: view.target.name })}</p>
          <Skills skills={view.target.skills} />
        </div>
      )}
      <ErrorText error={error} />
    </section>
  );
}
