"use client";

import { useCallback, useEffect, useState } from "react";
import type { OrgCourseSettings } from "@academy/contracts";
import { Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Courses on request for the organisation's people (ADR 0161): whether they may order, one course's
 * caps, downloads and how many a person may order a month (ADR 0166). An order that would need
 * more than its caps ends (ADR 0251): no budget to approve afterwards.
 */
export function OrgCourseRequestsPanel({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [settings, setSettings] = useState<OrgCourseSettings | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.orgCourseSettings(token).then(
      (r) => setSettings(r.settings),
      (err) => setError(errorText(err)),
    );
    // errorText is new on every render: as a dependency it would reload (and overwrite) at each keystroke.
  }, [token, errorText]);
  useEffect(load, [load]);

  if (!settings) return <ErrorText error={error} />;

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    setSaved(false);
    try {
      await fn();
      load();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  };

  return (
    <div className="space-y-6" data-testid="org-course-requests">
      <Card className="space-y-4 p-5">
        <div>
          <h2 className="font-semibold">{t("commons.org.settings.title")}</h2>
          <p className="text-sm text-slate-500">{t("commons.org.settings.hint")}</p>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={settings.requests}
            onChange={(e) => setSettings({ ...settings, requests: e.target.checked })}
            className="mt-1"
          />
          <span>
            {t("commons.org.settings.requests")}
            <span className="block text-slate-500">{t("commons.org.settings.requestsHint")}</span>
          </span>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("commons.org.settings.costCap")}>
            <Input
              type="number"
              min={0.05}
              max={100}
              step={0.5}
              value={settings.costCap}
              onChange={(e) => setSettings({ ...settings, costCap: Number(e.target.value) })}
            />
          </Field>
          <Field label={t("commons.org.settings.hardCap")}>
            <Input
              type="number"
              min={0.05}
              max={100}
              step={0.5}
              value={settings.hardCap}
              onChange={(e) => setSettings({ ...settings, hardCap: Number(e.target.value) })}
            />
          </Field>
        </div>
        <p className="text-xs text-slate-500">{t("commons.org.settings.capsHint")}</p>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={settings.downloads}
            onChange={(e) => setSettings({ ...settings, downloads: e.target.checked })}
            className="mt-1"
          />
          <span>
            {t("commons.org.settings.downloads")}
            <span className="block text-slate-500">{t("commons.org.settings.downloadsHint")}</span>
          </span>
        </label>
        <div className="space-y-2">
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.perPersonMonth !== null}
              onChange={(e) => setSettings({ ...settings, perPersonMonth: e.target.checked ? 2 : null })}
              className="mt-1"
              data-testid="course-limit"
            />
            <span>
              {t("commons.org.settings.limit")}
              <span className="block text-slate-500">{t("commons.org.settings.limitHint")}</span>
            </span>
          </label>
          {settings.perPersonMonth !== null && (
            <Field label={t("commons.org.settings.perMonth")}>
              <Input
                type="number"
                min={1}
                max={100}
                step={1}
                value={settings.perPersonMonth}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    perPersonMonth: Math.min(100, Math.max(1, Math.round(Number(e.target.value) || 1))),
                  })
                }
                className="w-32"
              />
            </Field>
          )}
        </div>
        <div className="flex items-center gap-3">
          <Button
            type="button"
            onClick={() => void act(() => api.saveOrgCourseSettings(token, settings)).then((ok) => setSaved(ok))}
          >
            {t("commons.org.settings.save")}
          </Button>
          {saved && <span className="text-sm text-emerald-600">{t("commons.org.settings.saved")}</span>}
        </div>
      </Card>

      <ErrorText error={error} />
    </div>
  );
}
