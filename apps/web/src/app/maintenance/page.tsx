"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandLogo } from "@/components/brand";
import { LanguagePicker } from "@/components/language-picker";
import { buttonClass } from "@/components/ui";
import { NeutralMascot } from "@/components/mascot/neutral";
import { API_URL } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** What GET /v1/public/maintenance answers (apps/api/src/ops/maintenance.ts). */
interface MaintenanceState {
  phase: "none" | "announced" | "warning" | "locked" | "testing";
  window: {
    startsAt: string;
    plannedEndAt: string;
    lockedSince: string | null;
    overrun: boolean;
    note: Record<string, string>;
  } | null;
}

const EVERY_MS = 60_000;

/**
 * The maintenance page (ADR 0284): every page of the portal shows it while a maintenance window is
 * locked (proxy.ts, and lib/api.ts on a 503 maintenance). It asks every minute whether the lock
 * ended. A plain page: no forms, nothing that needs the API besides the state.
 */
export default function MaintenancePage() {
  const { t, locale, dateTime } = useI18n();
  const [state, setState] = useState<MaintenanceState | null>(null);

  useEffect(() => {
    let stop = false;
    const ask = () =>
      fetch(`${API_URL}/v1/public/maintenance`, { cache: "no-store" })
        .then((res) => (res.ok ? (res.json() as Promise<MaintenanceState>) : null))
        .then((s) => {
          if (!stop && s) setState(s);
        })
        .catch(() => {});
    void ask();
    const timer = setInterval(ask, EVERY_MS);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, []);

  const locked = !state || state.phase === "locked" || state.phase === "testing";
  const w = state?.window;
  const note = w ? (w.note[locale] ?? w.note.en ?? Object.values(w.note)[0]) : undefined;
  const time = w ? dateTime(w.plannedEndAt) : null;

  return (
    <main className="hero-glow flex min-h-dvh flex-col px-4 pt-6">
      <div className="flex justify-end">
        <LanguagePicker compact />
      </div>
      <div className="flex flex-1 items-center justify-center py-6">
        <div className="w-full max-w-md space-y-6 text-center">
          <div className="flex justify-center">
            <BrandLogo size={52} />
          </div>
          {locked ? (
            <>
              {/* The neutral figure asleep (ADR 0368): the API is closed, so no operator's set is asked for. */}
              <div className="flex justify-center">
                <NeutralMascot slot="pose.sleeping" size={96} />
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-brand-600">{t("maintenance.title")}</h1>
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 text-left text-sm text-slate-700 shadow-md dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                <p>{t("maintenance.body")}</p>
                {w &&
                  (w.overrun ? (
                    <p className="font-medium text-amber-700 dark:text-amber-300">{t("maintenance.overrun")}</p>
                  ) : (
                    <p className="font-medium">{t("maintenance.until", { time: time! })}</p>
                  ))}
                {note && (
                  <p className="rounded-lg bg-slate-100 px-3 py-2 dark:bg-slate-800">
                    <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                      {t("maintenance.noteLabel")}
                    </span>
                    {note}
                  </p>
                )}
                <p className="text-xs text-slate-500">{t("maintenance.checking")}</p>
              </div>
            </>
          ) : (
            <>
              <h1 className="text-2xl font-bold tracking-tight text-brand-600">{t("maintenance.back")}</h1>
              <Link href="/login" className={buttonClass("primary")}>
                {t("maintenance.signIn")}
              </Link>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
