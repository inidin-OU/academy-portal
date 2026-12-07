import { z } from "zod";
import {
  LabSessionFiles,
  type EnvResolution,
  type LabCheckResult,
  type LabMilestoneCheck,
  type LabPlaythroughMilestone,
  type LabPlaythroughView,
} from "@academy/contracts";
import type { JsonResult } from "../ai/provider.js";
import { recordPlatformUsage } from "../commons/store.js";
import type { Sql } from "../db/client.js";
import { HttpError } from "../errors.js";
import { KIT_TASK_PROFILE, type KitModelPicker } from "../kits/models.js";
import { checkMilestone, type MilestoneRow } from "../modules/labs/milestones.js";
import { adapterOf } from "./milestone-tests.js";
import type { LabSessions, SessionRow } from "./sessions.js";
import type { LabStates } from "./states.js";

/**
 * Play-through runs of lab projects (ADR 0192), in a copy of the project with a session of its own.
 * control: each milestone's checks must fail before its reference solution and pass after it; the
 * run's checkpoints are the milestones' reference states. agent: a language model works through the
 * milestones as a learner does, from the goal, the tests' titles and the checks' results, a few tries
 * each, within a cost cap. Both use the session and checks a person uses.
 */

interface Logger {
  info(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

export interface PlaythroughDeps {
  sql: Sql;
  sessions: LabSessions;
  states: LabStates;
  log: Logger;
  /** The platform's model picker; without it agent runs fail at once. */
  pick?: KitModelPicker;
  pollMs?: number;
}

interface RunRow {
  id: string;
  projectId: string;
  runProjectId: string | null;
  kind: "control" | "agent";
  status: LabPlaythroughView["status"];
  attempts: number;
  costEur: string;
  costCapEur: string;
  milestones: LabPlaythroughMilestone[];
  createdBy: string | null;
}

const LOCK = "30 minutes";
const CALL_TIMEOUT_MS = 180_000;
/** What the agent sees of the project at most. */
const FILES_SHOWN = 60_000;

class AtCap extends Error {}
class Cancelled extends Error {}

const AgentAnswer = z.object({
  /** Whole files to write (new or changed). */
  files: z.array(z.object({ path: z.string(), content: z.string() })).max(50),
  /** Files to delete. */
  remove: z.array(z.string()).max(50).default([]),
  /** What it did, in a sentence. */
  note: z.string().max(500).default(""),
});

export class PlaythroughRunner {
  private running = false;
  private loop: Promise<void> | null = null;

  constructor(private readonly deps: PlaythroughDeps) {}

  start(): void {
    this.running = true;
    this.loop = (async () => {
      while (this.running) {
        let worked = false;
        try {
          worked = await this.processNext();
        } catch (err) {
          this.deps.log.error({ err }, "play-through run error");
        }
        if (!worked && this.running) await new Promise((r) => setTimeout(r, this.deps.pollMs ?? 5000));
      }
    })();
  }

  async stop(): Promise<void> {
    this.running = false;
    await this.loop;
  }

  /** Takes the next run and works it through to its end (or its cap); false when none was due. */
  async processNext(): Promise<boolean> {
    const { sql } = this.deps;
    const [run] = await sql<RunRow[]>`
      update lab_playthroughs p set status = 'running', started_at = coalesce(started_at, now()), locked_until = now() + ${LOCK}::interval
      where p.id = (
        select id from lab_playthroughs where status in ('queued', 'running') and (locked_until is null or locked_until < now())
        order by created_at limit 1 for update skip locked
      )
      returning p.id, p.project_id, p.run_project_id, p.kind, p.status, p.attempts, p.cost_eur, p.cost_cap_eur, p.milestones, p.created_by
    `;
    if (!run) return false;
    let session: SessionRow | null = null;
    try {
      const project = await this.prepare(run);
      session = await this.deps.sessions.start(
        { id: project.id, tenantId: null, files: project.files, resolution: project.resolution },
        { accountId: run.createdBy! },
        { apart: true },
      );
      await this.note(run, "session started");
      for (const m of run.milestones) {
        if (m.passed !== null) continue;
        await this.ensureGoing(run);
        const milestone = (
          await sql<
            MilestoneRow[]
          >`select key, title, goal, position, tests, reference from lab_project_milestones where project_id = ${project.id} and key = ${m.key}`
        )[0];
        if (!milestone) {
          Object.assign(m, { passed: false, note: "the milestone is gone" });
          break;
        }
        const ok =
          run.kind === "control"
            ? await this.control(run, project, m, milestone)
            : await this.agent(run, project, m, milestone);
        await this.save(run);
        if (!ok) break;
      }
      const passed = run.milestones.every((m) => m.passed === true);
      await this.note(run, passed ? "every milestone passed" : "stopped at a milestone that did not pass");
      await sql`update lab_playthroughs set status = ${passed ? "passed" : "failed"}, milestones = ${sql.json(run.milestones as never)}, locked_until = null, finished_at = now() where id = ${run.id} and status = 'running'`;
    } catch (err) {
      if (err instanceof AtCap) {
        await this.note(
          run,
          `waits at its cost cap (${Number(run.costEur).toFixed(2)} of ${Number(run.costCapEur).toFixed(2)} €)`,
        );
        await sql`update lab_playthroughs set status = 'waiting', wait_reason = 'cost', milestones = ${sql.json(run.milestones as never)}, locked_until = null where id = ${run.id} and status = 'running'`;
      } else if (!(err instanceof Cancelled)) {
        const message = (
          err instanceof HttpError ? `${err.code}: ${err.message}` : err instanceof Error ? err.message : String(err)
        ).slice(0, 500);
        this.deps.log.error({ run: run.id, err: message }, "play-through run failed");
        await sql`update lab_playthroughs set status = 'failed', error = ${message}, milestones = ${sql.json(run.milestones as never)}, locked_until = null, finished_at = now() where id = ${run.id} and status = 'running'`;
      }
    } finally {
      if (session)
        await this.deps.sessions
          .stop(session, "stopped")
          .catch((err: unknown) => this.deps.log.error({ err, run: run.id }, "stopping a play-through session failed"));
    }
    return true;
  }

  /** The copy the run works in, made once with the project's files, environment and milestones. */
  private async prepare(
    run: RunRow,
  ): Promise<{ id: string; files: Record<string, string>; resolution: EnvResolution }> {
    const { sql } = this.deps;
    if (!run.runProjectId) {
      const copy = await sql.begin(async (tx) => {
        const [source] = await tx<
          { title: string; language: string; files: Record<string, string>; environmentVersionId: string | null }[]
        >`
          select title, language, files, environment_version_id from lab_projects where id = ${run.projectId}
        `;
        if (!source?.environmentVersionId)
          throw new HttpError(409, "lab_no_environment", "the project runs without a session");
        const [made] = await tx<{ id: string }[]>`
          insert into lab_projects (account_id, title, language, files, environment_version_id)
          values (${run.createdBy}, ${`${source.title} · play-through`.slice(0, 200)}, ${source.language}, ${tx.json(source.files)}, ${source.environmentVersionId})
          returning id
        `;
        await tx`
          insert into lab_project_milestones (project_id, tenant_id, key, position, title, goal, tests, reference)
          select ${made!.id}, null, key, position, title, goal, tests, reference from lab_project_milestones where project_id = ${run.projectId}
        `;
        const milestones = await tx<
          { key: string; title: string }[]
        >`select key, title from lab_project_milestones where project_id = ${run.projectId} order by position`;
        return { id: made!.id, milestones };
      });
      run.runProjectId = copy.id;
      run.milestones = copy.milestones.map((m) => ({
        key: m.key,
        title: m.title,
        passed: null,
        attempts: 0,
        before: null,
        checkId: null,
        checkpointId: null,
        note: null,
      }));
      await sql`update lab_playthroughs set run_project_id = ${copy.id}, milestones = ${sql.json(run.milestones as never)} where id = ${run.id}`;
      await this.note(run, "copied the project to work in");
    }
    const [row] = await sql<
      { id: string; files: Record<string, string>; resolution: EnvResolution; imageStatus: string | null }[]
    >`
      select p.id, p.files, v.resolution, i.status as image_status
      from lab_projects p join lab_environment_versions v on v.id = p.environment_version_id
      left join lab_environment_images i on i.hash = v.resolution->>'hash'
      where p.id = ${run.runProjectId}
    `;
    if (!row) throw new HttpError(404, "not_found", "the run's project is gone");
    if (row.imageStatus !== "ready")
      throw new HttpError(409, "lab_environment_not_ready", "the environment's image is not built yet");
    return row;
  }

  private check(
    project: { id: string; resolution: EnvResolution },
    milestone: MilestoneRow,
  ): Promise<LabMilestoneCheck> {
    return checkMilestone(this.deps, { id: project.id, tenantId: null, resolution: project.resolution }, milestone);
  }

  /** Writes files into the run's project and its session. */
  private async write(project: { id: string }, files: Record<string, string>): Promise<void> {
    const parsed = LabSessionFiles.safeParse(files);
    if (!parsed.success)
      throw new HttpError(
        400,
        "validation_failed",
        `the files don't fit a lab project: ${parsed.error.issues[0]?.message ?? ""}`,
      );
    await this.deps
      .sql`update lab_projects set files = ${this.deps.sql.json(parsed.data)}, revision = revision + 1, updated_at = now() where id = ${project.id}`;
    await this.deps.sessions.push(project.id, parsed.data);
  }

  /** control: fails before the reference solution (else its tests prove nothing), passes after it. */
  private async control(
    run: RunRow,
    project: { id: string; resolution: EnvResolution },
    m: LabPlaythroughMilestone,
    milestone: MilestoneRow,
  ): Promise<boolean> {
    if (!milestone.reference) {
      Object.assign(m, { passed: false, note: "no reference solution" });
      return false;
    }
    const before = await this.check(project, milestone);
    m.before = before.passed ? "passed" : "failed";
    await this.write(project, milestone.reference);
    const after = await this.check(project, milestone);
    Object.assign(m, {
      passed: after.passed,
      attempts: 1,
      checkId: after.id,
      checkpointId: after.checkpointId,
      note: !after.passed
        ? `the reference fails: ${failing(after.results)}`
        : before.passed
          ? "its tests pass without the milestone's work: they prove too little"
          : null,
    });
    await this.note(
      run,
      `${m.key}: ${after.passed ? "reference passes" : "reference fails"}${before.passed ? ", tests already passed before" : ""}`,
    );
    return after.passed;
  }

  /** agent: a model writes the milestone's work from what a learner sees, until its checks pass or its tries are used. */
  private async agent(
    run: RunRow,
    project: { id: string; resolution: EnvResolution },
    m: LabPlaythroughMilestone,
    milestone: MilestoneRow,
  ): Promise<boolean> {
    const all = await this.deps.sql<
      { key: string; title: string; goal: string }[]
    >`select key, title, goal from lab_project_milestones where project_id = ${project.id} order by position`;
    const academy = (
      project.resolution.devcontainer.customizations as {
        academy: { language: string; actions: Record<string, string>; services: { name: string }[] };
      }
    ).academy;
    let last: LabMilestoneCheck | null = null;
    for (let attempt = 1; attempt <= run.attempts; attempt++) {
      await this.ensureGoing(run);
      const [current] = await this.deps.sql<
        { files: Record<string, string> }[]
      >`select files from lab_projects where id = ${project.id}`;
      const answer = await this.ask(run, {
        system:
          "You are a learner working through a project course in an online lab. Each milestone has a goal and checks run in the lab. " +
          "Write the code that reaches the current milestone's goal, building on the project as it is. Answer with whole files (new or changed) and files to delete. " +
          "Keep earlier milestones working. You see the checks' titles and, after a try, what failed; you don't see their expected values.",
        prompt: [
          `Language: ${academy.language}. Services: ${academy.services.map((s) => s.name).join(", ") || "none"}. Buttons: ${Object.entries(
            academy.actions,
          )
            .map(([k, v]) => `${k} = ${v}`)
            .join("; ")}.`,
          `Milestones:\n${all.map((x, i) => `${i + 1}. ${x.title}${x.key === m.key ? " (current)" : ""}: ${x.goal}`).join("\n")}`,
          `Checks of the current milestone:\n${milestone.tests.map((t) => `- ${t.title} (${adapterOf(t)}${t.http ? `: ${t.http.map((h) => `${h.method} ${h.path}`).join(", ")}` : ""}${t.files ? `: ${t.files.map((f) => f.path).join(", ")}` : ""})`).join("\n") || "- none"}`,
          last
            ? `Your last try failed:\n${last.results
                .filter((r) => !r.passed)
                .map((r) => `- ${r.title}: ${r.detail ?? ""}\n${r.output.slice(0, 1500)}`)
                .join("\n")}`
            : "",
          `The project's files:\n${filesText(current!.files)}`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      });
      const next = { ...current!.files };
      for (const f of answer.files) next[f.path.replace(/^\.?\/+/, "")] = f.content;
      for (const path of answer.remove) delete next[path.replace(/^\.?\/+/, "")];
      await this.write(project, next);
      last = await this.check(project, milestone);
      Object.assign(m, {
        attempts: attempt,
        checkId: last.id,
        checkpointId: last.checkpointId,
        passed: last.passed ? true : null,
        note: answer.note || null,
      });
      await this.note(run, `${m.key}, try ${attempt}: ${last.passed ? "passed" : `failed (${failing(last.results)})`}`);
      await this.save(run);
      if (last.passed) return true;
    }
    Object.assign(m, {
      passed: false,
      note: `did not pass in ${run.attempts} tries: ${last ? failing(last.results) : ""}`,
    });
    return false;
  }

  /** One model call within the run's cap, on the platform's usage and the run's cost. */
  private async ask(run: RunRow, req: { system: string; prompt: string }): Promise<z.output<typeof AgentAnswer>> {
    if (!this.deps.pick)
      throw new HttpError(
        409,
        "platform_ai_off",
        "the platform's AI is switched off (Admin console → AI → AI providers)",
      );
    if (Number(run.costEur) >= Number(run.costCapEur)) throw new AtCap();
    const picked = await this.deps.pick("write", []);
    const call: JsonResult<z.output<typeof AgentAnswer>> = await picked.llm.generateJson({
      feature: "lab_playthrough",
      system: req.system,
      prompt: req.prompt,
      sources: [],
      schema: AgentAnswer,
      timeoutMs: CALL_TIMEOUT_MS,
    });
    const cost = await recordPlatformUsage(this.deps.sql, {
      feature: "lab_playthrough",
      purpose: KIT_TASK_PROFILE.write.purpose,
      provider: "platform",
      model: call.model || picked.model,
      inputTokens: call.usage.inputTokens + call.usage.cacheReadTokens + call.usage.cacheWriteTokens,
      outputTokens: call.usage.outputTokens,
      servedBy: call.servedBy,
    });
    run.costEur = String(Number(run.costEur) + cost);
    await this.deps
      .sql`update lab_playthroughs set cost_eur = cost_eur + ${cost}, locked_until = now() + ${LOCK}::interval where id = ${run.id}`;
    return call.value;
  }

  /** A run someone cancelled stops at the next step. */
  private async ensureGoing(run: RunRow): Promise<void> {
    const [row] = await this.deps.sql<
      { status: string }[]
    >`update lab_playthroughs set locked_until = now() + ${LOCK}::interval where id = ${run.id} returning status`;
    if (row?.status !== "running") throw new Cancelled();
  }

  private async save(run: RunRow): Promise<void> {
    await this.deps
      .sql`update lab_playthroughs set milestones = ${this.deps.sql.json(run.milestones as never)} where id = ${run.id}`;
  }

  private async note(run: RunRow, note: string): Promise<void> {
    const entry = { at: new Date().toISOString(), note: note.slice(0, 500) };
    await this.deps.sql`
      update lab_playthroughs set log = case when jsonb_array_length(log) >= 200 then log else log || ${this.deps.sql.json([entry] as never)}::jsonb end where id = ${run.id}
    `;
  }
}

const failing = (results: LabCheckResult[]) =>
  results
    .filter((r) => !r.passed)
    .map((r) => `${r.title}${r.detail ? `: ${r.detail}` : ""}`)
    .join("; ")
    .slice(0, 300);

/** The project's files for the model, the largest cut first when they are too much. */
function filesText(files: Record<string, string>): string {
  let budget = FILES_SHOWN;
  return Object.entries(files)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, text]) => {
      const shown = text.length > budget ? `${text.slice(0, Math.max(0, budget))}\n… (cut)` : text;
      budget -= shown.length;
      return `<file path="${path}">\n${shown}\n</file>`;
    })
    .join("\n");
}
