"use client";

import { useState } from "react";
import { cefrLevels, type CourseLanguage } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { CONTENT_LANGUAGES, languageLabel, useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Card, ErrorText, Field, Input, Select } from "./ui";

/** The instruction languages the platform is written in. */

/**
 * Course settings → Language (ADR 0204): whether the course teaches a language, which one, the
 * language it explains in and its CEFR level. Spoken questions name their own language.
 */
export function CourseLanguageCard({
  courseId,
  value,
  onChanged,
}: {
  courseId: string;
  value: CourseLanguage | null | undefined;
  onChanged: (v: CourseLanguage | null) => void;
}) {
  const { t, locale } = useI18n();
  const { session } = useAuth();
  const errorText = useErrorText();
  const [on, setOn] = useState(!!value);
  const [target, setTarget] = useState(value?.target ?? "");
  const [instruction, setInstruction] = useState(
    value?.instruction ?? CONTENT_LANGUAGES.find((l) => locale.startsWith(l)) ?? "en",
  );
  const [level, setLevel] = useState<CourseLanguage["level"]>(value?.level ?? "A1");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!session) return null;
  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const next = on ? { target: target.trim(), instruction, level } : null;
      const r = await api.setCourseLanguage(session!.token, courseId, next);
      onChanged(r.language);
      setSaved(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="space-y-3" data-testid="course-language">
      <div>
        <h2 className="font-semibold">{t("author.language.title")}</h2>
        <p className="text-sm text-slate-500">{t("author.language.intro")}</p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={on} onChange={(e) => (setOn(e.target.checked), setSaved(false))} />
        {t("author.language.teaches")}
      </label>
      {on && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("author.language.target")} hint={t("author.language.targetHint")}>
            <Input
              value={target}
              required
              pattern="[a-z]{2}(-[A-Z]{2})?"
              placeholder="es"
              onChange={(e) => (setTarget(e.target.value), setSaved(false))}
            />
          </Field>
          <Field label={t("author.language.instruction")}>
            <Select value={instruction} onChange={(e) => (setInstruction(e.target.value), setSaved(false))}>
              {CONTENT_LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {languageLabel(l)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("author.language.level")} hint={t("author.language.levelHint")}>
            <Select
              value={level}
              onChange={(e) => (setLevel(e.target.value as CourseLanguage["level"]), setSaved(false))}
            >
              {cefrLevels.map((l) => (
                <option key={l} value={l}>
                  {l === "pre_a1" ? t("trainer.levels.preA1") : l}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      )}
      <div className="flex items-center gap-3">
        <Button
          type="button"
          disabled={busy || (on && !/^[a-z]{2}(-[A-Z]{2})?$/.test(target.trim()))}
          onClick={() => void save()}
        >
          {t("common.save")}
        </Button>
        {saved && (
          <span className="text-sm text-emerald-700" role="status">
            {t("author.language.saved")}
          </span>
        )}
      </div>
      <ErrorText error={error} />
    </Card>
  );
}
