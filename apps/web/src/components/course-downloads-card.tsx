"use client";

import { useEffect, useState } from "react";
import { Card, ErrorText, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** Whether the people a course was made for on request may download it (ADR 0161); by default as the organisation sets it. */
export function CourseDownloadsCard({ token, courseId }: { token: string; courseId: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [state, setState] = useState<{ downloads: boolean | null; organisation: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.courseDownloads(token, courseId).then(setState, () => setState(null));
  }, [token, courseId]);
  if (!state) return null;
  const value = state.downloads === null ? "org" : state.downloads ? "on" : "off";
  const change = async (next: string) => {
    const downloads = next === "org" ? null : next === "on";
    setError(null);
    try {
      await api.setCourseDownloads(token, courseId, downloads);
      setState({ ...state, downloads });
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Card className="space-y-2 p-5">
      <h3 className="font-semibold">{t("commons.org.downloads.title")}</h3>
      <p className="text-sm text-slate-500">{t("commons.org.downloads.hint")}</p>
      <Select value={value} onChange={(e) => void change(e.target.value)} className="max-w-sm">
        <option value="org">
          {t("commons.org.downloads.org", {
            state: state.organisation ? t("commons.org.downloads.stateOn") : t("commons.org.downloads.stateOff"),
          })}
        </option>
        <option value="on">{t("commons.org.downloads.on")}</option>
        <option value="off">{t("commons.org.downloads.off")}</option>
      </Select>
      <ErrorText error={error} />
    </Card>
  );
}
