"use client";

// Admin → Integrations → Other services: the organisation's own service keys, one window each, and the picture order.

import { useCallback, useEffect, useState } from "react";
import type { IntegrationProvider, IntegrationView, LlmVendor } from "@academy/contracts";
import { Badge, Button, ErrorText, Field, Input } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { SummaryList, SummaryRow } from "@/components/summary-list";
import { Explain } from "@/components/steps";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import {
  GeneratorFields,
  GeneratorGuide,
  PictureOrderSettings,
  useGeneratorInput,
} from "@/components/picture-generator-settings";
import { imageGenerators } from "@academy/contracts";

/** Brand names, not translated. */
export const PROVIDER_NAMES: Record<IntegrationProvider, string> = {
  heygen: "HeyGen",
  synthesia: "Synthesia",
  liveavatar: "LiveAvatar",
  deepl: "DeepL",
  bfl: "FLUX (Black Forest Labs)",
  openai: "OpenAI GPT Image",
  gemini_image: "Google Gemini (Nano Banana)",
  firefly: "Adobe Firefly",
  pexels: "Pexels",
  pixabay: "Pixabay",
  speech: "Whisper",
  embeddings: "Embeddings",
  llm: "LLM",
};

/** Brand names of the language model's vendors (an own server is named in the messages). */
export const LLM_VENDOR_NAMES: Record<Exclude<LlmVendor, "compatible">, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  mistral: "Mistral AI",
  gemini: "Google Gemini",
};

/** The AI providers (language models, embeddings, speech recognition and output) are set up in the AI panel, not here. */
const SHOWN = [
  "deepl",
  "heygen",
  "synthesia",
  "liveavatar",
  "bfl",
  "gemini_image",
  "firefly",
  "openai",
  "pexels",
  "pixabay",
] as const;

/** A service's key, in a window: what it is for, how it is connected, a new key, disconnecting. */
function ServiceDialog({
  token,
  view,
  onChange,
  onClose,
  onDone,
}: {
  token: string;
  view: IntegrationView;
  onChange: (v: IntegrationView) => void;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const provider = PROVIDER_NAMES[view.provider];
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { generator, input, setInput, changed, ready, body } = useGeneratorInput(view, apiKey);

  async function save() {
    setError(null);
    try {
      const { integration } = await api.saveIntegration(token, view.provider, body());
      onChange(integration);
      onDone(t("admin.integrations.saved", { provider }));
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  async function disconnect() {
    if (!(await askConfirm(t("admin.integrations.disconnectConfirm", { provider })))) return;
    setError(null);
    try {
      const { integration } = await api.disconnectIntegration(token, view.provider);
      onChange(integration);
      onDone(t("admin.integrations.disconnected", { provider }));
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <FormDialog
      open
      onClose={onClose}
      title={provider}
      intro={t(`admin.integrations.${view.provider}About`)}
      onSubmit={save}
      submitLabel={view.connected ? t("admin.integrations.replace") : t("admin.integrations.connect")}
      submitDisabled={!ready}
      error={error}
      dirty={!!apiKey || changed}
      testId={`integration-${view.provider}`}
      extra={
        view.connected && (
          <Button type="button" variant="ghost" onClick={disconnect}>
            {t("admin.integrations.disconnect")}
          </Button>
        )
      }
    >
      {view.connected && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          {view.accountName && (
            <span className="font-medium">{t("admin.integrations.connectedAs", { account: view.accountName })}</span>
          )}
          {view.keyHint && (
            <span className="text-xs text-slate-500">{t("admin.integrations.keyHint", { hint: view.keyHint })}</span>
          )}
          {view.updatedAt && <span className="text-xs text-slate-500">{dateTime(view.updatedAt)}</span>}
          {(view.provider === "heygen" || view.provider === "synthesia") && (
            <span
              className={
                view.webhook
                  ? "text-xs text-teal-700 dark:text-emerald-300"
                  : "text-xs text-amber-700 dark:text-amber-300"
              }
            >
              {view.webhook ? t("admin.integrations.webhookOn") : t("admin.integrations.webhookOff")}
            </span>
          )}
        </div>
      )}
      {generator && (
        <>
          <GeneratorGuide provider={generator} name={provider} open={!view.connected} />
          <GeneratorFields provider={generator} value={input} onChange={setInput} />
        </>
      )}
      <Field
        label={generator === "firefly" ? t("admin.integrations.pictures.secret") : t("admin.integrations.apiKey")}
        hint={
          view.connected
            ? t("admin.integrations.apiKeyReplace")
            : t(`admin.integrations.${view.provider as Exclude<IntegrationProvider, "llm">}Where`)
        }
      >
        <Input
          type="password"
          autoComplete="off"
          spellCheck={false}
          autoFocus={!generator}
          required={!changed}
          minLength={8}
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
        />
      </Field>
      {view.provider === "heygen" && <p className="text-xs text-slate-500">{t("admin.integrations.heygenNote")}</p>}
    </FormDialog>
  );
}

/**
 * Admin → Integrations: the organisation's own DeepL, HeyGen, Synthesia, LiveAvatar and picture
 * accounts, one line each (connected or not, the key's end); a service's key opens in a window.
 * Its AI providers (also speech recognition) have their own panel.
 */
export function IntegrationSettings({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [views, setViews] = useState<IntegrationView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState<IntegrationProvider | null>(null);

  const load = useCallback(() => {
    api.integrations(token).then(
      (r) => setViews(r.integrations),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);
  const onChange = (next: IntegrationView) =>
    setViews((all) => all && all.map((v) => (v.provider === next.provider ? next : v)));
  const shown = (views ?? [])
    .filter((v) => (SHOWN as readonly string[]).includes(v.provider))
    .sort(
      (a, b) =>
        SHOWN.indexOf(a.provider as (typeof SHOWN)[number]) - SHOWN.indexOf(b.provider as (typeof SHOWN)[number]),
    );
  const current = open ? shown.find((v) => v.provider === open) : undefined;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("admin.integrations.title")}</h2>
        <Explain text={t("admin.integrations.intro")} className="mt-0.5 max-w-3xl" />
      </div>
      <ErrorText error={error} />
      {notice && (
        <p
          className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
          role="status"
        >
          {notice}
        </p>
      )}
      {views && (
        <SummaryList label={t("admin.integrations.title")}>
          {shown.map((v) => (
            <SummaryRow
              key={v.provider}
              title={PROVIDER_NAMES[v.provider]}
              meta={
                v.connected
                  ? [
                      v.accountName && t("admin.integrations.connectedAs", { account: v.accountName }),
                      v.keyHint && t("admin.integrations.keyHint", { hint: v.keyHint }),
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : t(`admin.integrations.${v.provider}About`)
              }
              aside={
                <Badge tone={v.connected ? "green" : "slate"}>
                  {v.connected ? t("admin.integrations.connected") : t("admin.integrations.notConnected")}
                </Badge>
              }
              onOpen={() => (setNotice(null), setOpen(v.provider))}
            />
          ))}
        </SummaryList>
      )}
      {views && (
        <PictureOrderSettings
          token={token}
          names={PROVIDER_NAMES}
          connected={imageGenerators.filter((g) => views.some((v) => v.provider === g && v.connected))}
        />
      )}
      {current && (
        <ServiceDialog
          key={current.provider}
          token={token}
          view={current}
          onChange={onChange}
          onClose={() => setOpen(null)}
          onDone={setNotice}
        />
      )}
    </div>
  );
}
