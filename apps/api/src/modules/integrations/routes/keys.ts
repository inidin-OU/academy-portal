/**
 * The providers' keys (Admin → Integrations): list, the models a key may use, connect and disconnect. A key is
 * checked with its provider before it is stored, sealed by the keyring, and never written to the audit trail.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  IntegrationProvider,
  imageGenerators,
  integrationProviders,
  PICTURE_MODELS,
  pictureModel,
  type ImageGenerator,
  ListModelsRequest,
  llmDefaultModels,
  SaveIntegrationRequest,
  type ListModelsResponse,
  type LlmVendor,
  type IntegrationProvider as Provider,
} from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, parseBody } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import type { Config } from "../../../config.js";
import { LLM_VENDOR_NAMES } from "../../../ai/resolver.js";
import { checkServerEndpoint, keyHint, providerFailure } from "../../../integrations/http.js";
import { listModels } from "../../../integrations/models.js";
import { DEFAULT_EMBEDDINGS_MODEL, OPENAI_EMBEDDINGS_URL } from "../../../integrations/embeddings.js";
import { checkSpeechEndpoint, DEFAULT_SPEECH_MODEL, OPENAI_SPEECH_URL } from "../../../integrations/speech.js";
import {
  credentials,
  heygenClient,
  integrationRow,
  removeIntegration,
  saveIntegration,
  synthesiaClient,
  toView,
} from "../../../integrations/settings.js";
import type { IntegrationContext } from "./context.js";
import { checkKey, type Checked, type KeySettings, type ModelProvider } from "./key-checks.js";

const ProviderParams = z.object({ provider: IntegrationProvider });

/**
 * Where a server-backed integration (language model, speech recognition, embeddings) runs, and
 * its key: without a new key, the stored one is used again for the same vendor and address, so
 * admins can change the model without typing the key again.
 */
async function serverOf(
  { sql, keyring, config }: IntegrationContext,
  tenantId: string,
  provider: ModelProvider,
  body: ListModelsRequest,
) {
  let endpoint: string | null = null;
  const vendor = provider === "llm" ? body.vendor : undefined;
  if (provider === "llm") {
    // The language model: a vendor's API (key required) or the organisation's own OpenAI-compatible server
    // (key optional).
    if (!vendor) throw new HttpError(400, "validation_failed", "vendor: Required");
    if (vendor === "compatible") {
      if (!body.endpoint) throw new HttpError(400, "validation_failed", "endpoint: an own server needs its address");
      endpoint = await checkServerEndpoint(body.endpoint, config, "llm");
    }
    // The vendor's own API: an address given with it is ignored.
  } else if (provider === "speech") {
    endpoint = await checkSpeechEndpoint(body.endpoint ?? OPENAI_SPEECH_URL, config);
  } else {
    // Same shape as speech recognition: a server address and a model, the key only where needed.
    endpoint = await checkServerEndpoint(body.endpoint ?? OPENAI_EMBEDDINGS_URL, config, "embeddings");
  }
  let apiKey = body.apiKey;
  if (!apiKey) {
    const stored = await withTenant(sql, { tenantId }, (tx) => credentials(tx, tenantId, keyring, provider));
    if (stored?.apiKey && (stored.vendor ?? undefined) === vendor && stored.endpoint === endpoint)
      apiKey = stored.apiKey;
  }
  const needsKey = vendor
    ? vendor !== "compatible"
    : endpoint === (provider === "speech" ? OPENAI_SPEECH_URL : OPENAI_EMBEDDINGS_URL);
  if (needsKey && !apiKey)
    throw new HttpError(
      400,
      "validation_failed",
      `apiKey: ${vendor ? LLM_VENDOR_NAMES[vendor] : "OpenAI"} needs a key`,
    );
  return { vendor, endpoint, apiKey };
}

/**
 * The key, vendor and server a connection is checked and stored with: a server-backed integration's come from
 * serverOf with its default model, the others' key from the request alone.
 */
async function settingsOf(
  ctx: IntegrationContext,
  tenantId: string,
  provider: Provider,
  body: SaveIntegrationRequest,
): Promise<KeySettings> {
  let server: { endpoint: string | null; model: string } | null = null;
  const vendor = provider === "llm" ? body.vendor : undefined;
  let apiKey = body.apiKey ?? "";
  if (provider === "llm" || provider === "speech" || provider === "embeddings") {
    if (provider === "llm" && vendor === "compatible" && !body.model)
      throw new HttpError(400, "validation_failed", "model: an own server needs the model's name");
    const found = await serverOf(ctx, tenantId, provider, body);
    apiKey = found.apiKey ?? "";
    const fallback =
      provider === "llm"
        ? llmDefaultModels[vendor as Exclude<LlmVendor, "compatible">]
        : provider === "speech"
          ? DEFAULT_SPEECH_MODEL
          : DEFAULT_EMBEDDINGS_MODEL;
    server = { endpoint: found.endpoint, model: body.model ?? fallback };
  } else if (isImageGenerator(provider)) {
    return generatorSettings(ctx, tenantId, provider, body);
  } else if (!body.apiKey) {
    throw new HttpError(400, "validation_failed", "apiKey: Required");
  }
  return { vendor, apiKey, server };
}

const isImageGenerator = (p: Provider): p is ImageGenerator => (imageGenerators as readonly string[]).includes(p);

/**
 * A picture generator's key, model and price (ADR 0661): the model one of the generator's own, its default unless
 * chosen; without a new key the stored one, so the model can change without typing the key again. Firefly's key is
 * its client id and secret together; it has no public price, so the organisation names its own.
 */
async function generatorSettings(
  { sql, keyring }: IntegrationContext,
  tenantId: string,
  provider: ImageGenerator,
  body: SaveIntegrationRequest,
): Promise<KeySettings> {
  if (body.model && !PICTURE_MODELS[provider].some((m) => m.id === body.model))
    throw new HttpError(400, "validation_failed", `model: ${provider} has no model ${body.model}`);
  const model = pictureModel(provider, body.model).id;
  const stored = await withTenant(sql, { tenantId }, (tx) => credentials(tx, tenantId, keyring, provider));
  let apiKey = body.apiKey ?? "";
  if (provider === "firefly" && (body.apiKey || body.clientId)) {
    if (!body.apiKey || !body.clientId)
      throw new HttpError(400, "validation_failed", "clientId: Firefly needs its client id and secret");
    apiKey = `${body.clientId}:${body.apiKey}`;
  }
  if (!apiKey) apiKey = stored?.apiKey ?? "";
  if (!apiKey) throw new HttpError(400, "validation_failed", "apiKey: Required");
  const pictureEur = provider === "firefly" ? (body.pictureEur ?? stored?.pictureEur ?? null) : null;
  if (provider === "firefly" && pictureEur === null)
    throw new HttpError(400, "validation_failed", "pictureEur: name what one Firefly picture costs you");
  return { vendor: undefined, apiKey, server: { endpoint: null, model }, pictureEur };
}

/** A checked connection to store: who connects which provider, with what, and what the check found. */
interface Connection {
  user: FastifyRequest["user"];
  provider: Provider;
  settings: KeySettings;
  checked: Checked;
}

/** Stores a checked connection, its key and webhook secret sealed, and audits it without the key. */
async function storeConnected(
  tx: Parameters<typeof saveIntegration>[0],
  keyring: IntegrationContext["keyring"],
  { user, provider, settings: { apiKey, vendor, server, pictureEur }, checked: { accountName, webhook } }: Connection,
) {
  await saveIntegration(tx, user.tid, keyring, {
    provider,
    apiKey,
    keyHint: apiKey ? keyHint(apiKey) : "",
    accountName,
    webhookId: webhook?.id || null,
    webhookSecret: webhook?.secret || null,
    endpoint: server?.endpoint ?? null,
    model: server?.model ?? null,
    vendor: vendor ?? null,
    pictureEur: pictureEur ?? null,
    updatedBy: user.sub,
  });
  // No keys in the audit trail.
  const details = vendor
    ? { provider, vendor, model: server!.model }
    : server
      ? { provider, model: server.model }
      : { provider };
  await audit(tx, {
    tenantId: user.tid,
    actorId: user.sub,
    action: "integration.connected",
    target: `integration:${provider}`,
    details,
  });
}

/** Removes a webhook we no longer use; never fails the request. */
async function dropWebhook(app: FastifyInstance, config: Config, provider: Provider, apiKey: string, id: string) {
  try {
    if (provider === "heygen") await heygenClient(config, apiKey).deleteWebhook(id);
    if (provider === "synthesia") await synthesiaClient(config, apiKey).deleteWebhook(id);
  } catch (err) {
    app.log.warn({ err, provider }, "old webhook not removed");
  }
}

/** The list of integrations and the models a key may use. */
export function registerIntegrationList(app: FastifyInstance, ctx: IntegrationContext) {
  const { sql, config, admins } = ctx;

  app.get("/v1/admin/integrations", admins, async (req) => {
    const integrations = await withTenant(sql, { tenantId: req.user.tid }, async (tx) =>
      Promise.all(integrationProviders.map(async (p) => toView(p, await integrationRow(tx, p)))),
    );
    return { integrations };
  });

  /**
   * The models the key may use for this task, newest first, to pick one before connecting. Only
   * the language model, embeddings and speech recognition have models to choose.
   */
  app.post("/v1/admin/integrations/:provider/models", admins, async (req): Promise<ListModelsResponse> => {
    const { provider } = ProviderParams.parse(req.params);
    if (provider !== "llm" && provider !== "speech" && provider !== "embeddings")
      throw new HttpError(400, "validation_failed", "provider: it has no models to choose");
    const { vendor, endpoint, apiKey } = await serverOf(
      ctx,
      req.user.tid,
      provider,
      parseBody(ListModelsRequest, req.body ?? {}),
    );
    try {
      return await listModels(
        config,
        provider === "llm"
          ? { task: "llm", vendor: vendor!, apiKey, endpoint }
          : { task: provider, apiKey, endpoint: endpoint! },
      );
    } catch (err) {
      throw providerFailure(err);
    }
  });
}

/** Connecting and disconnecting a provider. */
export function registerIntegrationKeys(app: FastifyInstance, ctx: IntegrationContext) {
  const { sql, keyring, config, llm, admins } = ctx;

  /**
   * Connects a provider: the key is checked with the provider first, then stored encrypted, and our webhook
   * registered.
   */
  app.put("/v1/admin/integrations/:provider", admins, async (req) => {
    const { provider } = ProviderParams.parse(req.params);
    const body = parseBody(SaveIntegrationRequest, req.body);
    const user = req.user;
    const settings = await settingsOf(ctx, user.tid, provider, body);
    let checked: Checked;
    try {
      checked = await checkKey(ctx, req, provider, settings);
    } catch (err) {
      throw providerFailure(err);
    }
    const previous = await withTenant(sql, { tenantId: user.tid }, (tx) =>
      credentials(tx, user.tid, keyring, provider),
    );
    await withTenant(sql, { tenantId: user.tid }, (tx) =>
      storeConnected(tx, keyring, { user, provider, settings, checked }),
    );
    if (provider === "llm" || provider === "embeddings" || provider === "speech") llm.forget(user.tid);
    if (previous?.webhookId && previous.webhookId !== checked.webhook?.id)
      void dropWebhook(app, config, provider, previous.apiKey, previous.webhookId);
    return {
      integration: await withTenant(sql, { tenantId: user.tid }, async (tx) =>
        toView(provider, await integrationRow(tx, provider)),
      ),
    };
  });

  app.delete("/v1/admin/integrations/:provider", admins, async (req) => {
    const { provider } = ProviderParams.parse(req.params);
    const user = req.user;
    const previous = await withTenant(sql, { tenantId: user.tid }, (tx) =>
      credentials(tx, user.tid, keyring, provider),
    );
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await removeIntegration(tx, provider);
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "integration.disconnected",
        target: `integration:${provider}`,
        details: { provider },
      });
    });
    if (provider === "llm" || provider === "embeddings" || provider === "speech") llm.forget(user.tid);
    if (previous?.webhookId) void dropWebhook(app, config, provider, previous.apiKey, previous.webhookId);
    return { integration: toView(provider, undefined) };
  });
}
