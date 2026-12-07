/** Sealed requests and replies for the lab project's authenticated conversation history. */
import { randomBytes } from "node:crypto";
import type { LabModelCallView } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { KeyDestroyedError, KeyUnavailableError, open, seal, type Kms } from "../crypto/kms.js";
import type { Keyring } from "../crypto/keyring.js";
import { boundedLabContent } from "./model-log-content.js";

/**
 * The workplace lab's agent log (ADR 0550, E5): one row per call of the lab AI gateway, tied to the lab
 * project and deleted with it. What went to the model and what came back is sealed: in an organisation's
 * project with its key (Keyring, so its own key service and crypto-shredding apply), in a platform account's
 * project with a key of its own wrapped by the platform's key service (as the saved states, ADR 0187).
 */

const FIELD = "lab_model_calls.sealed";
const PLATFORM_SCOPE = "platform-accounts";

/** Project whose content key protects a lab conversation. */
export interface LogProject {
  id: string;
  tenantId: string | null;
}

/** Provider outcome and reference to its independent budget charge. */
export interface LogEntry {
  budgetChargeId: string;
  sessionId: string;
  userId: string | null;
  accountId: string | null;
  role: string;
  model: string;
  stream: boolean;
  status: "ok" | "error";
  errorCode: string | null;
  inputTokens: number;
  outputTokens: number;
  toolCalls: number;
  costEur: number;
  costEstimated: boolean;
  latencyMs: number;
  /** What is sealed: the request's messages and tools, and the answer. */
  content: { request: unknown; response: unknown };
}

type PlatformSealed = { $lab: "v1"; key: string; body: string };

/** Read and write the encrypted history within its project owner scope. */
export class LabModelLog {
  constructor(private readonly deps: { sql: Sql; keyring: Keyring; kms: Kms }) {}

  private async seal(tx: Tx, project: LogProject, value: unknown): Promise<unknown> {
    if (project.tenantId) return this.deps.keyring.sealJson(tx, project.tenantId, FIELD, value);
    const key = randomBytes(32);
    const body = seal(key, Buffer.from(JSON.stringify(value), "utf8"), `${FIELD}:${project.id}`);
    const wrapped = await this.deps.kms.wrap(key, PLATFORM_SCOPE);
    return { $lab: "v1", key: wrapped.toString("base64"), body: body.toString("base64") } satisfies PlatformSealed;
  }

  private async open(tx: Tx, project: LogProject, value: unknown): Promise<LogEntry["content"] | null> {
    try {
      if (project.tenantId) return await this.deps.keyring.openJson(tx, project.tenantId, FIELD, value);
      const v = value as PlatformSealed;
      const key = await this.deps.kms.unwrap(Buffer.from(v.key, "base64"), PLATFORM_SCOPE);
      return JSON.parse(open(key, Buffer.from(v.body, "base64"), `${FIELD}:${project.id}`).toString("utf8"));
    } catch (err) {
      // A shredded or unreachable key: the row stays without its content.
      if (err instanceof KeyDestroyedError || err instanceof KeyUnavailableError) return null;
      throw err;
    }
  }

  /** In the project's organisation, or as the table's owner for a platform account's project. */
  private within<T>(project: LogProject, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return project.tenantId
      ? withTenant(this.deps.sql, { tenantId: project.tenantId }, fn)
      : (this.deps.sql.begin((tx) => fn(tx as Tx)) as Promise<T>);
  }

  async write(project: LogProject, e: LogEntry): Promise<void> {
    const content = boundedLabContent(e.content);
    await this.within(project, async (tx) => {
      const sealed = await this.seal(tx, project, content);
      await tx`
        insert into lab_model_calls (tenant_id, project_id, session_id, user_id, account_id, role, model, stream, status, error_code,
                                     input_tokens, output_tokens, tool_calls, cost_eur, cost_estimated, latency_ms, sealed, budget_charge_id)
        values (${project.tenantId}, ${project.id}, ${e.sessionId}, ${e.userId}, ${e.accountId}, ${e.role}, ${e.model.slice(0, 200)},
                ${e.stream}, ${e.status}, ${e.errorCode}, ${e.inputTokens}, ${e.outputTokens}, ${e.toolCalls}, ${e.costEur},
                ${e.costEstimated}, ${e.latencyMs}, ${tx.json(sealed as never)}, ${e.budgetChargeId})
      `;
    });
  }

  /** A project's calls, newest first, opened; `before` pages back by id. Read inside the caller's transaction. */
  async list(tx: Tx, project: LogProject, opts: { before?: number; limit: number }): Promise<LabModelCallView[]> {
    const rows = await tx<
      {
        id: string;
        createdAt: Date;
        role: LabModelCallView["role"];
        model: string;
        stream: boolean;
        status: "ok" | "error";
        errorCode: string | null;
        inputTokens: number;
        outputTokens: number;
        toolCalls: number;
        costEur: string;
        costEstimated: boolean;
        latencyMs: number;
        sealed: unknown;
      }[]
    >`
      select id, created_at, role, model, stream, status, error_code, input_tokens, output_tokens, tool_calls, cost_eur,
             cost_estimated, latency_ms, sealed
      from lab_model_calls where project_id = ${project.id} ${opts.before ? tx`and id < ${opts.before}` : tx``}
      order by id desc limit ${opts.limit}
    `;
    const out: LabModelCallView[] = [];
    for (const r of rows) {
      const content = await this.open(tx, project, r.sealed);
      out.push({
        id: Number(r.id),
        at: r.createdAt.toISOString(),
        role: r.role,
        model: r.model,
        stream: r.stream,
        status: r.status,
        errorCode: r.errorCode,
        inputTokens: r.inputTokens,
        outputTokens: r.outputTokens,
        toolCalls: r.toolCalls,
        costEur: Number(r.costEur),
        costEstimated: r.costEstimated,
        latencyMs: r.latencyMs,
        request: content?.request ?? null,
        response: content?.response ?? null,
        unreadable: content === null,
      });
    }
    return out;
  }

  /** The project's calls in all: how many and what they cost. */
  async totals(tx: Tx, projectId: string): Promise<{ calls: number; costEur: number }> {
    const [r] = await tx<{ calls: number; costEur: number }[]>`
      select count(*)::int as calls, coalesce(sum(cost_eur), 0)::float8 as cost_eur from lab_model_calls where project_id = ${projectId}`;
    return r ?? { calls: 0, costEur: 0 };
  }
}
