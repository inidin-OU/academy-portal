"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Card, ErrorText } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

type Functions = { tutor: boolean; readAloud: boolean };

/**
 * What the course opens for people who come from another learning platform (cmi5, LTI; ADR 0429):
 * nothing by default. They see the course and nothing else of the organisation either way.
 */
export function LmsFunctionsCard({ token, courseId }: { token: string; courseId: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [value, setValue] = useState<Functions | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.lmsFunctions(token, courseId).then(setValue, (e) => setError(errorText(e)));
  }, [token, courseId, errorText]);
  const change = async (next: Functions) => {
    setError(null);
    const before = value;
    setValue(next);
    try {
      setValue(await api.setLmsFunctions(token, courseId, next));
    } catch (e) {
      setValue(before);
      setError(errorText(e));
    }
  };
  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-medium">{t("author.lmsFunctions.title")}</h2>
        <p className="text-sm text-slate-500">{t("author.lmsFunctions.hint")}</p>
      </div>
      {value && (
        <div className="space-y-2 text-sm">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={value.tutor}
              onChange={(e) => void change({ ...value, tutor: e.target.checked })}
            />
            <span>
              {t("author.lmsFunctions.tutor")}
              <span className="block text-xs text-slate-500">{t("author.lmsFunctions.tutorHint")}</span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={value.readAloud}
              onChange={(e) => void change({ ...value, readAloud: e.target.checked })}
            />
            <span>{t("author.lmsFunctions.readAloud")}</span>
          </label>
          <p className="text-xs text-slate-500">{t("author.lmsFunctions.limits")}</p>
        </div>
      )}
      <ErrorText error={error} />
    </Card>
  );
}
