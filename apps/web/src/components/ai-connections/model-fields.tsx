"use client";

/** A provider form's choice of a model per role and of the voice. */
import { useVoiceNames, VoiceOptions } from "@/components/my-voice";
import { Field, Input, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import {
  type AiModelKind,
  type AiModelRole,
  type AiVendor,
  type ListAiVoicesResponse,
  type ListModelsResponse,
  mistralReadsNewerVoices,
  voicesForModel,
} from "@academy/contracts";
import { useState } from "react";

// ── A provider's form: add or edit ───────────────────────────────────────

/** The select's entry for typing a model's name instead. */
const OTHER = "\u0000other";

export type Lists = Partial<Record<AiModelKind, ListModelsResponse>>;
export type Prices = Partial<
  Record<AiModelRole, { input: string; output: string; cacheRead?: string; cacheWrite?: string }>
>;

/** One role's model: the loaded list with "– keins –" (and "another model"), or a text field when the server lists none. */
export function RoleModel({
  role,
  value,
  onChange,
  list,
  loaded,
  stored,
  unavailable,
}: {
  role: AiModelRole;
  value: string;
  onChange: (v: string) => void;
  list: ListModelsResponse | undefined;
  /** The models were loaded (else only the stored model is offered). */
  loaded: boolean;
  stored: string | null;
  /** Why the role can't be chosen (a vendor without embeddings), or null. */
  unavailable: string | null;
}) {
  const { t, date } = useI18n();
  const [custom, setCustom] = useState(false);
  const label = t(`aiSetup.roles.${role}`);
  const hint = t(`aiSetup.roleHints.${role}`);

  if (unavailable)
    return (
      <Field label={label} hint={unavailable}>
        <Select disabled defaultValue="">
          <option value="">{t("aiSetup.providers.noModel")}</option>
        </Select>
      </Field>
    );
  // No list from the server (an own server): the name is typed in.
  if ((loaded && list && !list.listed) || custom)
    return (
      <Field
        label={label}
        hint={`${hint} ${t(custom ? "aiSetup.providers.otherHint" : "aiSetup.providers.typedHint")}`}
      >
        <Input value={value} maxLength={200} spellCheck={false} onChange={(e) => onChange(e.target.value)} />
      </Field>
    );
  const ids = (list?.models ?? []).map((m) => m.id);
  const extra = [stored, value].filter(
    (v, i, all): v is string => Boolean(v) && !ids.includes(v!) && all.indexOf(v) === i,
  );
  return (
    <Field label={label} hint={hint}>
      <Select
        value={value}
        onChange={(e) => {
          if (e.target.value === OTHER) {
            setCustom(true);
            onChange("");
          } else onChange(e.target.value);
        }}
      >
        <option value="">{t("aiSetup.providers.noModel")}</option>
        {extra.map((id) => (
          <option key={id} value={id}>
            {id}
          </option>
        ))}
        {(list?.models ?? []).map((m) => (
          <option key={m.id} value={m.id}>
            {m.created
              ? t("aiSetup.providers.modelOption", {
                  model: m.label && m.label !== m.id ? `${m.label} (${m.id})` : m.id,
                  date: date(m.created),
                })
              : m.label && m.label !== m.id
                ? `${m.label} (${m.id})`
                : m.id}
          </option>
        ))}
        {loaded && <option value={OTHER}>{t("aiSetup.providers.other")}</option>}
      </Select>
    </Field>
  );
}

/**
 * The speech output model's voice: picked from the provider's voices (with "another voice"), or
 * typed in when the server lists none or they weren't loaded. Only an own server needs one: OpenAI
 * reads with its default voice, Mistral with Paul (English, neutral), and each listener may choose
 * their own voice in their language under Mein Konto.
 */
export function VoicePicker({
  value,
  onChange,
  list,
  stored,
  vendor,
  model,
}: {
  value: string;
  onChange: (v: string) => void;
  /** The provider's voices, null until loaded. */
  list: ListAiVoicesResponse | null;
  stored: string | null;
  vendor: AiVendor;
  /** The speech model chosen: Mistral's older ones read only the older voices. */
  model: string;
}) {
  const { t } = useI18n();
  const names = useVoiceNames();
  const [custom, setCustom] = useState(false);
  const label = t("aiSetup.providers.voice");
  const limited = vendor === "mistral" && Boolean(model.trim()) && mistralReadsNewerVoices(model) === false;
  const hint =
    vendor === "mistral"
      ? `${t("aiSetup.providers.voiceMistralHint")}${limited ? ` ${t("aiSetup.providers.voiceOlderModel")}` : ""}`
      : `${vendor === "openai" ? t("aiSetup.providers.voiceOptionalHint") : t("aiSetup.providers.voiceHint")} ${t("aiSetup.providers.voiceToneHint")}`;
  if (list) list = { ...list, voices: voicesForModel(vendor, model.trim() || null, list.voices) };

  if (!list || !list.listed || custom)
    return (
      <Field
        label={label}
        hint={`${hint} ${t(custom ? "aiSetup.providers.voiceOtherHint" : list ? "aiSetup.providers.voiceTypedHint" : "aiSetup.providers.voiceLoadHint")}`}
      >
        <Input
          value={value}
          maxLength={200}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          data-testid="ai-voice"
        />
      </Field>
    );
  const ids = list.voices.map((v) => v.id);
  const extra = [stored, value].filter(
    (v, i, all): v is string => Boolean(v) && !ids.includes(v!) && all.indexOf(v) === i,
  );
  const picked = list.voices.find((v) => v.id === value);
  const details = picked ? [names.languages(picked), names.moods(picked) ?? ""].filter(Boolean).join(" · ") : "";
  return (
    <Field
      label={label}
      hint={details ? `${hint} ${t("aiSetup.voices.picked", { name: picked!.label ?? picked!.id, details })}` : hint}
    >
      <Select
        value={value}
        data-testid="ai-voice"
        onChange={(e) => {
          if (e.target.value === OTHER) {
            setCustom(true);
            onChange("");
          } else onChange(e.target.value);
        }}
      >
        <option value="">
          {vendor === "mistral"
            ? t("aiSetup.providers.voiceDefaultMistral")
            : vendor === "openai"
              ? t("aiSetup.providers.voiceDefault")
              : t("aiSetup.providers.voiceChoose")}
        </option>
        {extra.map((id) => (
          <option key={id} value={id}>
            {id}
          </option>
        ))}
        <VoiceOptions voices={list.voices} />
        <option value={OTHER}>{t("aiSetup.providers.otherVoice")}</option>
      </Select>
    </Field>
  );
}

/**
 * Adding a provider (no `connection`) or editing one: vendor, key (an own server: its address),
 * "Modelle laden", a model per role (speech output with its voice), prices, name and monthly
 * budget. The server checks every chosen model before anything is stored.
 */
