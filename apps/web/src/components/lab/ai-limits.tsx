"use client";

import { useEffect, useState } from "react";
import { LAB_AI_DEFAULT_LIMITS, type ClassLabSettings } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Fold } from "@/components/fold";
import { Button, ErrorText, Field, Input } from "../ui";

/** A field's euros: empty is the default (null); a number from 0.01 to 1000, else undefined (invalid). */
function euros(text: string): number | null | undefined {
  if (text.trim() === "") return null;
  const n = Number(text.replace(",", "."));
  return Number.isFinite(n) && n >= 0.01 && n <= 1000 ? Math.round(n * 100) / 100 : undefined;
}

const shown = (v: number | null) => (v === null ? "" : String(v));

/**
 * What the workplace lab's agent may cost (ADR 0550, E3): per session and per learner and day, set by the
 * class's trainers; empty fields keep the platform's defaults. Folded beside the lab hours.
 */
export function LabAiLimitsFold({ token, classId }: { token: string; classId: string }) {
  const { t, number } = useI18n();
  const errorText = useErrorText();
  const [saved, setSaved] = useState<ClassLabSettings | null>(null);
  const [session, setSession] = useState("");
  const [day, setDay] = useState("");
  const [error, setError] = useState<string | null>(null);
  const take = (s: ClassLabSettings) => {
    setSaved(s);
    setSession(shown(s.aiSessionEur));
    setDay(shown(s.aiDayEur));
  };
  useEffect(() => {
    api
      .labTasks(token)
      .settings(classId)
      .then(
        (r) => take(r.settings),
        (e) => setError(errorText(e)),
      );
  }, [token, classId, errorText]);
  if (!saved) return error ? <ErrorText error={error} /> : null;
  const eur = (v: number) => number(v, { style: "currency", currency: "EUR" });
  const next = { aiSessionEur: euros(session), aiDayEur: euros(day) };
  const valid = next.aiSessionEur !== undefined && next.aiDayEur !== undefined;
  const changed = next.aiSessionEur !== saved.aiSessionEur || next.aiDayEur !== saved.aiDayEur;
  const state = t("lab.aiLimits.state", {
    session: eur(saved.aiSessionEur ?? LAB_AI_DEFAULT_LIMITS.sessionEur),
    day: eur(saved.aiDayEur ?? LAB_AI_DEFAULT_LIMITS.dayEur),
  });
  async function save() {
    setError(null);
    try {
      take((await api.labTasks(token).setSettings(classId, next)).settings);
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <Fold title={t("lab.aiLimits.title")} meta={state} testId="lab-ai-limits">
      <p className="mb-2 text-xs text-slate-500">{t("lab.aiLimits.hint")}</p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-40 flex-1">
          <Field label={t("lab.aiLimits.session")}>
            <Input
              inputMode="decimal"
              value={session}
              onChange={(e) => setSession(e.target.value)}
              placeholder={String(LAB_AI_DEFAULT_LIMITS.sessionEur)}
            />
          </Field>
        </div>
        <div className="min-w-40 flex-1">
          <Field label={t("lab.aiLimits.day")}>
            <Input
              inputMode="decimal"
              value={day}
              onChange={(e) => setDay(e.target.value)}
              placeholder={String(LAB_AI_DEFAULT_LIMITS.dayEur)}
            />
          </Field>
        </div>
        <Button type="button" variant="secondary" disabled={!valid || !changed} onClick={() => void save()}>
          {t("lab.aiLimits.save")}
        </Button>
      </div>
      <ErrorText error={error} />
    </Fold>
  );
}
