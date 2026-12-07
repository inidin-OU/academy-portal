"use client";

import { useState } from "react";
import type { KnowledgeSettingsView } from "@academy/contracts";
import { Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { forgetFeatures } from "@/lib/features";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";

const MB = 1024 * 1024;

/** Megabytes held, with a decimal while small. */
export const megabytes = (number: (n: number, o?: Intl.NumberFormatOptions) => string, bytes: number) =>
  number(bytes / MB, { maximumFractionDigits: bytes < 10 * MB ? 1 : 0 });

/** Switches knowledge sources on or off for the organisation (ADR 0022) and tells the menu. */
function useSwitch(token: string, onChange: (s: KnowledgeSettingsView) => void) {
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (active: boolean) => {
    setBusy(true);
    setError(null);
    api.knowledge
      .setActive(token, active)
      .then(
        (s) => {
          forgetFeatures();
          onChange(s);
        },
        (err) => setError(errorText(err)),
      )
      .finally(() => setBusy(false));
  };
  return { busy, error, set };
}

/** What the organisation may hold and holds now. */
function Limits({ settings }: { settings: KnowledgeSettingsView }) {
  const { t, number } = useI18n();
  const { limits, usage } = settings;
  const rows = [
    {
      label: t("knowledge.settings.documents"),
      used: usage.documents,
      limit: limits.documents,
      text: `${number(usage.documents)} / ${number(limits.documents)}`,
    },
    {
      label: t("knowledge.settings.storage"),
      used: usage.storageBytes / MB,
      limit: limits.storageMb,
      text: `${megabytes(number, usage.storageBytes)} / ${number(limits.storageMb)} MB`,
    },
    {
      label: t("knowledge.settings.fileReads"),
      used: usage.fileReadsToday,
      limit: limits.fileReadsPerDay,
      text: `${number(usage.fileReadsToday)} / ${number(limits.fileReadsPerDay)}`,
    },
  ];
  return (
    <dl className="grid gap-3 sm:grid-cols-3" data-testid="knowledge-limits">
      {rows.map((r) => {
        const share = Math.min(1, r.limit ? r.used / r.limit : 0);
        return (
          <div key={r.label} className="space-y-1">
            <dt className="text-xs text-slate-500">{r.label}</dt>
            <dd className="text-sm font-medium tabular-nums">{r.text}</dd>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden>
              <div
                className={`h-full rounded-full ${share >= 1 ? "bg-red-500" : share >= 0.8 ? "bg-amber-500" : "bg-teal-500"}`}
                style={{ width: `${share * 100}%` }}
              />
            </div>
          </div>
        );
      })}
    </dl>
  );
}

/** While knowledge sources are off: who switches them on, and, once the platform allows them, the switch. */
export function KnowledgeOff({
  token,
  settings,
  onChange,
}: {
  token: string;
  settings: KnowledgeSettingsView;
  onChange: (s: KnowledgeSettingsView) => void;
}) {
  const { t } = useI18n();
  const { busy, error, set } = useSwitch(token, onChange);
  return (
    <Card className="space-y-3" data-testid="knowledge-off">
      <h2 className="font-semibold">{settings.allowed ? t("knowledge.settings.offTitle") : t("knowledge.offTitle")}</h2>
      <p className="text-sm text-slate-600 dark:text-slate-400">{t("knowledge.offWhat")}</p>
      {settings.allowed ? (
        <>
          <p className="text-sm text-slate-600 dark:text-slate-400">{t("knowledge.settings.allowedHint")}</p>
          <Limits settings={settings} />
          <ErrorText error={error} />
          <Button type="button" disabled={busy} onClick={() => set(true)} data-testid="knowledge-switch-on">
            {t("knowledge.settings.switchOn")}
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm text-slate-600 dark:text-slate-400">{t("knowledge.off")}</p>
        </>
      )}
    </Card>
  );
}

/** While on: what the organisation holds against its limits, and the switch to turn it off. */
export function KnowledgeOn({
  token,
  settings,
  onChange,
}: {
  token: string;
  settings: KnowledgeSettingsView;
  onChange: (s: KnowledgeSettingsView) => void;
}) {
  const { t } = useI18n();
  const { busy, error, set } = useSwitch(token, onChange);
  return (
    <Card className="space-y-3" data-testid="knowledge-on">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{t("knowledge.settings.onTitle")}</h2>
          <p className="text-xs text-slate-500">{t("knowledge.settings.limitsHint")}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={async () => (await askConfirm(t("knowledge.settings.switchOffConfirm"))) && set(false)}
          data-testid="knowledge-switch-off"
        >
          {t("knowledge.settings.switchOff")}
        </Button>
      </div>
      <Limits settings={settings} />
      <ErrorText error={error} />
    </Card>
  );
}
