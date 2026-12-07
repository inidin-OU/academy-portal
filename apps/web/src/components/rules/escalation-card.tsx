"use client";
/** The standard escalation's settings (ADR 0029), the rules page's third part, with its own draft. */
import { useState } from "react";
import type { EscalationSettings } from "@academy/contracts";
import { Badge, Button, Field, Input } from "@/components/ui";
import { useFeedback } from "@/components/admin";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

export function EscalationCard({
  token,
  value,
  onSaved,
}: {
  token: string;
  value: EscalationSettings;
  onSaved: (v: EscalationSettings) => void;
}) {
  const { t } = useI18n();
  const { run, view } = useFeedback();
  const [draft, setDraft] = useState(value);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          onSaved((await api.rules.escalation(token, draft)).escalation);
          return t("rules.saved");
        });
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">{t("rules.escalation.title")}</h3>
        <Badge>{t("rules.standard")}</Badge>
      </div>
      <p className="text-sm text-slate-500">{t("rules.escalation.intro")}</p>
      <p className="text-sm text-slate-500">{t("rules.escalation.offUntil")}</p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
        />
        {t("rules.enabled")}
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("rules.escalation.leadDays")}>
          <Input
            type="number"
            min={1}
            max={90}
            value={draft.leadDays}
            onChange={(e) => setDraft({ ...draft, leadDays: Number(e.target.value) || 1 })}
          />
        </Field>
        <Field label={t("rules.escalation.lineDays")}>
          <Input
            type="number"
            min={2}
            max={180}
            value={draft.lineDays}
            onChange={(e) => setDraft({ ...draft, lineDays: Number(e.target.value) || 2 })}
          />
        </Field>
      </div>
      {view}
      <Button type="submit">{t("common.save")}</Button>
    </form>
  );
}
