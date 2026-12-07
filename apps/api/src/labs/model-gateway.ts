/** Route authenticated workplace lab requests to the course's model within its cost limits. */
import type { Redis } from "ioredis";
import type { Sql } from "../db/client.js";
import { HttpError } from "../errors.js";
import { costOf, type AiGateway } from "../ai/gateway.js";
import type { LlmProvider, Usage } from "../ai/provider.js";
import {
  RawChatBody,
  RawChatUnsupportedError,
  outputTokens,
  roleOf,
  type ChatChunk,
  type LabModelRole,
  type RawChatResult,
} from "../ai/raw-chat.js";
import { admitPlatformAi } from "../auth/premium.js";
import { requireAiForAccount, requireAiForUser } from "../policy/learner.js";
import { personDay, personZoneSql } from "../time/person.js";
import { zonesOfUsers } from "../time/person-zone.js";
import { platformTimeZone } from "../time/platform-zone.js";
import type { LabModelLog } from "./model-log.js";
import { reserveLabCall, settleLabCall } from "./model-budget.js";

/**
 * The lab AI gateway (ADR 0550): the model behind `http://127.0.0.1:8088/v1` in a workplace lab session,
 * reached only from the session's node over its door. It answers chat completions in OpenAI's dialect with
 * tools, on the AI of whoever owns the course (an organisation's own providers, else the platform's), within
 * the session's and the learner's day's cost limits, and keeps each call in the project's sealed log.
 * No open proxy: two paths, a role for a model, at most 16k output tokens, a limit per minute.
 */

/** Calls per session and minute. */
export const LAB_MODEL_RPM = 30;
/** The API ends a call before the node's own limit (120 s, S2). */
export const LAB_MODEL_TIMEOUT_MS = 115_000;
const FEATURE = "lab_workplace";

/** An answer in OpenAI's error form (S1): `{ error: { message, type, code } }`. */
export class ModelGatewayError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly type = "invalid_request_error",
  ) {
    super(message);
  }
  body() {
    return { error: { message: this.message, type: this.type, code: this.code } };
  }
}

/** Services used for authenticated lab model calls, accounting and optional conversation history. */
export interface ModelGatewayDeps {
  sql: Sql;
  redis: Redis;
  ai: AiGateway;
  log: LabModelLog;
  /** The personal academy (ADR 0127): where the platform's AI use for accounts is recorded. */
  academy: () => Promise<{ tenantId: string }>;
  rpm?: number;
  /** Where a call that could not be kept is told (the answer still goes out). */
  warn?: (err: unknown, message: string) => void;
}

/** The owner, course and effective class limits of a verified node session. */
export interface GatewaySession {
  id: string;
  projectId: string;
  projectTenantId: string | null;
  userId: string | null;
  accountId: string | null;
  courseTenantId: string | null;
  sessionEur: number | null;
  dayEur: number | null;
}

type Payer = { kind: "org"; tenantId: string } | { kind: "platform"; recordTenant: string };

interface SessionRow extends GatewaySession {
  nodeId: string | null;
  status: string;
  spec: { modelBridge?: unknown } | null;
}

/**
 * Whether the session has the model bridge (S3, ADR 0548): its spec says so when it was started with it, taken
 * from its environment's base (environments/resolve.ts) and sent to a node that speaks protocol 2.
 */
const bridged = (row: SessionRow) => row.spec?.modelBridge === true;

/** The session, if it runs on this node with the model bridge; else the error the node passes on. */
export async function gatewaySession(sql: Sql, nodeId: string, sessionId: string): Promise<GatewaySession> {
  const [row] = await sql<SessionRow[]>`
    select s.id, s.project_id, p.tenant_id as project_tenant_id, s.user_id, s.account_id, s.node_id, s.status, s.spec,
           co.tenant_id as course_tenant_id,
           c.lab_ai_session_eur::float8 as session_eur, c.lab_ai_day_eur::float8 as day_eur
    from lab_sessions s
    join lab_projects p on p.id = s.project_id
    left join courses co on co.id = p.course_id
    left join lab_class_tasks t on t.id = p.task_id
    left join classes c on c.id = t.class_id
    where s.id = ${sessionId}`;
  // Another node's session is no different from none: a node learns nothing of others.
  if (!row || row.nodeId !== nodeId)
    throw new ModelGatewayError(404, "session_not_found", "no such session on this node");
  if (row.status !== "running") throw new ModelGatewayError(409, "session_not_running", "the session is not running");
  if (!bridged(row))
    throw new ModelGatewayError(
      403,
      "model_bridge_off",
      "this session's environment has no model access",
      "permission_error",
    );
  return row;
}

/** Whose AI answers (S4): the course's owner, as for lab resources; the platform for its own courses and accounts' projects. */
async function payerOf(deps: ModelGatewayDeps, s: GatewaySession): Promise<Payer> {
  const academy = await deps.academy();
  const org = [s.projectTenantId, s.courseTenantId].find((t) => t && t !== academy.tenantId);
  return org ? { kind: "org", tenantId: org } : { kind: "platform", recordTenant: academy.tenantId };
}

/** The errors of the AI's admission in the lab's codes (S1): a day's budget, the AI missing, too many calls. */
function admissionError(err: unknown): unknown {
  if (!(err instanceof HttpError)) return err;
  const message = err.message;
  if (["budget_exhausted", "platform_ai_budget", "premium_limit"].includes(err.code))
    return new ModelGatewayError(402, "budget_day", message, "insufficient_quota");
  if (err.code === "ai_not_connected" || err.code === "platform_ai_off")
    return new ModelGatewayError(409, "ai_not_connected", message);
  if (err.statusCode === 429) return new ModelGatewayError(429, "rate_limited", message, "rate_limit_error");
  return new ModelGatewayError(
    err.statusCode,
    err.code,
    message,
    err.statusCode === 403 ? "permission_error" : "invalid_request_error",
  );
}

async function admit(deps: ModelGatewayDeps, s: GatewaySession, payer: Payer): Promise<void> {
  const { sql, redis } = deps;
  // A platform course: the platform's fair use on top of the lab's limits (E3).
  if (payer.kind === "platform" && s.accountId) return admitPlatformAi(sql, redis, s.accountId, "general");
  if (s.userId) await requireAiForUser(sql, s.userId, "general");
  else if (s.accountId) await requireAiForAccount(sql, s.accountId, "general");
  if (payer.kind === "org") await deps.ai.admitTenant(payer.tenantId);
}

/** The session owner's day in their zone (ADR 0535). */
async function personToday(deps: ModelGatewayDeps, s: GatewaySession) {
  if (s.userId) {
    const zone = (await zonesOfUsers(deps.sql, [s.userId])).get(s.userId) ?? platformTimeZone();
    return personDay(deps.redis, `u:${s.userId}`, zone);
  }
  const [a] = await deps.sql<{ zone: string }[]>`
    select ${personZoneSql(deps.sql)} as zone from accounts a left join tenants t on t.id = a.tenant_id where a.id = ${s.accountId}`;
  const zone = a?.zone ?? platformTimeZone();
  return personDay(deps.redis, `a:${s.accountId}`, zone);
}

async function limitRate(deps: ModelGatewayDeps, sessionId: string): Promise<void> {
  const key = `lab:model:rpm:${sessionId}:${Math.floor(Date.now() / 60_000)}`;
  const count = await deps.redis.incr(key);
  if (count === 1) await deps.redis.expire(key, 120);
  if (count > (deps.rpm ?? LAB_MODEL_RPM))
    throw new ModelGatewayError(
      429,
      "rate_limited",
      "too many model calls this minute; wait a moment",
      "rate_limit_error",
    );
}

/** Admitted provider call and its durable charge identifier. */
export interface Prepared {
  chargeId: string;
  session: GatewaySession;
  payer: Payer;
  body: RawChatBody;
  role: LabModelRole;
  provider: LlmProvider;
  /** The provider's way into the dialect. */
  chat: NonNullable<LlmProvider["chatRaw"]>;
}

/** Everything a call needs before it goes out, in the order that tells the agent the clearest reason. */
export async function prepare(
  deps: ModelGatewayDeps,
  nodeId: string,
  sessionId: string,
  input: unknown,
): Promise<Prepared> {
  const session = await gatewaySession(deps.sql, nodeId, sessionId);
  const parsed = RawChatBody.safeParse(input);
  if (!parsed.success)
    throw new ModelGatewayError(
      400,
      "invalid_request",
      parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")
        .slice(0, 500),
    );
  const role = roleOf(parsed.data.model);
  await limitRate(deps, session.id);
  const payer = await payerOf(deps, session);
  try {
    await admit(deps, session, payer);
    const provider =
      payer.kind === "org"
        ? await deps.ai.providerFor(payer.tenantId, "lab.workplace", role)
        : await deps.ai.platformProvider("lab.workplace", role);
    const chat = provider.chatRaw?.bind(provider);
    if (!chat) throw new RawChatUnsupportedError();
    const today = await personToday(deps, session);
    const charge = await reserveLabCall(deps.sql, session, today.start);
    if (charge.denied === "session")
      throw new ModelGatewayError(402, "budget_session", "this session's AI budget is used up", "insufficient_quota");
    if (charge.denied === "day")
      throw new ModelGatewayError(402, "budget_day", "today's AI budget for the lab is used up", "insufficient_quota");
    if (charge.denied === "pending")
      throw new ModelGatewayError(
        429,
        "budget_reserved",
        "an earlier model call still holds the available budget",
        "rate_limit_error",
      );
    return { chargeId: charge.id, session, payer, body: parsed.data, role, provider, chat };
  } catch (err) {
    if (err instanceof RawChatUnsupportedError) throw new ModelGatewayError(409, "ai_not_connected", err.message);
    throw admissionError(err);
  }
}

/** The platform's cost estimate for a model without prices (as the platform's own AI counts, ADR 0313). */
async function estimate(sql: Sql, usage: Usage): Promise<number> {
  const [c] = await sql<{ input: number | null; output: number | null }[]>`
    select (costs ->> 'aiInputPerMillion')::float8 as input, (costs ->> 'aiOutputPerMillion')::float8 as output
    from pricing_costs limit 1`;
  const input = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  return (input * (c?.input ?? 0) + usage.outputTokens * (c?.output ?? 0)) / 1_000_000;
}

/** A provider's failure in the lab's words: a request it refused as wrong, or no answer. */
export function providerFailure(err: unknown): ModelGatewayError {
  if (err instanceof ModelGatewayError) return err;
  if (err instanceof RawChatUnsupportedError) return new ModelGatewayError(409, "ai_not_connected", err.message);
  const status = (err as { status?: unknown } | null)?.status;
  if (status === 400 || status === 413 || status === 422) {
    const message = err instanceof Error ? err.message : "the model refused the request";
    return new ModelGatewayError(400, "provider_rejected", message.slice(0, 500));
  }
  return new ModelGatewayError(502, "provider_unavailable", "the course's AI did not answer; try again", "api_error");
}

/**
 * Asks the model and keeps the call: the usage record (ai_usage, as every AI call) and the project's sealed
 * log, also when the provider failed. Streamed parts go to `onChunk` as they come.
 */
export async function complete(
  deps: ModelGatewayDeps,
  p: Prepared,
  opts: { signal?: AbortSignal; onChunk?: (chunk: ChatChunk) => void },
): Promise<RawChatResult> {
  const started = Date.now();
  const stream = p.body.stream === true;
  const request = { messages: p.body.messages, tools: p.body.tools ?? null, tool_choice: p.body.tool_choice ?? null };
  // The provider's part with usage alone waits: the gateway sends its own at the end, with the cost (B1).
  const send = opts.onChunk;
  const onChunk =
    send &&
    ((c: ChatChunk) => {
      if (c.choices?.length || !c.usage) send(c);
    });
  let result: RawChatResult;
  try {
    result = await p.chat({ body: p.body, maxTokens: outputTokens(p.body), signal: opts.signal, onChunk });
  } catch (err) {
    const failure = providerFailure(err);
    // A definite validation refusal incurred no usage. An interrupted or ambiguous call retains its reservation.
    if (failure.code === "provider_rejected") await settleLabCall(deps.sql, p.chargeId, 0);
    await keep(deps, p, { stream, started, request, error: failure.code }).catch((e) =>
      deps.warn?.(e, "lab model call not kept"),
    );
    throw failure;
  }
  const cost = await callCost(deps.sql, result);
  await settleLabCall(deps.sql, p.chargeId, cost.costEur);
  // The call's cost in euros goes to the agent with the usage, as kept in the log (ADR 0550, B1).
  result.completion.usage = { ...result.completion.usage, cost: Math.round(cost.costEur * 1e6) / 1e6 };
  if (stream && p.body.stream_options?.include_usage) {
    const { id, created, model, usage } = result.completion;
    opts.onChunk?.({ id, object: "chat.completion.chunk", created, model, choices: [], usage });
  }
  await keep(deps, p, { stream, started, request, result, cost }).catch((e) =>
    deps.warn?.(e, "lab model call not kept"),
  );
  return result;
}

/** What a call cost: at its model's prices, else at the platform's estimate (marked). */
async function callCost(sql: Sql, result: RawChatResult): Promise<{ costEur: number; estimated: boolean }> {
  const priced = costOf(result.usage, result.servedBy);
  return priced === null
    ? { costEur: await estimate(sql, result.usage), estimated: true }
    : { costEur: priced, estimated: false };
}

async function keep(
  deps: ModelGatewayDeps,
  p: Prepared,
  c: {
    stream: boolean;
    started: number;
    request: unknown;
    result?: RawChatResult;
    error?: string;
    cost?: { costEur: number; estimated: boolean };
  },
): Promise<void> {
  const latencyMs = Date.now() - c.started;
  const usage = c.result?.usage ?? { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const { costEur, estimated } = c.cost ?? { costEur: 0, estimated: false };
  const s = p.session;
  if (c.result) {
    const platform = p.payer.kind === "platform";
    await deps.ai.record({
      tenantId: p.payer.kind === "org" ? p.payer.tenantId : p.payer.recordTenant,
      // An account has no person of the organisation: the call is the session's, recorded without one.
      userId: p.payer.kind === "org" && s.projectTenantId === p.payer.tenantId ? s.userId : null,
      feature: FEATURE,
      provider: platform ? `platform:${p.provider.name}` : p.provider.name,
      model: c.result.model,
      usage,
      latencyMs,
      stopReason: c.result.stopReason,
      servedBy: c.result.servedBy,
    });
  }
  await deps.log.write(
    { id: s.projectId, tenantId: s.projectTenantId },
    {
      budgetChargeId: p.chargeId,
      sessionId: s.id,
      userId: s.userId,
      accountId: s.accountId,
      role: p.role,
      model: c.result?.model ?? "",
      stream: c.stream,
      status: c.result ? "ok" : "error",
      errorCode: c.error ?? null,
      inputTokens: usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens,
      outputTokens: usage.outputTokens,
      toolCalls: c.result?.completion.choices[0]?.message.tool_calls?.length ?? 0,
      costEur,
      costEstimated: estimated,
      latencyMs,
      content: { request: c.request, response: c.result ? c.result.completion : { error: c.error } },
    },
  );
}

/** The roles an agent may name (GET /models, S1). */
export const modelList = () => ({
  object: "list" as const,
  data: (["standard", "fast", "reasoning"] as const).map((id) => ({
    id,
    object: "model" as const,
    created: 0,
    owned_by: "academy",
  })),
});
