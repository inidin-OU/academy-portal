"use client";

/** A provider's card. */
import { askConfirm } from "@/components/dialogs";
import { Fold } from "@/components/fold";
import { FormDialog } from "@/components/form-dialog";
import { Badge, Button, ErrorText } from "@/components/ui";
import { type AiSetupPrefix, api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import {
  type AiConnectionView,
  type AiModelRole,
  type AiVendor,
  aiModelRoles,
  type AiModelView,
  aiPurposes,
  type AiSetupView,
} from "@academy/contracts";
import { useState } from "react";
import { type Apply, Done, isText, type Routes, thinks, useMoney, useVendorName } from "./common";
import { ProviderForm } from "./provider-form";

// ── A provider's card ────────────────────────────────────────────────────

/** The voice a speech model reads with: the chosen one, else the vendor's standard voice. */
function VoiceNote({ m, r, vendor }: { m: AiConnectionView["models"][AiModelRole]; r: AiModelRole; vendor: AiVendor }) {
  const { t } = useI18n();
  return (
    <>
      {m?.voice && (
        <span className="ml-2 text-xs text-slate-500">{t("aiSetup.providers.voiceIs", { voice: m.voice })}</span>
      )}
      {m && r === "speech" && !m.voice && vendor !== "compatible" && (
        <span className="ml-2 text-xs text-slate-500">
          {t("aiSetup.providers.voiceIs", {
            voice:
              vendor === "mistral" ? t("aiSetup.providers.voiceStandardMistral") : t("aiSetup.providers.voiceStandard"),
          })}
        </span>
      )}
    </>
  );
}

export function ProviderCard({
  token,
  prefix,
  apply,
  connection,
  routes,
  showGuide,
}: {
  token: string;
  prefix: AiSetupPrefix;
  apply: Apply;
  connection: AiConnectionView;
  routes: Routes;
  showGuide: boolean;
}) {
  const { t, dateTime } = useI18n();
  const vendorName = useVendorName();
  const money = useMoney();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const c = connection;
  const over = c.monthlyBudget !== null && c.spentThisMonth >= c.monthlyBudget;
  const hasModels = Object.keys(c.models).length > 0;
  const tasks = aiPurposes.filter((p) => routes[p]?.includes(c.id));

  async function act(fn: () => Promise<{ ai: AiSetupView }>, done: string) {
    setBusy(true);
    setNotice(null);
    const failed = await apply(fn);
    setBusy(false);
    setError(failed);
    if (!failed) setNotice(done);
  }

  async function remove() {
    const text = tasks.length
      ? t("aiSetup.providers.removeConfirmUsed", {
          name: c.name,
          tasks: tasks.map((p) => t(`aiSetup.purposes.${p}`)).join(", "),
        })
      : t("aiSetup.providers.removeConfirmUnused", { name: c.name });
    if (await askConfirm(text))
      void act(() => api.aiSetup.removeConnection(token, prefix, c.id), t("aiSetup.providers.removed"));
  }

  const price = (m: AiModelView) => {
    // Speech is priced per minute of audio heard, or per million characters read; input only.
    if (m.role === "transcription" || m.role === "speech")
      return m.inputPrice === null
        ? null
        : t(
            m.role === "transcription"
              ? "aiSetup.providers.modelPricePerMinute"
              : "aiSetup.providers.modelPricePerMillionChars",
            { price: money(m.inputPrice) },
          );
    return m.inputPrice === null && m.outputPrice === null
      ? null
      : t("aiSetup.providers.modelPrice", {
          input: m.inputPrice === null ? "–" : money(m.inputPrice),
          output: m.outputPrice === null ? "–" : money(m.outputPrice),
        });
  };

  return (
    <Fold
      testId="ai-provider"
      id={`provider-${c.id}`}
      title={c.name}
      meta={[
        vendorName(c.vendor),
        c.keyHint && t("aiSetup.providers.keyHint", { hint: c.keyHint }),
        t("aiSetup.providers.usedFor", { count: tasks.length }),
      ]
        .filter(Boolean)
        .join(" · ")}
      aside={
        <Badge tone={c.checkError || over ? "amber" : "green"}>
          {c.checkError
            ? t("aiSetup.providers.failing")
            : over
              ? t("aiSetup.providers.overBudget")
              : t("aiSetup.providers.ok")}
        </Badge>
      }
    >
      {c.endpoint && <p className="text-xs break-all text-slate-500">{c.endpoint}</p>}
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
        {aiModelRoles.map((r) => {
          const m = c.models[r];
          return (
            <div key={r} className="contents">
              <dt className="text-slate-500">{t(`aiSetup.roles.${r}`)}</dt>
              <dd className="min-w-0 break-all">
                {m ? m.model : <span className="text-slate-400">{t("aiSetup.providers.noModel")}</span>}
                <VoiceNote m={m} r={r} vendor={c.vendor} />
                {m && price(m) && <span className="ml-2 text-xs text-slate-500">{price(m)}</span>}
                {m && isText(r) && (m.cacheReadPrice !== null || m.cacheWritePrice !== null) && (
                  <span className="ml-2 text-xs text-slate-500">
                    {t("aiSetup.providers.modelCachePrice", {
                      read: m.cacheReadPrice === null ? "–" : money(m.cacheReadPrice),
                      write: m.cacheWritePrice === null ? "–" : money(m.cacheWritePrice),
                    })}
                  </span>
                )}
                {m && isText(r) && (
                  <span className="ml-2 text-xs text-slate-500" data-testid="ai-model-effort">
                    {thinks(c.vendor)
                      ? m.effort
                        ? t("aiSetup.effort.shown", { level: t(`aiSetup.efforts.${m.effort}`) })
                        : t("aiSetup.effort.shownDefault", { level: t("aiSetup.efforts.medium") })
                      : t("aiSetup.effort.notUsed", { vendor: vendorName(c.vendor) })}
                  </span>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      <p className={over ? "text-sm text-amber-700 dark:text-amber-300" : "text-sm"}>
        {c.monthlyBudget === null
          ? t("aiSetup.providers.spentNoLimit", { spent: money(c.spentThisMonth) })
          : t("aiSetup.providers.spent", { spent: money(c.spentThisMonth), budget: money(c.monthlyBudget) })}
        {over && ` ${t("aiSetup.providers.overBudgetHint")}`}
      </p>
      {c.checkError ? (
        <p className="text-sm text-red-700 dark:text-red-400">
          {t("aiSetup.providers.checkFailed", { error: c.checkError })}
          {c.checkedAt && <span className="ml-2 text-xs text-slate-500">{dateTime(c.checkedAt)}</span>}
        </p>
      ) : (
        c.checkedAt && (
          <p className="text-xs text-slate-500">{t("aiSetup.providers.checkedOk", { date: dateTime(c.checkedAt) })}</p>
        )
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={busy || !hasModels}
          onClick={() => void act(() => api.aiSetup.check(token, prefix, c.id), t("aiSetup.providers.checked"))}
          aria-label={t("aiSetup.providers.checkLabel", { name: c.name })}
        >
          {busy ? t("aiSetup.providers.checking") : t("aiSetup.providers.check")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          aria-expanded={editing}
          onClick={() => setEditing((v) => !v)}
          aria-label={t("aiSetup.providers.editLabel", { name: c.name })}
        >
          {t("aiSetup.edit")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={remove}
          aria-label={t("aiSetup.providers.removeLabel", { name: c.name })}
        >
          {t("aiSetup.remove")}
        </Button>
      </div>
      <Done text={notice} />
      <ErrorText error={error} />
      <FormDialog
        open={editing}
        onClose={() => setEditing(false)}
        size="lg"
        title={t("aiSetup.providers.editTitle", { name: c.name })}
      >
        <ProviderForm
          token={token}
          prefix={prefix}
          apply={apply}
          connection={c}
          guideOpen={false}
          showGuide={showGuide}
          onDone={(saved) => {
            setEditing(false);
            if (saved) setNotice(t("aiSetup.saved"));
          }}
        />
      </FormDialog>
    </Fold>
  );
}
