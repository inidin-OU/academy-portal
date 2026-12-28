/**
 * Checking a key with its provider before it is stored: one small request per provider, and our webhook registered
 * where the provider sends one. Nothing here stores anything.
 */
import type { FastifyRequest } from "fastify";
import type { LlmVendor, IntegrationProvider as Provider } from "@academy/contracts";
import type { Config } from "../../../config.js";
import { checkLlm, LLM_VENDOR_NAMES } from "../../../ai/resolver.js";
import { checkEmbeddings } from "../../../integrations/embeddings.js";
import { checkSpeech } from "../../../integrations/speech.js";
import {
  deeplClient,
  fireflyClient,
  fluxClient,
  geminiImagesClient,
  heygenClient,
  openaiImagesClient,
  pexelsClient,
  pixabayClient,
  liveAvatarClient,
  synthesiaClient,
} from "../../../integrations/settings.js";
import type { IntegrationContext } from "./context.js";

/** The integrations that have models to choose. */
export type ModelProvider = "llm" | "speech" | "embeddings";

/** The key, vendor and server (address and model) a connection is checked and stored with. */
export interface KeySettings {
  vendor: LlmVendor | undefined;
  apiKey: string;
  server: { endpoint: string | null; model: string } | null;
  /** A picture generator without a public price (Firefly): the organisation's price for one picture. */
  pictureEur?: number | null;
}

/** What checking a key found: the account's name to show and the webhook the provider registered. */
export interface Checked {
  accountName: string | null;
  webhook: { id: string; secret: string } | null;
}

/** Checks a server-backed integration's key and model and returns the name the connection is shown with. */
async function checkServerKey(config: Config, provider: ModelProvider, { vendor, apiKey, server }: KeySettings) {
  if (provider === "llm") {
    // One tiny request with the key and model; nothing is stored unless it answers.
    await checkLlm({
      vendor: vendor!,
      apiKey: apiKey || undefined,
      model: server!.model,
      baseUrl: server!.endpoint ?? undefined,
      effort: config.ai.effort,
    });
    return `${vendor === "compatible" ? new URL(server!.endpoint!).host : LLM_VENDOR_NAMES[vendor!]} · ${server!.model}`;
  } else if (provider === "speech") {
    // No webhooks: speech is recognised while people speak or a video is processed.
    await checkSpeech({ url: server!.endpoint!, apiKey: apiKey || undefined, model: server!.model });
    return new URL(server!.endpoint!).host;
  }
  // The vectors' dimension is shown with the server, so a model change is noticed.
  const dims = await checkEmbeddings({
    url: server!.endpoint!,
    apiKey: apiKey || undefined,
    model: server!.model,
  });
  return `${new URL(server!.endpoint!).host} · ${dims}`;
}

/** Checks a media provider's key; HeyGen and Synthesia also get our webhook, or their jobs are polled. */
async function checkMediaKey(
  { config, webhookUrl }: IntegrationContext,
  req: FastifyRequest,
  provider: Provider,
  { apiKey, server }: KeySettings,
): Promise<Checked> {
  const user = req.user;
  let accountName: string | null = null;
  let webhook: Checked["webhook"] = null;
  if (provider === "heygen") {
    const heygen = heygenClient(config, apiKey);
    const me = await heygen.me();
    accountName = (me.name ?? me.username ?? me.email ?? null) as string | null;
    webhook = await heygen
      .registerWebhook(webhookUrl(provider, user.tid))
      .then((w) => ({ id: w.endpoint_id ?? w.id ?? "", secret: w.secret }))
      .catch((err: unknown) => (req.log.warn({ err }, "HeyGen webhook not registered; jobs will be polled"), null));
  } else if (provider === "bfl" || provider === "openai" || provider === "pexels" || provider === "pixabay") {
    // Picture sources for course covers: no webhooks, the picture is made or found while the trainer waits.
    const client = { bfl: fluxClient, openai: openaiImagesClient, pexels: pexelsClient, pixabay: pixabayClient }[
      provider
    ](config, apiKey);
    await client.check();
  } else if (provider === "gemini_image") {
    // Asking about the chosen model checks the key and that it may use the model (ADR 0661).
    await geminiImagesClient(config, apiKey, server?.model).check();
  } else if (provider === "firefly") {
    // Adobe gives a token only for a valid client id and secret.
    await fireflyClient(config, apiKey, server?.model).check();
  } else if (provider === "deepl") {
    // No webhooks: texts are translated while the trainer waits.
    await deeplClient(config, apiKey).usage();
  } else if (provider === "liveavatar") {
    // No webhooks: live sessions are short and the browser is connected throughout.
    await liveAvatarClient(config, apiKey).check();
  } else {
    const synthesia = synthesiaClient(config, apiKey);
    await synthesia.check();
    webhook = await synthesia
      .registerWebhook(webhookUrl(provider, user.tid))
      .catch((err: unknown) => (req.log.warn({ err }, "Synthesia webhook not registered; jobs will be polled"), null));
  }
  return { accountName, webhook };
}

/** Checks a key with its provider; the caller turns a failure into the provider's error. */
export async function checkKey(
  ctx: IntegrationContext,
  req: FastifyRequest,
  provider: Provider,
  settings: KeySettings,
): Promise<Checked> {
  if (provider === "llm" || provider === "speech" || provider === "embeddings")
    return { accountName: await checkServerKey(ctx.config, provider, settings), webhook: null };
  return checkMediaKey(ctx, req, provider, settings);
}
