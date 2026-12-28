/**
 * What the AI set-up route parts share, built once per registration: the services, the side, the
 * view, loading a provider, its address and key, the model checks and the routes' upkeep.
 */
import {
  aiCachePriced,
  type AiChatRole,
  type AiEffort,
  type AiModelRole,
  type AiPurpose,
  type AiSetupView,
  type AiVendor,
} from "@academy/contracts";
import {
  connection,
  inScope,
  models,
  routes,
  saveRoutes,
  serves,
  setupView,
  type AiKeys,
  type ConnectionRow,
} from "../../ai/connections.js";
import type { Effort } from "../../ai/anthropic.js";
import { listVoices } from "../../ai/audio.js";
import { assertLikenessUsable } from "../../policy/likeness.js";
import type { Config } from "../../config.js";
import type { Sql, Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { checkServerEndpoint } from "../../integrations/http.js";
import { modelChecks } from "./checks.js";
import type { AiSetupSide, Server } from "./shared.js";
import { warnIgnored } from "../../logging/ignored.js";

/** What the registration hands the AI set-up routes. */
export interface AiSetupDeps {
  sql: Sql;
  config: Config;
  keys: AiKeys;
  effort: Effort;
  forget: (scope: string) => void;
}

/** The AI set-up routes' shared context. */
export type AiSetupContext = ReturnType<typeof aiSetupContext>;

/** Builds the shared context; every route part uses the same helpers and the same side. */
export function aiSetupContext(deps: AiSetupDeps, side: AiSetupSide) {
  const { sql, config, keys } = deps;
  const p = side.prefix;

  // The default effort comes along, so a page can say what "the default" is (ADR 0416).
  const view = (scope: string): Promise<{ ai: AiSetupView }> =>
    inScope(sql, scope, async (tx) => ({ ai: { ...(await setupView(tx, scope)), defaultEffort: deps.effort } }));
  /** A language model's effort; null: the default. */
  const setEffort = (tx: Tx, connectionId: string, role: AiChatRole, effort: AiEffort | null) =>
    tx`update ai_models set effort = ${effort} where connection_id = ${connectionId} and role = ${role}`;
  /** The prices given for a role, with its cache prices where they are given (ADR 0418). */
  const pricesOf = (
    p:
      | { input: number | null; output: number | null; cacheRead?: number | null; cacheWrite?: number | null }
      | undefined,
  ) =>
    p
      ? {
          input: p.input,
          output: p.output,
          ...(aiCachePriced(p) ? { cacheRead: p.cacheRead, cacheWrite: p.cacheWrite } : {}),
        }
      : undefined;

  async function load(tx: Tx, scope: string, id: string): Promise<ConnectionRow> {
    const c = await connection(tx, scope, id);
    if (!c) throw notFound("AI provider");
    return c;
  }

  /** An own server's address is checked like the other servers'; a vendor's API needs none for its language models. */
  async function endpointOf(vendor: AiVendor, raw: string | null | undefined): Promise<string | null> {
    if (!raw) {
      if (vendor === "compatible")
        throw new HttpError(400, "validation_failed", "endpoint: an own server needs its address");
      if (vendor === "azure")
        throw new HttpError(
          400,
          "validation_failed",
          "endpoint: Azure AI Speech needs its region's address, e.g. https://westeurope.api.cognitive.microsoft.com",
        );
      return null;
    }
    return checkServerEndpoint(raw, config, "llm");
  }

  const checkAll = modelChecks(deps);

  const opened = async (tx: Tx, scope: string, c: ConnectionRow) => (c.apiKey ? keys.open(tx, scope, c.apiKey) : null);
  const given = (m: Partial<Record<AiModelRole, string | null>> | undefined) =>
    Object.fromEntries(Object.entries(m ?? {}).filter(([, v]) => typeof v === "string")) as Partial<
      Record<AiModelRole, string>
    >;

  /** A task left without a suitable model goes back to the default (and the default, when empty, to nothing). */
  async function pruneRoutes(tx: Tx, scope: string): Promise<void> {
    const mods = await models(tx, scope);
    const current = await routes(tx, scope);
    const next = Object.fromEntries(
      Object.entries(current).map(([purpose, ids]) => [
        purpose,
        ids.filter((id) => serves(mods, id, purpose as AiPurpose)),
      ]),
    ) as Partial<Record<AiPurpose, string[]>>;
    await saveRoutes(tx, scope, next, true);
  }

  /**
   * A saved (cloned) Mistral voice of an organisation needs a given consent of the person in the
   * register (ADR 0315).
   */
  async function assertVoiceConsent(
    scope: string,
    c: Server,
    apiKey: string | null,
    voice: string | null,
  ): Promise<void> {
    if (c.vendor !== "mistral" || !voice) return;
    const own =
      (
        await listVoices({ ...c, apiKey }).catch(
          warnIgnored(
            "ai.voices-list",
            "Mistral's voice list couldn't be read: the connection's voice isn't checked against it",
            null,
          ),
        )
      )?.voices.find((v) => v.id === voice)?.own ?? false;
    await inScope(sql, scope, (tx) =>
      assertLikenessUsable(tx, [{ provider: "mistral", kind: "voice", externalId: voice }], () => own),
    );
  }

  return {
    deps,
    side,
    sql,
    config,
    keys,
    p,
    view,
    setEffort,
    pricesOf,
    load,
    endpointOf,
    checkAll,
    opened,
    given,
    pruneRoutes,
    assertVoiceConsent,
  };
}
