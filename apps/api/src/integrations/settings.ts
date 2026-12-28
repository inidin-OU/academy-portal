/** Organisations' own provider keys and settings (Admin → Integrations), and clients made with them. */
import {
  speechOnly,
  type IntegrationProvider,
  type IntegrationView,
  type LlmVendor,
  type VideoProvider,
} from "@academy/contracts";
import type { Tx } from "../db/client.js";
import type { Keyring } from "../crypto/keyring.js";
import type { Config } from "../config.js";
import { AiKeys, embeddingsVendor, primary, removePrimary, setPrimary, VENDOR_NAMES } from "../ai/connections.js";
import { HeyGen } from "./heygen.js";
import { Synthesia } from "./synthesia.js";
import { LiveAvatar } from "./liveavatar.js";
import { DeepL } from "./deepl.js";
import { Flux, OpenAiImages, Pexels, Pixabay } from "./images.js";
import { GeminiImages } from "./gemini-images.js";
import { Firefly, fireflyCredentials } from "./firefly.js";

const F_KEY = "integration_settings.api_key";
const F_HOOK = "integration_settings.webhook_secret";

interface Row {
  id: string;
  provider: IntegrationProvider;
  apiKey: string;
  keyHint: string;
  accountName: string | null;
  webhookId: string | null;
  webhookSecret: string | null;
  endpoint: string | null;
  model: string | null;
  vendor: LlmVendor | null;
  /** A picture generator without a public price: the organisation's own (numeric, as text). */
  pictureEur?: string | null;
  updatedAt: Date;
}

/**
 * The language model, the embeddings and the speech recognition are AI connections now (ADR 0109,
 * 0114); their one-step set-up shows and changes the model that serves first, as these settings
 * did before.
 */
type AiProvider = "llm" | "embeddings" | "speech";
const isAi = (provider: IntegrationProvider): provider is AiProvider =>
  provider === "llm" || provider === "embeddings" || provider === "speech";
const kindOf = (provider: AiProvider) =>
  provider === "llm" ? "chat" : provider === "embeddings" ? "embeddings" : "transcription";

async function currentTenant(tx: Tx): Promise<string> {
  const [row] = await tx<{ id: string }[]>`select current_setting('app.tenant_id', true) as id`;
  return row!.id;
}

async function aiRow(tx: Tx, provider: AiProvider): Promise<Row | undefined> {
  const first = await primary(tx, await currentTenant(tx), kindOf(provider));
  if (!first) return undefined;
  const c = first.connection;
  const name = c.vendor === "compatible" && c.endpoint ? new URL(c.endpoint).host : VENDOR_NAMES[c.vendor];
  return {
    id: c.id,
    provider,
    apiKey: c.apiKey ?? "",
    keyHint: c.keyHint ?? "",
    accountName: c.accountName ?? (provider === "llm" ? `${name} · ${first.model.model}` : null),
    webhookId: null,
    webhookSecret: null,
    endpoint: c.endpoint,
    model: first.model.model,
    vendor: provider === "llm" && !speechOnly(c.vendor) ? c.vendor : null,
    updatedAt: c.updatedAt,
  };
}

/** An organisation's stored row for a provider (an AI provider's from its AI connections). */
export const integrationRow = async (tx: Tx, provider: IntegrationProvider): Promise<Row | undefined> => {
  if (isAi(provider)) return aiRow(tx, provider);
  const [row] = await tx<Row[]>`select * from integration_settings where provider = ${provider}`;
  return row;
};

/** What the settings page shows of a provider's row: never the key itself. */
export function toView(provider: IntegrationProvider, row: Row | undefined): IntegrationView {
  return {
    provider,
    connected: Boolean(row),
    keyHint: row?.keyHint || null,
    accountName: row?.accountName ?? null,
    webhook: Boolean(row?.webhookId),
    endpoint: row?.endpoint ?? null,
    model: row?.model ?? null,
    vendor: row?.vendor ?? null,
    pictureEur: row?.pictureEur == null ? null : Number(row.pictureEur),
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}

/** A provider's credentials, decrypted, for a call to it. */
export interface Credentials {
  apiKey: string;
  webhookId: string | null;
  webhookSecret: string | null;
  /** Speech recognition, embeddings, the language model: the server and model. */
  endpoint: string | null;
  model: string | null;
  /** The language model: who serves it. */
  vendor: LlmVendor | null;
  /** A picture generator without a public price: what one picture costs the organisation, in euros. */
  pictureEur: number | null;
  updatedAt: Date;
}

/** An organisation's decrypted credentials for a provider, or null when it hasn't connected one. */
export async function credentials(
  tx: Tx,
  tenantId: string,
  keyring: Keyring,
  provider: IntegrationProvider,
): Promise<Credentials | null> {
  const row = await integrationRow(tx, provider);
  if (!row) return null;
  return {
    // An own server may need no key (an AI connection then stores none).
    apiKey: row.apiKey ? await keyring.decrypt(tx, tenantId, F_KEY, row.apiKey) : "",
    webhookId: row.webhookId,
    webhookSecret: row.webhookSecret ? await keyring.decrypt(tx, tenantId, F_HOOK, row.webhookSecret) : null,
    endpoint: row.endpoint,
    model: row.model,
    vendor: row.vendor,
    pictureEur: row.pictureEur == null ? null : Number(row.pictureEur),
    updatedAt: row.updatedAt,
  };
}

/** Stores a provider's key and settings (an AI provider as the organisation's one-step provider). */
export async function saveIntegration(
  tx: Tx,
  tenantId: string,
  keyring: Keyring,
  input: {
    provider: IntegrationProvider;
    apiKey: string;
    keyHint: string;
    accountName: string | null;
    webhookId: string | null;
    webhookSecret: string | null;
    endpoint?: string | null;
    model?: string | null;
    vendor?: LlmVendor | null;
    pictureEur?: number | null;
    updatedBy: string;
  },
): Promise<void> {
  if (isAi(input.provider)) {
    const vendor = input.provider === "llm" ? input.vendor! : embeddingsVendor(input.endpoint ?? null);
    await setPrimary(tx, tenantId, new AiKeys({ keyring }), kindOf(input.provider), {
      vendor,
      apiKey: input.apiKey || null,
      keyHint: input.keyHint || null,
      endpoint: input.endpoint ?? null,
      model: input.model!,
      accountName: input.accountName,
      by: input.updatedBy,
    });
    return;
  }
  const key = await keyring.encrypt(tx, tenantId, F_KEY, input.apiKey);
  const hook = input.webhookSecret ? await keyring.encrypt(tx, tenantId, F_HOOK, input.webhookSecret) : null;
  await tx`
    insert into integration_settings (tenant_id, provider, api_key, key_hint, account_name, webhook_id, webhook_secret, endpoint, model, vendor, picture_eur, updated_by)
    values (${tenantId}, ${input.provider}, ${key}, ${input.keyHint}, ${input.accountName}, ${input.webhookId}, ${hook},
            ${input.endpoint ?? null}, ${input.model ?? null}, ${input.vendor ?? null}, ${input.pictureEur ?? null}, ${input.updatedBy})
    on conflict (tenant_id, provider) do update set
      api_key = excluded.api_key, key_hint = excluded.key_hint, account_name = excluded.account_name,
      webhook_id = excluded.webhook_id, webhook_secret = excluded.webhook_secret, endpoint = excluded.endpoint, model = excluded.model,
      vendor = excluded.vendor, picture_eur = excluded.picture_eur, updated_by = excluded.updated_by, updated_at = now()
  `;
}

/** Removes a provider's key and settings. */
export async function removeIntegration(tx: Tx, provider: IntegrationProvider): Promise<void> {
  if (isAi(provider)) return removePrimary(tx, await currentTenant(tx), kindOf(provider));
  await tx`delete from integration_settings where provider = ${provider}`;
}

/** A HeyGen client with this key. */
export const heygenClient = (config: Config, apiKey: string) => new HeyGen(config.aiVideo.heygenUrl, apiKey);
/** A Synthesia client with this key. */
export const synthesiaClient = (config: Config, apiKey: string) =>
  new Synthesia(
    {
      api: config.aiVideo.synthesiaUrl,
      upload: config.aiVideo.synthesiaUploadUrl,
      developer: config.aiVideo.synthesiaDeveloperUrl,
    },
    apiKey,
  );

/** A Black Forest Labs (FLUX) client with this key and model (FLUX.2 [pro] unless given). */
export const fluxClient = (config: Config, apiKey: string, model?: string) =>
  new Flux(config.images.bflUrl, apiKey, model);
/** A client of Gemini's image models with this key and model (ADR 0661). */
export const geminiImagesClient = (config: Config, apiKey: string, model?: string) =>
  new GeminiImages(config.images.geminiUrl, apiKey, model);
/** An Adobe Firefly client with these credentials (`<client id>:<secret>`) and model (ADR 0661). */
export const fireflyClient = (config: Config, stored: string, model?: string) => {
  const { clientId, secret } = fireflyCredentials(stored);
  return new Firefly({ api: config.images.fireflyUrl, ims: config.images.adobeImsUrl }, clientId, secret, model);
};
/** An OpenAI images client with this key. */
export const openaiImagesClient = (config: Config, apiKey: string) => new OpenAiImages(config.images.openaiUrl, apiKey);
/** A Pexels client with this key. */
export const pexelsClient = (config: Config, apiKey: string) => new Pexels(config.images.pexelsUrl, apiKey);
/** A Pixabay client with this key. */
export const pixabayClient = (config: Config, apiKey: string) => new Pixabay(config.images.pixabayUrl, apiKey);
/** A DeepL client with this key. */
export const deeplClient = (config: Config, apiKey: string) => new DeepL(apiKey, config.deeplUrl);
/** A LiveAvatar client with this key. */
export const liveAvatarClient = (config: Config, apiKey: string) =>
  new LiveAvatar(config.aiVideo.liveAvatarUrl, apiKey);

/** Clients for the two video providers. */
export type VideoClients = { heygen: HeyGen; synthesia: Synthesia };
/** The client of a video provider with this key. */
export const clientFor = <P extends VideoProvider>(config: Config, provider: P, apiKey: string): VideoClients[P] =>
  (provider === "heygen" ? heygenClient(config, apiKey) : synthesiaClient(config, apiKey)) as VideoClients[P];
