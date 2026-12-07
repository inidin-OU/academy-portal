"use client";

import { useEffect, useState } from "react";
import { Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { forgetFeatures, useFeatures } from "@/lib/features";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { MoreHelp } from "@/components/more-help";
import { Explain } from "@/components/steps";

/** Whether learners may ask the companion about the organisation's knowledge (ADR 0020); staff always may. */
function KnowledgeForLearners({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.knowledgeForLearners(token).then(
      (r) => setEnabled(r.enabled),
      () => setEnabled(null),
    );
  }, [token]);
  if (enabled === null) return null;
  const change = async (next: boolean) => {
    setError(null);
    try {
      setEnabled((await api.setKnowledgeForLearners(token, next)).enabled);
      forgetFeatures();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5" checked={enabled} onChange={(e) => void change(e.target.checked)} />
        <span>
          <span className="font-medium">{t("portal.aiAccess.knowledgeToggle")}</span>
          <span className="block text-slate-500">
            {t(enabled ? "portal.aiAccess.knowledgeOn" : "portal.aiAccess.knowledgeOff")}
          </span>
        </span>
      </label>
      <ErrorText error={error} />
    </>
  );
}

/** Admin → Integrations: whether students and mentees get the organisation's AI companion. */
export function AiForLearners({ token }: { token: string }) {
  const features = useFeatures();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.aiForLearners(token).then(
      (r) => setEnabled(r.enabled),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);

  async function change(next: boolean) {
    setBusy(true);
    setError(null);
    try {
      setEnabled((await api.setAiForLearners(token, next)).enabled);
      forgetFeatures();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">{t("portal.aiAccess.title")}</h2>
        <Explain text={t("portal.aiAccess.intro")} className="mt-1 max-w-3xl" />
        <MoreHelp to="integrations/ai" />
      </div>
      {enabled !== null && (
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={enabled}
            disabled={busy}
            onChange={(e) => void change(e.target.checked)}
          />
          <span>
            <span className="font-medium">{t("portal.aiAccess.toggle")}</span>
            <span className="block text-slate-500">{t(enabled ? "portal.aiAccess.on" : "portal.aiAccess.off")}</span>
          </span>
        </label>
      )}
      {features?.knowledgeSources && <KnowledgeForLearners token={token} />}
      <VoiceMinutesSetting token={token} />
      <ErrorText error={error} />
    </Card>
  );
}

/** Minutes a day each person may speak with the AI in the conversation mode (ADR 0202); empty: no limit. */
function VoiceMinutesSetting({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [value, setValue] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.voiceMinutes(token).then(
      (r) => setValue(r.perPerson === null ? "" : String(r.perPerson)),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  if (value === null) return error ? <ErrorText error={error} /> : null;
  async function save() {
    setError(null);
    setSaved(false);
    try {
      const r = await api.setVoiceMinutes(token, value!.trim() ? Math.max(0, Math.round(Number(value))) : null);
      setValue(r.perPerson === null ? "" : String(r.perPerson));
      setSaved(true);
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <div className="flex flex-wrap items-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
      <Field label={t("voice.admin.minutes")} hint={t("voice.admin.minutesHint")}>
        <Input
          type="number"
          min={0}
          max={600}
          step={1}
          value={value}
          onChange={(e) => (setValue(e.target.value), setSaved(false))}
          className="w-32"
        />
      </Field>
      <Button type="button" variant="secondary" onClick={() => void save()}>
        {t("common.save")}
      </Button>
      {saved && (
        <span className="pb-2 text-sm text-emerald-700" role="status">
          {t("voice.admin.saved")}
        </span>
      )}
      <ErrorText error={error} />
    </div>
  );
}
