"use client";

/** The parts of a provider's form: the vendor and its key, loading the models, the models, efforts and prices, name and budget, the buttons. */
import { Button, ErrorText, Field, Input, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import {
  AI_EFFORTS,
  aiModelRoles,
  aiRoleKind,
  aiSentEffort,
  aiVendorOffers,
  aiVendors,
  type AiEffort,
  type AiModelRole,
  type AiVendor,
} from "@academy/contracts";
import { isText, PRICE_LABEL, thinks, type OtherRole } from "./common";
import { VendorGuide } from "./guide";
import { RoleModel, VoicePicker } from "./model-fields";
import type { ProviderActions, ProviderFields, ProviderFormProps } from "./use-provider-form";

/** The vendor (a new provider), its setup guide, its address and key. */
export function ProviderAccess({ f, a, p }: { f: ProviderFields; a: ProviderActions; p: ProviderFormProps }) {
  const { t } = useI18n();
  const {
    vendorName,
    editing,
    vendor,
    setVendor,
    apiKey,
    setApiKey,
    endpoint,
    setEndpoint,
    setName,
    nameTouched,
    own,
    azure,
    eleven,
  } = f;
  const { reset } = a;
  const { guideOpen, showGuide } = p;
  return (
    <>
      {!editing && (
        <Field label={t("aiSetup.providers.vendor")}>
          <Select
            value={vendor}
            onChange={(e) => {
              const v = e.target.value as AiVendor;
              setVendor(v);
              if (!nameTouched) setName(vendorName(v));
              reset();
            }}
          >
            {aiVendors.map((v) => (
              <option key={v} value={v}>
                {vendorName(v)}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {!editing && showGuide && !azure && !eleven && (
        <VendorGuide vendor={vendor as Exclude<AiVendor, "azure" | "elevenlabs">} open={guideOpen} />
      )}
      {(own || azure || eleven) && (
        <Field
          label={t(eleven ? "aiSetup.providers.elevenEndpoint" : "aiSetup.providers.endpoint")}
          hint={t(
            azure
              ? "aiSetup.providers.azureEndpointHint"
              : eleven
                ? "aiSetup.providers.elevenEndpointHint"
                : "aiSetup.providers.endpointHint",
          )}
        >
          <Input
            type="url"
            required={!eleven}
            placeholder={
              azure
                ? "https://westeurope.api.cognitive.microsoft.com"
                : eleven
                  ? "https://api.eu.residency.elevenlabs.io"
                  : "https://llm.example.com"
            }
            value={endpoint}
            onChange={(e) => {
              setEndpoint(e.target.value);
              reset();
            }}
          />
        </Field>
      )}
      <Field
        label={
          editing
            ? t("aiSetup.providers.newKey")
            : own
              ? t("aiSetup.providers.keyOptional")
              : t("aiSetup.providers.apiKey")
        }
        hint={
          editing
            ? t("aiSetup.providers.newKeyHint")
            : own
              ? t("aiSetup.providers.ownKeyHint")
              : t("aiSetup.providers.apiKeyHint")
        }
      >
        <Input
          type="password"
          autoComplete="off"
          spellCheck={false}
          required={!editing && !own}
          minLength={8}
          value={apiKey}
          onChange={(e) => {
            setApiKey(e.target.value);
            reset();
          }}
        />
      </Field>
    </>
  );
}

/** Loading the models the key reaches, and how many were found. */
export function ModelLoad({ f, a }: { f: ProviderFields; a: ProviderActions }) {
  const { t } = useI18n();
  const { editing, lists, canLoad } = f;
  const { loading, loadError, busy, loadModels } = a;
  const found = lists ? Object.values(lists).reduce((n, l) => n + (l?.models.length ?? 0), 0) : 0;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="secondary"
          disabled={!canLoad || loading || busy}
          onClick={() => void loadModels()}
          data-testid="ai-load-models"
        >
          {loading ? t("aiSetup.providers.loadingModels") : t("aiSetup.providers.loadModels")}
        </Button>
        {!lists && !loading && (
          <span className="text-xs text-slate-500">
            {editing ? t("aiSetup.providers.loadStored") : t("aiSetup.providers.loadFirst")}
          </span>
        )}
        {lists?.chat && lists.chat.listed && (
          <span className="text-xs text-slate-500">{t("aiSetup.providers.count", { count: found })}</span>
        )}
      </div>
      <ErrorText error={loadError} />
    </>
  );
}

/** A model per role, and the voice for speech. */
export function RoleModels({ f }: { f: ProviderFields }) {
  const { t } = useI18n();
  const { vendorName, storedModel, vendor, models, setModels, storedVoice, voice, setVoice, lists, voices, speaks } = f;
  /** Why a role besides text can't be chosen: the vendor doesn't offer it, or the key has no such model. */
  const roleNote = (r: AiModelRole): string | null => {
    if (isText(r)) return null;
    const other = r as OtherRole;
    if (!aiVendorOffers(vendor, other))
      return t(`aiSetup.providers.notOffered.${other}`, { vendor: vendorName(vendor) });
    const list = lists?.[other];
    return list && list.listed && !list.models.length && !storedModel(r)
      ? t(`aiSetup.providers.noneFound.${other}`)
      : null;
  };
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {aiModelRoles.map((r) => (
          <RoleModel
            key={`${r}-${lists ? "loaded" : "stored"}`}
            role={r}
            value={models[r] ?? ""}
            onChange={(v) => setModels((all) => ({ ...all, [r]: v }))}
            list={lists?.[aiRoleKind(r)]}
            loaded={Boolean(lists)}
            stored={storedModel(r)}
            unavailable={roleNote(r)}
          />
        ))}
        {speaks && (
          <VoicePicker
            key={`voice-${voices ? "loaded" : "stored"}`}
            value={voice}
            onChange={setVoice}
            list={voices}
            stored={storedVoice}
            vendor={vendor}
            model={models.speech ?? ""}
          />
        )}
      </div>
    </>
  );
}

/** How hard each chosen text model thinks (ADR 0416). */
export function EffortFields({ f }: { f: ProviderFields }) {
  const { t } = useI18n();
  const { vendorName, vendor, efforts, setEfforts, textChosen } = f;
  return (
    <>
      {textChosen.length > 0 && (
        <div className="space-y-2" data-testid="ai-efforts">
          <p className="text-sm font-medium">{t("aiSetup.effort.label")}</p>
          <p className="text-xs text-slate-500">{t("aiSetup.effort.hint")}</p>
          {thinks(vendor) ? (
            <div className="grid gap-3 sm:grid-cols-3">
              {textChosen.map((r) => (
                <Field key={r} label={t("aiSetup.effort.modelLabel", { role: t(`aiSetup.roles.${r}`) })}>
                  <Select
                    value={efforts[r] ?? ""}
                    onChange={(e) => setEfforts((all) => ({ ...all, [r]: e.target.value as AiEffort | "" }))}
                  >
                    <option value="">{t("aiSetup.effort.default", { level: t("aiSetup.efforts.medium") })}</option>
                    {AI_EFFORTS.map((e) => (
                      <option key={e} value={e}>
                        {t(`aiSetup.efforts.${e}`)}
                        {aiSentEffort(vendor, e) !== e
                          ? ` (${t("aiSetup.effort.sentAs", { level: t(`aiSetup.efforts.${aiSentEffort(vendor, e)}`) })})`
                          : ""}
                      </option>
                    ))}
                  </Select>
                </Field>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">{t("aiSetup.effort.notUsed", { vendor: vendorName(vendor) })}</p>
          )}
        </div>
      )}
    </>
  );
}

/** The chosen models' prices (ADR 0418). */
export function PriceFields({ f }: { f: ProviderFields }) {
  const { t } = useI18n();
  const { prices, setPrices, chosen, textChosen } = f;
  return (
    <>
      {chosen.length > 0 && (
        <details className="rounded-xl border border-slate-200 px-4 py-3 dark:border-slate-800">
          <summary className="cursor-pointer text-sm font-medium">{t("aiSetup.providers.prices")}</summary>
          <p className="mt-2 text-xs text-slate-500">{t("aiSetup.providers.pricesHint")}</p>
          {textChosen.length > 0 && <p className="mt-1 text-xs text-slate-500">{t("aiSetup.providers.cacheHint")}</p>}
          <div className="mt-3 space-y-3">
            {chosen.map((r) => (
              <div key={r} className="grid gap-3 sm:grid-cols-2">
                <Field label={t(`aiSetup.providers.${PRICE_LABEL[r]}`, { role: t(`aiSetup.roles.${r}`) })}>
                  <Input
                    type="number"
                    min={0}
                    step="0.001"
                    inputMode="decimal"
                    value={prices[r]?.input ?? ""}
                    onChange={(e) =>
                      setPrices((all) => ({
                        ...all,
                        [r]: { ...all[r], input: e.target.value, output: all[r]?.output ?? "" },
                      }))
                    }
                  />
                </Field>
                {isText(r) && (
                  <Field label={t("aiSetup.providers.outputPrice", { role: t(`aiSetup.roles.${r}`) })}>
                    <Input
                      type="number"
                      min={0}
                      step="0.001"
                      inputMode="decimal"
                      value={prices[r]?.output ?? ""}
                      onChange={(e) =>
                        setPrices((all) => ({
                          ...all,
                          [r]: { ...all[r], input: all[r]?.input ?? "", output: e.target.value },
                        }))
                      }
                    />
                  </Field>
                )}
                {isText(r) &&
                  (["cacheRead", "cacheWrite"] as const).map((k) => (
                    <Field
                      key={k}
                      label={t(
                        k === "cacheRead" ? "aiSetup.providers.cacheReadPrice" : "aiSetup.providers.cacheWritePrice",
                        { role: t(`aiSetup.roles.${r}`) },
                      )}
                    >
                      <Input
                        type="number"
                        min={0}
                        step="0.001"
                        inputMode="decimal"
                        value={prices[r]?.[k] ?? ""}
                        onChange={(e) =>
                          setPrices((all) => ({
                            ...all,
                            [r]: {
                              input: all[r]?.input ?? "",
                              output: all[r]?.output ?? "",
                              ...all[r],
                              [k]: e.target.value,
                            },
                          }))
                        }
                      />
                    </Field>
                  ))}
              </div>
            ))}
          </div>
        </details>
      )}
    </>
  );
}

/** The models, efforts and prices, once the models are loaded or the provider is stored. */
export function ModelsFieldset({ f }: { f: ProviderFields }) {
  const { t } = useI18n();
  const { editing, lists, dropped } = f;
  const showModels = editing || Boolean(lists);
  return (
    <>
      {showModels && (
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">{t("aiSetup.providers.modelsLegend")}</legend>
          <p className="text-xs text-slate-500">{t("aiSetup.providers.modelsHint")}</p>
          <RoleModels f={f} />
          {dropped && <p className="text-xs text-amber-700 dark:text-amber-300">{t("aiSetup.providers.dropNote")}</p>}
          <EffortFields f={f} />
          <PriceFields f={f} />
        </fieldset>
      )}
    </>
  );
}

/** The provider's name and monthly budget. */
export function NameAndBudget({ f }: { f: ProviderFields }) {
  const { t } = useI18n();
  const { editing, name, setName, setNameTouched, budget, setBudget } = f;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("aiSetup.providers.name")} hint={t("aiSetup.providers.nameHint")}>
          <Input
            required={editing}
            maxLength={80}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setNameTouched(true);
            }}
          />
        </Field>
        <Field label={t("aiSetup.providers.budget")} hint={t("aiSetup.providers.budgetHint")}>
          <Input
            type="number"
            min={0}
            step="0.01"
            inputMode="decimal"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
          />
        </Field>
      </div>
    </>
  );
}

/** Save or create, cancel, and what is still missing. */
export function FormButtons({ f, a, p }: { f: ProviderFields; a: ProviderActions; p: ProviderFormProps }) {
  const { t } = useI18n();
  const { editing, lists, chosen } = f;
  const { busy } = a;
  const { onDone } = p;
  const showModels = editing || Boolean(lists);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy || !showModels || !chosen.length}>
          {busy ? t("aiSetup.providers.checkingModels") : editing ? t("aiSetup.save") : t("aiSetup.providers.create")}
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => onDone(false)}>
          {t("aiSetup.cancel")}
        </Button>
        {showModels && !chosen.length && (
          <span className="text-xs text-slate-500">{t("aiSetup.providers.atLeastOne")}</span>
        )}
      </div>
    </>
  );
}
