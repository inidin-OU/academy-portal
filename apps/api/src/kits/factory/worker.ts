/**
 * The block factory's workers (ADR 0181, 0397): loops that take one due job at a time and do one stage
 * of it, so a job survives a restart. The model call (`ask`) with its cost checks and its usage lives
 * here; the stages are in stages/*.ts, the plan, path, verify, scout and translate steps in their own
 * modules.
 */
import { createHash } from "node:crypto";
import type { KitJobKind, KitTask } from "@academy/contracts";
import { MATERIAL_RULE } from "../../ai/material.js";
import { failureText, ResourcesExhaustedError, type JsonResult } from "../../ai/provider.js";
import { recordOrgUsage } from "../../commons/org-courses.js";
import { recordPlatformUsage } from "../../commons/store.js";
import type { Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { withLogContext } from "../../logging/context.js";
import { AtCap, courseGate, Halted } from "../cap.js";
import {
  CACHE_WARM_MS,
  CHARS_PER_TOKEN,
  OUTPUT_GUESS,
  OUTPUT_GUESS_ELSE,
  callEffort,
  callEstimate,
  keptBlockEstimate,
  loadUsageStats,
  outputTokens,
  type UsageStats,
} from "../estimate.js";
import { KIT_TASK_PROFILE } from "../models.js";
import { Later, notifyOrder, ORDER_POLL } from "../order.js";
import { pathStep } from "../path.js";
import { planStep } from "../planner.js";
import type { ResearchTools } from "../research.js";
import { scoutTopic } from "../scout.js";
import { translateStep } from "../translate.js";
import { verifyStep } from "../verify.js";
import type { FactoryHost } from "./host.js";
import { RETURN_TO } from "./jobs.js";
import { jobLogContext } from "./log-context.js";
import { order } from "./stages/order.js";
import { step } from "./stages/step.js";
import {
  CALL_TIMEOUT_MS,
  CREDIT_WAIT,
  MAX_ATTEMPTS,
  STATS_MS,
  type AskRequest,
  type JobRow,
  type KitFactoryDeps,
  type Stage,
} from "./types.js";
import { MAX_FACTORY_WORKERS } from "./workers.js";
import { warnIgnored } from "../../logging/ignored.js";

type Picked = Awaited<ReturnType<KitFactoryDeps["pick"]>>;

/** The next due job, taken for this worker; none when none is due. */
async function claimJob(sql: Sql, hold: boolean, jobId?: string): Promise<JobRow | undefined> {
  const [job] = await sql<JobRow[]>`
    update kit_jobs j set status = 'running', locked_until = now() + interval '15 minutes', updated_at = now()
    where j.id = (
      select id from kit_jobs
      where status in ('queued', 'running') and run_after <= now() and (locked_until is null or locked_until < now())
        ${jobId === undefined ? sql`` : sql`and kit_jobs.id = ${jobId}`}
        and (${!hold} or jsonb_array_length(log) > 0)
        and not exists (select 1 from kit_topics t where t.id = kit_jobs.topic_id and t.paused_at is not null)
      -- Started jobs first: a block that waited out a failed attempt goes on before the next new one starts.
      order by jsonb_array_length(log) = 0, run_after limit 1 for update skip locked
    )
    returning j.id, j.topic_id, j.block_id, (select b.key from kit_blocks b where b.id = j.block_id) as block_key, j.version_id, j.kind, j.status, j.stage,
      j.state, j.stepwise, j.cost_eur, j.cost_cap_eur, j.attempts, j.request_id,
      (select t.tenant_id from kit_topics t where t.id = j.topic_id) as tenant_id, (select t.work_path from kit_topics t where t.id = j.topic_id) as work_path
  `;
  return job;
}

/** What a job waiting at its cap says in its log. */
function capNote(job: JobRow, err: AtCap): string {
  const spent = `${Number(job.costEur).toFixed(2)} of ${Number(job.costCapEur).toFixed(2)} €`;
  if (err.course)
    return `waits at the course's budget${err.next ? `: the next call would cost about ${err.next.toFixed(2)} €` : ""}`;
  return err.next
    ? `waits at its cost cap: the next call would cost about ${err.next.toFixed(2)} € (${spent} spent)`
    : `waits at its cost cap (${spent})`;
}

const avoidList = (avoid: string | string[] | null) => (avoid === null ? [] : Array.isArray(avoid) ? avoid : [avoid]);

/** Claims due kit jobs and runs each stage with its configured providers and spending limits. */
export class KitFactory implements FactoryHost {
  private running = false;
  private loop: Promise<void> | null = null;
  /** How many loops should run now (ADR 0397). */
  private wanted = 1;
  readonly tools: ResearchTools;
  /** The recorded usage per scope the estimates learn from (ADR 0418), kept for a while. */
  private readonly stats = new Map<string, { at: number; stats: UsageStats }>();
  /** When a job last sent a stable part to a model: the provider still has it cached for a few minutes. */
  private readonly warm = new Map<string, number>();
  private estimateTimer: ReturnType<typeof setInterval> | null = null;

  constructor(readonly deps: KitFactoryDeps) {
    this.tools = {
      sql: deps.sql,
      ask: (job, task, avoid, req) => this.ask(job, task, avoid, req),
      note: (job, stage, note) => this.note(job, stage, note),
      search: deps.search,
      read: deps.read,
      links: deps.links,
      providers: deps.providers,
      orgKnowledge: deps.orgKnowledge,
      spend: (job, eur) => this.spend(job, eur),
    };
  }

  /** Costs besides model calls (web search) on the job. */
  async spend(job: JobRow, eur: number): Promise<void> {
    if (!eur) return;
    job.costEur = String(Number(job.costEur) + eur);
    await this.deps.sql`update kit_jobs set cost_eur = cost_eur + ${eur} where id = ${job.id}`;
  }

  /**
   * Runs the workers (ADR 0397): as many loops as the setting says, each taking one job at a time.
   * The claim skips locked rows, so they never take the same job. A higher number starts more loops
   * within a pass; a lower one lets the loops above it end after their current stage.
   */
  start(): void {
    this.running = true;
    // The platform's block estimate (ADR 0418), kept for the admin console's course page: now and every half hour.
    const estimate = () =>
      void keptBlockEstimate(this.deps.sql, this.deps.pick, null, this.deps.defaultEffort ?? "medium", true).catch(
        (err: unknown) => this.deps.log.error({ err }, "kit block estimate failed"),
      );
    estimate();
    this.estimateTimer = setInterval(estimate, 30 * 60_000);
    this.estimateTimer.unref?.();
    const pause = () => new Promise((r) => setTimeout(r, this.deps.pollMs ?? 5000));
    const loops = new Map<number, Promise<void>>();
    const work = async (n: number) => {
      while (this.running && n < this.wanted) {
        let worked = false;
        try {
          worked = await this.processNext();
        } catch (err) {
          this.deps.log.error({ err, worker: n }, "block factory error");
        }
        if (!worked && this.running) await pause();
      }
    };
    this.loop = (async () => {
      while (this.running) {
        try {
          this.wanted = Math.max(1, Math.min(MAX_FACTORY_WORKERS, (await this.deps.workers?.()) ?? 1));
        } catch (err) {
          this.deps.log.error({ err }, "block factory: the number of workers couldn't be read");
        }
        for (let n = 0; n < this.wanted; n++)
          if (!loops.has(n))
            loops.set(
              n,
              work(n).finally(() => loops.delete(n)),
            );
        await pause();
      }
      await Promise.all(loops.values());
    })();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.estimateTimer) clearInterval(this.estimateTimer);
    await this.loop;
  }

  /** Runs one due stage, optionally restricted to a particular job. */
  async processNext(jobId?: string): Promise<boolean> {
    const hold =
      (await this.deps
        .holdNew?.()
        .catch(
          warnIgnored("kits.maintenance-hold", "the maintenance state couldn't be read: new work isn't held", false),
        )) ?? false;
    const job = await claimJob(this.deps.sql, hold, jobId);
    if (!job) return false;
    // Every line of the stage names the job, its organisation and the request that started it (ADR 0667).
    await withLogContext(jobLogContext(job), () => this.runStage(job));
    return true;
  }

  /** One claimed job's due stage, settled or failed. */
  private async runStage(job: JobRow): Promise<void> {
    try {
      const done = job.stage;
      const next = await this.stageOf(job);
      await this.settle(job, done, next);
    } catch (err) {
      await this.failed(job, err);
    }
  }

  /** One stage of the job, by its kind. */
  private stageOf(job: JobRow): Promise<Stage | null> {
    if (job.kind === "plan") return planStep(this.tools, job);
    if (job.kind === "path") return pathStep(this.tools, job);
    if (job.kind === "verify") return verifyStep(this.tools, job);
    if (job.kind === "scout") return scoutTopic(this.tools, job);
    if (job.kind === "translate")
      return translateStep(this.tools, job, this.deps.deepl ?? (() => Promise.resolve(null)));
    if (job.kind === "order") return order(this, job);
    return step(this, job);
  }

  /** After a stage: wait for a person at a step, finish, or go on with the next stage. */
  private async settle(job: JobRow, done: Stage | null, next: Stage | null): Promise<void> {
    const { sql } = this.deps;
    const shown = job.state.output;
    const decide = job.kind === "plan" && Boolean(job.state.decide);
    delete job.state.output;
    delete job.state.feedback;
    delete job.state.decide;
    // Step mode: a step that shows something stops there for a person; a check out of revisions always does (ADR 0221, 0224).
    if ((job.stepwise || decide) && shown !== undefined && done) {
      const output = { stage: done, returnTo: RETURN_TO[done], data: shown };
      await this.note(
        job,
        done,
        decide
          ? "waits for a person's decision: take it as it is, send it back, or plan it anew"
          : "waits for a person: approve the step or send it back",
      );
      await sql`
        update kit_jobs set status = 'waiting', wait_reason = 'step', output = ${sql.json(output as never)}, stage = ${next ?? "finish"},
          state = ${sql.json(job.state as never)}, version_id = ${job.versionId}, attempts = 0, error = null, locked_until = null, updated_at = now()
        where id = ${job.id} and status = 'running'
      `;
      return;
    }
    if (next === null) {
      const finished: Partial<Record<KitJobKind, string>> = {
        verify: "finished: every due statement looked at",
        scout: "finished: the topic is scouted",
        translate: "finished: the language is translated as far as it could be",
      };
      await this.note(job, "done", finished[job.kind] ?? "finished; the draft waits for a person's approval");
      await sql`update kit_jobs set status = 'done', stage = null, state = ${sql.json(job.state as never)}, locked_until = null, finished_at = now(), updated_at = now() where id = ${job.id} and status = 'running'`;
      if (job.kind === "order") await notifyOrder(sql, job.id, this.deps.log);
    } else {
      await sql`
        update kit_jobs set stage = ${next}, state = ${sql.json(job.state as never)}, version_id = ${job.versionId}, attempts = 0, error = null, locked_until = null, updated_at = now()
        where id = ${job.id} and status = 'running'
      `;
    }
  }

  /** A stage that didn't finish: waits (an order, a pause, the cap, no credit), or counts as a failed attempt. */
  private async failed(job: JobRow, err: unknown): Promise<void> {
    const { sql } = this.deps;
    // An order waits for its jobs: looked at again in a while (ADR 0251).
    if (err instanceof Later) {
      await sql`
        update kit_jobs set status = 'queued', state = ${sql.json(job.state as never)}, locked_until = null, run_after = now() + ${ORDER_POLL}::interval, updated_at = now()
        where id = ${job.id} and status = 'running'
      `;
      return;
    }
    // Paused: back in line with what it has, no attempt used; cancelled: nothing more (ADR 0411).
    if (err instanceof Halted) {
      if (err.why === "paused") {
        await this.note(job, job.stage ?? "", "paused by a person: goes on when the course is resumed");
        await sql`
          update kit_jobs set status = 'queued', state = ${sql.json(job.state as never)}, version_id = ${job.versionId}, locked_until = null, run_after = now(), updated_at = now()
          where id = ${job.id} and status = 'running'
        `;
      }
      return;
    }
    if (err instanceof AtCap) {
      await this.note(job, job.stage ?? "", capNote(job, err));
      await sql`update kit_jobs set status = 'waiting', wait_reason = 'cost', state = ${sql.json(job.state as never)}, version_id = ${job.versionId}, locked_until = null, updated_at = now() where id = ${job.id}`;
      return;
    }
    if (err instanceof ResourcesExhaustedError) {
      // No model has money left: the job waits (no attempt used up) and tries again, the platform's attention list asks for a top-up.
      await this.note(job, job.stage ?? "", `waits for AI credit: ${err.attempts.map((a) => a.model).join(", ")}`);
      this.deps.log.error({ job: job.id, err: err.message }, "block factory job waits for AI credit");
      await sql`
        update kit_jobs set status = 'queued', error = ${err.message.slice(0, 500)}, locked_until = null, state = ${sql.json(job.state as never)}, version_id = ${job.versionId},
          run_after = now() + ${CREDIT_WAIT}::interval, updated_at = now()
        where id = ${job.id}
      `;
      return;
    }
    // Which model failed at what, every one the call tried (e.g. "claude-opus-5-5: … cut off at the model's output limit (64000 tokens …)").
    const message = (err instanceof HttpError ? `${err.code}: ${err.message}` : failureText(err)).slice(0, 500);
    const retry = !(err instanceof HttpError) && job.attempts + 1 < MAX_ATTEMPTS;
    this.deps.log.error({ job: job.id, err: message, retry }, "block factory job failed");
    await sql`
      update kit_jobs set status = ${retry ? "running" : "failed"}, error = ${message}, attempts = attempts + 1, locked_until = null, version_id = ${job.versionId},
        run_after = now() + ${`${30 * 2 ** job.attempts} seconds`}::interval, updated_at = now(), finished_at = case when ${retry}::boolean then null else now() end
      where id = ${job.id}
    `;
    if (job.kind === "order" && !retry) await notifyOrder(sql, job.id, this.deps.log);
  }

  async note(job: JobRow, stage: string, note: string): Promise<void> {
    const entry = { at: new Date().toISOString(), stage, note: note.slice(0, 500) };
    await this.deps.sql`
      update kit_jobs set log = case when jsonb_array_length(log) >= 100 then log else log || ${this.deps.sql.json([entry] as never)}::jsonb end where id = ${job.id}
    `;
  }

  /** One model call: the task's model, its cost on the platform's usage and on the job, and the cap first. */
  async ask<T>(
    job: JobRow,
    task: KitTask,
    avoid: string | string[] | null,
    req: AskRequest<T>,
  ): Promise<{ value: T; provider: string; model: string }> {
    if (Number(job.costEur) >= Number(job.costCapEur)) throw new AtCap();
    // The course's budget (ADR 0410): what all its jobs spent together, against what it may spend.
    // Paused or cancelled by a person stops it here (ADR 0411); the course's budget (ADR 0410).
    const { room } = await courseGate(this.deps.sql, job.topicId, job.id);
    if (room !== null && room <= 0) throw new AtCap(0, true);
    const picked = await this.deps.pick(task, avoidList(avoid), job.tenantId);
    // Checked before the call: one that would take the job past its cap waits for a person instead of stopping halfway.
    const warmKey = req.stable
      ? `${job.id}:${picked.modelId ?? picked.model}:${createHash("sha1").update(req.stable).digest("hex")}`
      : null;
    if (picked.price?.input != null)
      await this.withinCap(job, task, req, picked, {
        room,
        warmKey,
        price: { ...picked.price, input: picked.price.input },
      });
    // Every call of the factory may read material: the same rule for all of them, and no tools (ADR 0395).
    // How hard it thinks: the call's own, else the task's (ADR 0414); none given, the provider's setting.
    const effort = req.effort ?? KIT_TASK_PROFILE[task].effort;
    const started = Date.now();
    const call: JsonResult<T> = await picked.llm.generateJson({
      feature: `kit_${task}`,
      system: `${req.system}\n\n${MATERIAL_RULE}`,
      prompt: req.prompt,
      sources: [],
      schema: req.schema,
      timeoutMs: CALL_TIMEOUT_MS,
      ...(effort ? { effort } : {}),
      ...(req.stable ? { stable: req.stable } : {}),
    });
    const who = picked.served?.(call.servedBy?.modelId) ?? {
      provider: picked.provider,
      model: call.model || picked.model,
    };
    await this.book(job, task, { call, who, warmKey, started });
    return { value: call.value, ...who };
  }

  /**
   * The estimate (ADR 0418): the effort it thinks with, the answer that effort gives on this model by
   * the recorded usage, and the stable part at the cache's prices; past the job's cap or the course's
   * room, the job waits.
   */
  private async withinCap<T>(
    job: JobRow,
    task: KitTask,
    req: AskRequest<T>,
    picked: Picked,
    gate: { room: number | null; warmKey: string | null; price: Parameters<typeof callEstimate>[0] },
  ): Promise<void> {
    const effortNow = callEffort(task, req.effort ?? undefined, picked, this.deps.defaultEffort ?? "medium");
    const stats = await this.usageStats(job.tenantId);
    const output = outputTokens(
      stats,
      `kit_${task}`,
      picked.model,
      effortNow,
      OUTPUT_GUESS[task] ?? OUTPUT_GUESS_ELSE,
    ).tokens;
    const at = gate.warmKey ? this.warm.get(gate.warmKey) : undefined;
    const next = callEstimate(
      gate.price,
      picked.vendor,
      {
        prompt: Math.ceil((req.system.length + MATERIAL_RULE.length + req.prompt.length) / CHARS_PER_TOKEN),
        stable: Math.ceil((req.stable?.length ?? 0) / CHARS_PER_TOKEN),
        stableCached: at !== undefined && Date.now() - at < CACHE_WARM_MS,
        output,
      },
      effortNow,
    ).eur;
    if (Number(job.costEur) + next > Number(job.costCapEur)) throw new AtCap(next);
    if (gate.room !== null && next > gate.room) throw new AtCap(next, true);
  }

  /** The call's usage on the organisation's or the platform's account, and its cost and model on the job. */
  private async book<T>(
    job: JobRow,
    task: KitTask,
    done: { call: JsonResult<T>; who: { provider: string; model: string }; warmKey: string | null; started: number },
  ): Promise<void> {
    const { call, who, warmKey } = done;
    // How long it took goes with it: the measure for the call's time limit (ADR 0545).
    const usage = {
      feature: `kit_${task}`,
      purpose: KIT_TASK_PROFILE[task].purpose,
      model: call.model || who.model,
      inputTokens: call.usage.inputTokens,
      outputTokens: call.usage.outputTokens,
      cache: call.usage,
      servedBy: call.servedBy,
      effort: call.effort ?? null,
      latencyMs: Date.now() - done.started,
    };
    // An organisation's topic on its usage (ADR 0245), the platform's on the platform's.
    const cost = job.tenantId
      ? await recordOrgUsage(this.deps.sql, { ...usage, tenantId: job.tenantId, userId: null })
      : await recordPlatformUsage(this.deps.sql, { ...usage, provider: "platform" });
    if (warmKey) {
      this.warm.set(warmKey, Date.now());
      if (this.warm.size > 5000)
        for (const [k, t] of this.warm) if (Date.now() - t > CACHE_WARM_MS) this.warm.delete(k);
    }
    job.costEur = String(Number(job.costEur) + cost);
    await this.deps.sql`
      update kit_jobs set cost_eur = cost_eur + ${cost}, locked_until = now() + interval '15 minutes',
        models = jsonb_set(models, ${[task]}::text[], jsonb_build_object(
          'provider', ${who.provider}::text, 'model', ${who.model}::text,
          'calls', coalesce((models->${task}->>'calls')::int, 0) + 1,
          'costEur', coalesce((models->${task}->>'costEur')::numeric, 0) + ${cost}
        ))
      where id = ${job.id}
    `;
  }

  /** The recorded usage of the scope's factory calls, read again every ten minutes. */
  private async usageStats(tenantId: string | null): Promise<UsageStats> {
    const key = tenantId ?? "platform";
    const hit = this.stats.get(key);
    if (hit && Date.now() - hit.at < STATS_MS) return hit.stats;
    const stats = await loadUsageStats(this.deps.sql, tenantId);
    if (this.stats.size > 500) this.stats.clear();
    this.stats.set(key, { at: Date.now(), stats });
    return stats;
  }
}
