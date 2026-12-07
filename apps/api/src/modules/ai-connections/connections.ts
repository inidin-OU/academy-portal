/**
 * A provider's life: added with its key and models, changed, removed, and checked again. Every
 * model is checked with the vendor before anything is stored; keys are sealed and never sent back.
 */
import type { FastifyInstance } from "fastify";
import {
  aiRoleKind,
  CreateAiConnectionRequest,
  UpdateAiConnectionRequest,
  type AiChatRole,
  type AiEffort,
  type AiModelRole,
} from "@academy/contracts";
import {
  freeName,
  inScope,
  insertConnection,
  models,
  removeModel,
  routes,
  saveRoutes,
  setModel,
  VENDOR_NAMES,
} from "../../ai/connections.js";
import { forgetVoices } from "../../ai/audio.js";
import type { Tx } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { keyHint } from "../../integrations/http.js";
import type { AiSetupContext } from "./context.js";
import { IdParams } from "./shared.js";

/** The scope's first model of a kind starts serving at once: it becomes that kind's route if none is set. */
async function serveFirst(
  tx: Tx,
  scope: string,
  id: string,
  chosen: Partial<Record<AiModelRole, string>>,
): Promise<void> {
  // The scope's first model of a kind starts serving at once.
  const current = await routes(tx, scope);
  const hasChat = Object.keys(chosen).some((r) => aiRoleKind(r as AiModelRole) === "chat");
  if (hasChat && !current["chat.default"]?.length) await saveRoutes(tx, scope, { "chat.default": [id] }, false);
  if (chosen.embeddings && !current.embeddings?.length) await saveRoutes(tx, scope, { embeddings: [id] }, false);
  if (chosen.transcription && !current["transcription.media"]?.length)
    await saveRoutes(tx, scope, { "transcription.media": [id] }, false);
  if (chosen.speech && !current["speech.narration"]?.length)
    await saveRoutes(tx, scope, { "speech.narration": [id] }, false);
  if (chosen.pronunciation && !current["pronunciation.assess"]?.length)
    await saveRoutes(tx, scope, { "pronunciation.assess": [id] }, false);
}

/** Stores the prices of the models a change keeps as they are. */
async function setKeptPrices(tx: Tx, id: string, body: UpdateAiConnectionRequest): Promise<void> {
  // Prices of models that stay as they are.
  for (const [role, price] of Object.entries(body.prices ?? {}) as [
    AiModelRole,
    { input: number | null; output: number | null; cacheRead?: number | null; cacheWrite?: number | null },
  ][]) {
    if (body.models?.[role] !== undefined) continue;
    await tx`update ai_models set input_price = ${price.input}, output_price = ${price.output} where connection_id = ${id} and role = ${role}`;
    if (price.cacheRead !== undefined)
      await tx`update ai_models set cache_read_price = ${price.cacheRead} where connection_id = ${id} and role = ${role}`;
    if (price.cacheWrite !== undefined)
      await tx`update ai_models set cache_write_price = ${price.cacheWrite} where connection_id = ${id} and role = ${role}`;
  }
}

/** Registers adding a provider, with the side's write option. */
export function registerAddConnection(app: FastifyInstance, ctx: AiSetupContext): void {
  const { deps, sql, keys, side, p, view, setEffort, pricesOf, endpointOf, checkAll, given, assertVoiceConsent } = ctx;

  /**
   * A provider in one step: vendor, key, address for an own server, name, and a model per role.
   * Nothing is stored unless every model answered. The scope's first language model (and first
   * embeddings model) starts serving at once.
   */
  app.post(`${p}/connections`, side.write, async (req, reply) => {
    const body = parseBody(CreateAiConnectionRequest, req.body);
    const scope = side.scope(req);
    const endpoint = await endpointOf(body.vendor, body.endpoint);
    if (body.vendor !== "compatible" && !body.apiKey)
      throw new HttpError(400, "validation_failed", `apiKey: ${VENDOR_NAMES[body.vendor]} needs a key`);
    const chosen = given(body.models);
    if (!Object.keys(chosen).length) throw new HttpError(400, "validation_failed", "models: choose at least one model");
    const accountName = await checkAll(
      { vendor: body.vendor, endpoint },
      body.apiKey ?? null,
      chosen,
      body.voice ?? null,
    );
    if (chosen.speech)
      await assertVoiceConsent(scope, { vendor: body.vendor, endpoint }, body.apiKey ?? null, body.voice ?? null);
    const by = await side.actor(req);
    const id = await inScope(sql, scope, async (tx) => {
      const id = await insertConnection(
        tx,
        scope,
        keys,
        {
          name:
            body.name ??
            (body.vendor === "compatible" && endpoint ? new URL(endpoint).host : VENDOR_NAMES[body.vendor]),
          vendor: body.vendor,
          apiKey: body.apiKey ?? null,
          keyHint: body.apiKey ? keyHint(body.apiKey) : null,
          endpoint,
          accountName,
          monthlyBudget: body.monthlyBudget ?? null,
        },
        by,
      );
      for (const [role, model] of Object.entries(chosen) as [AiModelRole, string][]) {
        await setModel(tx, scope, id, {
          role,
          model,
          prices: pricesOf(body.prices?.[role]),
          voice: role === "speech" ? body.voice : undefined,
        });
      }
      for (const [role, effort] of Object.entries(body.efforts ?? {}) as [AiChatRole, AiEffort | null][])
        if (chosen[role]) await setEffort(tx, id, role, effort);
      await serveFirst(tx, scope, id, chosen);
      return id;
    });
    deps.forget(scope);
    await side.record(req, "ai.connection_added", `ai_connection:${id}`, {
      vendor: body.vendor,
      models: chosen,
      ...(body.efforts ? { efforts: body.efforts } : {}),
    });
    return reply.code(201).send({ id, ...(await view(scope)) });
  });
}

/** Registers changing a provider, with the side's write option. */
export function registerChangeConnection(app: FastifyInstance, ctx: AiSetupContext): void {
  const { deps, sql, keys, side, p, view, setEffort, pricesOf, load, endpointOf, checkAll, opened, given } = ctx;
  const { pruneRoutes, assertVoiceConsent } = ctx;

  /** Name, key, address, budget, and models per role (null removes one); new models are checked first. */
  app.patch(`${p}/connections/:id`, side.write, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateAiConnectionRequest, req.body);
    const scope = side.scope(req);
    const by = await side.actor(req);
    const { c, storedKey } = await inScope(sql, scope, async (tx) => {
      const c = await load(tx, scope, id);
      return { c, storedKey: await opened(tx, scope, c) };
    });
    const endpoint = body.endpoint === undefined ? c.endpoint : await endpointOf(c.vendor, body.endpoint);
    const apiKey = body.apiKey ?? storedKey;
    const chosen = given(body.models);
    // A new key or address is checked with the models it will serve.
    const keep = await inScope(sql, scope, async (tx) =>
      (await models(tx, scope)).filter((m) => m.connectionId === id),
    );
    const toCheck: Partial<Record<AiModelRole, string>> = { ...chosen };
    if (body.apiKey || body.endpoint !== undefined)
      for (const m of keep) if (body.models?.[m.role] === undefined) toCheck[m.role] = m.model;
    // A new voice is heard once with the speech model it goes with.
    const speechModel = keep.find((m) => m.role === "speech");
    if (body.voice && !toCheck.speech && body.models?.speech !== null && speechModel)
      toCheck.speech = speechModel.model;
    const voice = body.voice ?? speechModel?.voice ?? null;
    const accountName = await checkAll({ vendor: c.vendor, endpoint }, apiKey, toCheck, voice);
    if (body.voice) await assertVoiceConsent(scope, { vendor: c.vendor, endpoint }, apiKey, body.voice);
    await inScope(sql, scope, async (tx) => {
      const name = body.name ? await freeName(tx, scope, body.name, id) : c.name;
      const key = body.apiKey ? await keys.seal(tx, scope, body.apiKey) : c.apiKey;
      const hint = body.apiKey ? keyHint(body.apiKey) : c.keyHint;
      const budget = body.monthlyBudget === undefined ? c.monthlyBudgetEur : body.monthlyBudget;
      await tx`
        update ai_connections set name = ${name}, endpoint = ${endpoint}, api_key = ${key}, key_hint = ${hint}, monthly_budget_eur = ${budget},
          account_name = coalesce(${accountName}, account_name), checked_at = case when ${Object.keys(toCheck).length > 0}::boolean then now() else checked_at end,
          check_error = case when ${Object.keys(toCheck).length > 0}::boolean then null else check_error end, updated_by = ${by}, updated_at = now()
        where id = ${id}
      `;
      for (const [role, model] of Object.entries(body.models ?? {}) as [AiModelRole, string | null][]) {
        if (model === null) await removeModel(tx, scope, id, role);
        else {
          await setModel(tx, scope, id, {
            role,
            model,
            prices: pricesOf(body.prices?.[role]),
            voice: role === "speech" ? body.voice : undefined,
          });
        }
      }
      if (body.voice && body.models?.speech === undefined)
        await tx`update ai_models set voice = ${body.voice} where connection_id = ${id} and role = 'speech'`;
      await setKeptPrices(tx, id, body);
      for (const [role, effort] of Object.entries(body.efforts ?? {}) as [AiChatRole, AiEffort | null][])
        await setEffort(tx, id, role, effort);
      await pruneRoutes(tx, scope);
    });
    deps.forget(scope);
    forgetVoices(id);
    await side.record(req, "ai.connection_changed", `ai_connection:${id}`, {
      changed: Object.keys(body)
        .filter((k) => k !== "apiKey")
        .concat(body.apiKey ? ["key"] : []),
      models: body.models ?? {},
      ...(body.efforts ? { efforts: body.efforts } : {}),
    });
    return view(scope);
  });
}

/** Registers removing a provider, then checking it again, both with the side's write option. */
export function registerConnectionUpkeep(app: FastifyInstance, ctx: AiSetupContext): void {
  const { deps, sql, side, p, view, load, checkAll, opened, pruneRoutes } = ctx;

  app.delete(`${p}/connections/:id`, side.write, async (req) => {
    const { id } = IdParams.parse(req.params);
    const scope = side.scope(req);
    await inScope(sql, scope, async (tx) => {
      await load(tx, scope, id);
      await tx`delete from ai_connections where id = ${id}`;
      await pruneRoutes(tx, scope);
    });
    deps.forget(scope);
    await side.record(req, "ai.connection_removed", `ai_connection:${id}`, {});
    return view(scope);
  });

  /** Asks every model of the provider again (after an outage, or to see whether the key still works). */
  app.post(`${p}/connections/:id/check`, side.write, async (req) => {
    const { id } = IdParams.parse(req.params);
    const scope = side.scope(req);
    const { c, apiKey, own } = await inScope(sql, scope, async (tx) => {
      const c = await load(tx, scope, id);
      return {
        c,
        apiKey: await opened(tx, scope, c),
        own: (await models(tx, scope)).filter((m) => m.connectionId === id),
      };
    });
    if (!own.length) throw new HttpError(409, "ai_no_model", "choose a model for this provider first");
    let error: string | null = null;
    try {
      await checkAll(
        c,
        apiKey,
        Object.fromEntries(own.map((m) => [m.role, m.model])),
        own.find((m) => m.role === "speech")?.voice ?? null,
      );
    } catch (err) {
      error = err instanceof Error ? err.message.slice(0, 300) : String(err);
    }
    await inScope(
      sql,
      scope,
      (tx) => tx`update ai_connections set checked_at = now(), check_error = ${error} where id = ${id}`,
    );
    deps.forget(scope);
    return view(scope);
  });
}
