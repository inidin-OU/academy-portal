"use client";

/** A provider form's state and what it does: load the lists of models and voices, and save. */
import { useState, type FormEvent } from "react";
import {
  aiModelKinds,
  aiModelRoles,
  aiVendorOffers,
  type AiChatRole,
  type AiConnectionView,
  type AiEffort,
  type AiModelRole,
  type AiVendor,
  type ListAiVoicesResponse,
} from "@academy/contracts";
import { api, type AiSetupPrefix } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { amount, isText, shown, useAiErrorText, useVendorName, type Apply } from "./common";
import type { Lists, Prices } from "./model-fields";
import { addBody, listBody, updateBody } from "./provider-bodies";

export interface ProviderFormProps {
  token: string;
  prefix: AiSetupPrefix;
  apply: Apply;
  connection?: AiConnectionView | undefined;
  guideOpen: boolean;
  showGuide: boolean;
  onDone: (saved: boolean) => void;
}

/** The prices a stored provider has, as the form shows them. */
const storedPrices = (connection: AiConnectionView | undefined): Prices =>
  Object.fromEntries(
    aiModelRoles.map((r) => [
      r,
      {
        input: shown(connection?.models[r]?.inputPrice),
        output: shown(connection?.models[r]?.outputPrice),
        cacheRead: shown(connection?.models[r]?.cacheReadPrice),
        cacheWrite: shown(connection?.models[r]?.cacheWritePrice),
      },
    ]),
  );

/** Whether a new provider's models can be loaded: an own server needs its address, the others a key (Azure also its address). */
const canLoadNew = (vendor: AiVendor, key: string, endpoint: string) =>
  vendor === "compatible"
    ? endpoint.trim().length > 0 && (!key || key.length >= 8)
    : key.length >= 8 && (vendor !== "azure" || endpoint.trim().length > 0);

/** The form's fields, with what follows from them. */
export function useProviderFields(connection: AiConnectionView | undefined) {
  const vendorName = useVendorName();
  const editing = Boolean(connection);
  const storedModel = (role: AiModelRole) => connection?.models[role]?.model ?? null;
  const [vendor, setVendor] = useState<AiVendor>(connection?.vendor ?? "anthropic");
  const [apiKey, setApiKey] = useState("");
  const [endpoint, setEndpoint] = useState(connection?.endpoint ?? "");
  const [name, setName] = useState(connection?.name ?? vendorName("anthropic"));
  const [nameTouched, setNameTouched] = useState(editing);
  const [budget, setBudget] = useState(shown(connection?.monthlyBudget));
  const [models, setModels] = useState<Partial<Record<AiModelRole, string>>>(() =>
    Object.fromEntries(aiModelRoles.map((r) => [r, storedModel(r) ?? ""])),
  );
  const [prices, setPrices] = useState<Prices>(() => storedPrices(connection));
  const [efforts, setEfforts] = useState<Partial<Record<AiChatRole, AiEffort | "">>>(() =>
    Object.fromEntries(
      (["reasoning", "standard", "fast"] as const).map((r) => [r, connection?.models[r]?.effort ?? ""]),
    ),
  );
  const storedVoice = connection?.models.speech?.voice ?? null;
  const [voice, setVoice] = useState(storedVoice ?? "");
  const [lists, setLists] = useState<Lists | null>(null);
  const [voices, setVoices] = useState<ListAiVoicesResponse | null>(null);
  const own = vendor === "compatible";
  // Azure AI Speech: its region's address and a key (ADR 0202).
  const azure = vendor === "azure";
  // ElevenLabs: a key, and its own address only for an account with data residency in the EU (ADR 0436).
  const eleven = vendor === "elevenlabs";
  const key = apiKey.trim();
  const canLoad = editing || canLoadNew(vendor, key, endpoint);
  const chosen = aiModelRoles.filter((r) => models[r]?.trim());
  return {
    vendorName,
    editing,
    storedModel,
    vendor,
    setVendor,
    apiKey,
    setApiKey,
    endpoint,
    setEndpoint,
    name,
    setName,
    nameTouched,
    setNameTouched,
    budget,
    setBudget,
    models,
    setModels,
    prices,
    setPrices,
    efforts,
    setEfforts,
    storedVoice,
    voice,
    setVoice,
    lists,
    setLists,
    voices,
    setVoices,
    own,
    azure,
    eleven,
    key,
    canLoad,
    chosen,
    dropped: editing && aiModelRoles.some((r) => storedModel(r) && !models[r]?.trim()),
    speaks: Boolean(models.speech?.trim()),
    // OpenAI reads with its default voice when none is named, Mistral with Paul (English, neutral); an own server needs one.
    voiceOptional: vendor !== "compatible" && !azure && !eleven,
    textChosen: chosen.filter(isText),
  };
}

export type ProviderFields = ReturnType<typeof useProviderFields>;

/** Loading the lists, starting over after a change, and saving. */
export function useProviderActions(p: ProviderFormProps, f: ProviderFields) {
  const { t } = useI18n();
  const errorText = useAiErrorText();
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { token, prefix, apply, connection, onDone } = p;
  const input = { ...f, efforts: f.efforts as Partial<Record<AiModelRole, AiEffort | "">> };

  /** Another vendor, address or key: the models are loaded again (a new provider's choices go with them). */
  function reset() {
    f.setLists(null);
    f.setVoices(null);
    setLoadError(null);
    if (!f.editing) {
      f.setModels({});
      f.setVoice("");
    }
  }

  async function loadModels() {
    setLoading(true);
    setLoadError(null);
    const body = listBody(input, connection);
    const kinds = aiModelKinds.filter((k) => aiVendorOffers(f.vendor, k));
    try {
      const [loaded, voiceList] = await Promise.all([
        Promise.all(kinds.map((kind) => api.aiSetup.listModels(token, prefix, { kind, ...body }))),
        // Without a list of voices the voice is typed in.
        aiVendorOffers(f.vendor, "speech")
          ? api.aiSetup
              .listVoices(token, prefix, body)
              .catch((): ListAiVoicesResponse => ({ voices: [], listed: false }))
          : Promise.resolve(null),
      ]);
      f.setLists(Object.fromEntries(kinds.map((k, i) => [k, loaded[i]])) as Lists);
      f.setVoices(voiceList);
    } catch (e) {
      f.setLists(null);
      setLoadError(errorText(e));
    } finally {
      setLoading(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.chosen.length) return setError(t("aiSetup.providers.atLeastOne"));
    if (f.speaks && !f.voiceOptional && !f.voice.trim()) return setError(t("aiSetup.providers.voiceNeeded"));
    setBusy(true);
    setError(null);
    const next = amount(f.budget);
    const named = f.speaks ? f.voice.trim() : "";
    const failed = await apply(() =>
      connection
        ? api.aiSetup.updateConnection(token, prefix, connection.id, updateBody(input, connection, next, named))
        : api.aiSetup.addConnection(token, prefix, addBody(input, next, named)),
    );
    setBusy(false);
    setError(failed);
    if (!failed) onDone(true);
  }

  return { loading, loadError, busy, error, reset, loadModels, submit };
}

export type ProviderActions = ReturnType<typeof useProviderActions>;
