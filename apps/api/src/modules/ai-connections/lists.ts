/**
 * The models and voices a key may use, read from the vendor to pick from before a provider is
 * saved or changed. Their own part, because they ask the vendor and change nothing.
 */
import type { FastifyInstance } from "fastify";
import {
  aiVendorOffers,
  speechOnly,
  ListAiProviderModelsRequest,
  ListAiVoicesRequest,
  type ListAiVoicesResponse,
  type ListModelsResponse,
} from "@academy/contracts";
import { inScope, VENDOR_NAMES } from "../../ai/connections.js";
import { listVoices } from "../../ai/audio.js";
import { withConsent } from "../../policy/likeness.js";
import { HttpError, parseBody } from "../../errors.js";
import { providerFailure } from "../../integrations/http.js";
import { listAudioModels, listModels } from "../../integrations/models.js";
import type { AiSetupContext } from "./context.js";
import { embeddingsUrl, type Server } from "./shared.js";

/** Registers the model list, then the voice list, both with the side's write option. */
export function registerProviderLists(app: FastifyInstance, ctx: AiSetupContext): void {
  const { sql, config, side, p, load, endpointOf, opened } = ctx;

  /**
   * The models a key may use, newest first, to pick from: for a new provider, or an existing one with
   * its stored key.
   */
  app.post(`${p}/models/list`, side.write, async (req): Promise<ListModelsResponse> => {
    const body = parseBody(ListAiProviderModelsRequest, req.body ?? {});
    const scope = side.scope(req);
    let server: Server, apiKey: string | null;
    if (body.connectionId) {
      const found = await inScope(sql, scope, async (tx) => {
        const c = await load(tx, scope, body.connectionId!);
        return { c, key: body.apiKey ?? (await opened(tx, scope, c)) };
      });
      server = found.c;
      apiKey = found.key;
    } else {
      if (!body.vendor) throw new HttpError(400, "validation_failed", "vendor: Required");
      server = { vendor: body.vendor, endpoint: await endpointOf(body.vendor, body.endpoint) };
      apiKey = body.apiKey ?? null;
      if (body.vendor !== "compatible" && !apiKey)
        throw new HttpError(400, "validation_failed", `apiKey: ${VENDOR_NAMES[body.vendor]} needs a key`);
    }
    try {
      if (body.kind === "chat") {
        if (speechOnly(server.vendor)) return { models: [], listed: true };
        return await listModels(config, {
          task: "llm",
          vendor: server.vendor,
          apiKey: apiKey ?? undefined,
          endpoint: server.endpoint,
        });
      }
      if (!aiVendorOffers(server.vendor, body.kind)) return { models: [], listed: true };
      if (body.kind === "embeddings")
        return await listModels(config, {
          task: "embeddings",
          apiKey: apiKey ?? undefined,
          endpoint: embeddingsUrl(server),
        });
      return await listAudioModels(config, {
        kind: body.kind,
        vendor: server.vendor,
        apiKey: apiKey ?? undefined,
        endpoint: server.endpoint,
      });
    } catch (err) {
      throw providerFailure(err);
    }
  });

  /** The voices a speech output model may read with: for a new provider, or an existing one with its stored key. */
  app.post(`${p}/voices/list`, side.write, async (req): Promise<ListAiVoicesResponse> => {
    const body = parseBody(ListAiVoicesRequest, req.body ?? {});
    const scope = side.scope(req);
    let server: Server, apiKey: string | null;
    if (body.connectionId) {
      const found = await inScope(sql, scope, async (tx) => {
        const c = await load(tx, scope, body.connectionId!);
        return { c, key: body.apiKey ?? (await opened(tx, scope, c)) };
      });
      server = found.c;
      apiKey = found.key;
    } else {
      if (!body.vendor) throw new HttpError(400, "validation_failed", "vendor: Required");
      server = { vendor: body.vendor, endpoint: await endpointOf(body.vendor, body.endpoint) };
      apiKey = body.apiKey ?? null;
    }
    if (!aiVendorOffers(server.vendor, "speech")) return { voices: [], listed: true };
    let list: ListAiVoicesResponse;
    try {
      list = await listVoices({ ...server, apiKey });
    } catch (err) {
      throw providerFailure(err);
    }
    // An organisation's saved Mistral voices are real people's: the register says whether they may be used (ADR 0315).
    if (server.vendor === "mistral" && list.voices.some((v) => v.own)) {
      list = { ...list, voices: await inScope(sql, scope, (tx) => withConsent(tx, "mistral", "voice", list.voices)) };
    }
    return list;
  });
}
