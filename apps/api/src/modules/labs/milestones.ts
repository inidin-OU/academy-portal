/** The lab milestone routes and the milestone check that the routes and play-through runs share. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  SetLabMilestonesRequest,
  type EnvResolution,
  type KitTest,
  type LabMilestoneCheck,
  type LabMilestoneView,
  type LabProject,
  type LabCheckResult,
} from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import type { LabSessions } from "../../labs/sessions.js";
import type { LabStates } from "../../labs/states.js";
import { runMilestoneTests } from "../../labs/milestone-tests.js";
import { keepMilestoneReads, type CheckRunRecord, type ChecksRead } from "../../labs/workplace-history.js";
import type { SessionGit } from "../../labs/session-git.js";
import { labActor, labCourseTeam, loadProject, view, withActor, type LabActor } from "./projects.js";

/**
 * Milestones of lab projects (ADR 0190): set them (a course's project path, or the owner), check one
 * in the running session with its tests, and go back to the checkpoint a passed check left.
 */

const IdParams = z.object({ id: z.uuid() });
const KeyParams = IdParams.extend({ key: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/) });

/** A milestone as it is stored, with its tests and its reference files. */
export interface MilestoneRow {
  key: string;
  title: string;
  goal: string;
  position: number;
  tests: KitTest[];
  reference: Record<string, string> | null;
}

/** Who checks, for the workplace check history (ADR 0557). */
const runBy = (actor: LabActor): CheckRunRecord["by"] =>
  actor.kind === "user" ? { userId: actor.claims.sub } : { accountId: actor.accountId };

/**
 * Checks a milestone in the project's running session (its files pulled first); when every test
 * passes, the files and the session's data become the milestone's checkpoint. The route and the
 * play-through runs (ADR 0192) both check through here, on the owner connection.
 */
export async function checkMilestone(
  deps: { sql: Sql; sessions: LabSessions; states: LabStates; log: { error(obj: unknown, msg?: string): void } },
  project: { id: string; tenantId: string | null; resolution: EnvResolution; by?: CheckRunRecord["by"] },
  milestone: Pick<MilestoneRow, "key" | "tests">,
): Promise<LabMilestoneCheck> {
  const { sql, sessions, states } = deps;
  const { id } = project;
  const key = milestone.key;
  const session = await sessions.active(id);
  if (session?.status !== "running") throw new HttpError(409, "lab_session_not_running", "start the session first");
  // The session's files are the project's before anything is checked or kept.
  await sessions.pull(session);
  const [current] = await sql<{ files: Record<string, string> }[]>`select files from lab_projects where id = ${id}`;
  const academy = (
    project.resolution.devcontainer.customizations as { academy: { language: string; preview: { port?: number } } }
  ).academy;
  const reads: ChecksRead[] = [];
  const results: LabCheckResult[] = await runMilestoneTests(
    {
      exec: (command, timeoutMs) => sessions.exec(session, command, timeoutMs),
      execArgv: (argv, timeoutMs) => sessions.execArgv(session, argv, timeoutMs),
      tunnel: (port) => sessions.tunnel(session, port),
      files: async () => current!.files,
      actions: session.spec.actions,
      webPort: academy.preview.port ?? null,
      language: academy.language,
      onWorkplace: (read) => reads.push(read),
    },
    milestone.tests,
  );
  // A workplace test's read goes into the learner's check history (ADR 0557).
  await keepMilestoneReads(sql, deps.log, { project, sessionId: session.id, by: project.by ?? null, key }, reads);
  await sessions.touch(session.id);
  const passed = results.every((r) => r.passed);
  let stateId: string | null = null;
  if (passed) {
    // The data too (databases, binary files): what "back to this milestone" brings back.
    const archive = await sessions.stateNow(session).catch((err: unknown) => {
      deps.log.error({ err, session: session.id }, "saving a milestone's data failed");
      return null;
    });
    if (archive) stateId = await states.saveMilestone({ id, tenantId: project.tenantId }, key, archive);
  }
  let replaced: string | null = null;
  const check = (await sql.begin(async (raw) => {
    const tx = raw as unknown as Tx;
    if (project.tenantId) await tx`select set_config('app.tenant_id', ${project.tenantId}, true)`;
    const [row] = await tx<{ id: string; createdAt: Date }[]>`
      insert into lab_milestone_checks (tenant_id, project_id, milestone_key, session_id, passed, results)
      values (${project.tenantId}, ${id}, ${key}, ${session.id}, ${passed}, ${tx.json(results as never)}) returning id, created_at
    `;
    let checkpointId: string | null = null;
    if (passed) {
      const [before] = await tx<
        { stateId: string | null }[]
      >`select state_id from lab_project_checkpoints where project_id = ${id} and milestone_key = ${key}`;
      const [cp] = await tx<{ id: string }[]>`
        insert into lab_project_checkpoints (tenant_id, project_id, milestone_key, check_id, files, state_id)
        values (${project.tenantId}, ${id}, ${key}, ${row!.id}, ${tx.json(current!.files)}, ${stateId})
        on conflict (project_id, milestone_key) do update set check_id = excluded.check_id, files = excluded.files, state_id = excluded.state_id, created_at = now()
        returning id
      `;
      checkpointId = cp!.id;
      replaced = before?.stateId ?? null;
    }
    return { id: row!.id, milestone: key, passed, results, at: row!.createdAt.toISOString(), checkpointId };
  })) as LabMilestoneCheck;
  // The checkpoint before is replaced: its data goes once the new one is in (not inside the transaction, which holds its row).
  if (replaced) await states.drop(replaced);
  return check;
}

/** A project's milestones with their last check and checkpoint, in order. */
const milestonesOf = async (tx: Tx, projectId: string): Promise<LabMilestoneView[]> => {
  const rows = await tx<
    (Omit<MilestoneRow, "reference"> & {
      hasReference: boolean;
      checkedAt: Date | null;
      checkPassed: boolean | null;
      checkpointId: string | null;
      checkpointAt: Date | null;
      stateId: string | null;
      minutes: number | null;
    })[]
  >`
    select m.key, m.title, m.goal, m.position, m.tests, m.minutes, m.reference is not null as has_reference,
      c.created_at as checked_at, c.passed as check_passed, p.id as checkpoint_id, p.created_at as checkpoint_at, p.state_id
    from lab_project_milestones m
    left join lateral (select created_at, passed from lab_milestone_checks where project_id = m.project_id and milestone_key = m.key order by created_at desc limit 1) c on true
    left join lab_project_checkpoints p on p.project_id = m.project_id and p.milestone_key = m.key
    where m.project_id = ${projectId} order by m.position
  `;
  return rows.map((r) => ({
    key: r.key,
    title: r.title,
    goal: r.goal,
    position: r.position,
    tests: r.tests.length,
    minutes: r.minutes,
    reference: r.hasReference,
    lastCheck: r.checkedAt ? { passed: !!r.checkPassed, at: r.checkedAt.toISOString() } : null,
    checkpoint: r.checkpointId
      ? { id: r.checkpointId, at: r.checkpointAt!.toISOString(), withData: !!r.stateId }
      : null,
  }));
};

/** The route options: signed-in accounts. */
function milestoneOptions(app: FastifyInstance) {
  return { authed: { preHandler: [app.authenticateAccount] } };
}

/** What the parts of the milestone routes share: the services and the route options, built once. */
type MilestoneContext = {
  sql: Sql;
  sessions: LabSessions;
  states: LabStates;
  sessionGit: SessionGit | undefined;
} & ReturnType<typeof milestoneOptions>;

/** A lab project's milestones: setting them, checking one, its check history, and going back to its checkpoint. */
export async function labMilestoneRoutes(
  app: FastifyInstance,
  {
    sql,
    sessions,
    states,
    sessionGit,
  }: { sql: Sql; sessions: LabSessions; states: LabStates; sessionGit?: SessionGit },
) {
  const ctx: MilestoneContext = { sql, sessions, states, sessionGit, ...milestoneOptions(app) };
  registerMilestoneList(app, ctx);
  registerMilestoneChecks(app, ctx);
}

/** The project's milestones: reading and replacing them. */
function registerMilestoneList(app: FastifyInstance, { sql, authed }: MilestoneContext) {
  app.get("/v1/lab-projects/:id/milestones", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const actor = await labActor(sql, req.user);
    return withActor(sql, actor, async (tx) => {
      await loadProject(tx, actor, id, false);
      return { milestones: await milestonesOf(tx, id) };
    });
  });

  /** The project's milestones, replacing the ones before; checkpoints of keys that stay are kept. */
  app.put("/v1/lab-projects/:id/milestones", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(SetLabMilestonesRequest, req.body);
    if (new Set(body.milestones.map((m) => m.key)).size !== body.milestones.length)
      throw new HttpError(400, "lab_milestone_keys", "each milestone needs a key of its own");
    const actor = await labActor(sql, req.user);
    return withActor(sql, actor, async (tx) => {
      const project = await loadProject(tx, actor, id, true);
      if (project.role !== "owner") throw notFound("lab project");
      if (!project.row.environmentVersionId)
        throw new HttpError(409, "lab_milestones_need_environment", "milestones are for projects in a lab environment");
      // A course project's milestones come from its course, and with them its learner's lab time (ADR 0215).
      const [course] = await tx<{ courseId: string | null }[]>`select course_id from lab_projects where id = ${id}`;
      if (course?.courseId && !(await labCourseTeam(sql, actor)))
        throw new HttpError(403, "lab_milestones_from_course", "this project's milestones come from its course");
      const keys = body.milestones.map((m) => m.key);
      await tx`delete from lab_project_milestones where project_id = ${id}`;
      await tx`delete from lab_project_checkpoints where project_id = ${id} and milestone_key <> all(${keys})`;
      for (const [position, m] of body.milestones.entries()) {
        await tx`
          insert into lab_project_milestones (project_id, tenant_id, key, position, title, goal, tests, reference, minutes)
          values (${id}, ${project.row.tenantId}, ${m.key}, ${position}, ${m.title}, ${m.goal}, ${tx.json(m.tests as never)}, ${m.reference ? tx.json(m.reference) : null}, ${m.minutes ?? null})
        `;
      }
      return { milestones: await milestonesOf(tx, id) };
    });
  });
}

/** Checking a milestone, its check history, and going back to its checkpoint. */
function registerMilestoneChecks(
  app: FastifyInstance,
  { sql, sessions, states, sessionGit, authed }: MilestoneContext,
) {
  /** Checks a milestone in the running session; a pass keeps the project's files and data as its checkpoint. */
  app.post("/v1/lab-projects/:id/milestones/:key/check", authed, async (req): Promise<{ check: LabMilestoneCheck }> => {
    const { id, key } = KeyParams.parse(req.params);
    const actor = await labActor(sql, req.user);
    const { project, milestone } = await withActor(sql, actor, async (tx) => {
      const project = await loadProject(tx, actor, id, true);
      const [milestone] = await tx<
        MilestoneRow[]
      >`select key, title, goal, position, tests, reference from lab_project_milestones where project_id = ${id} and key = ${key}`;
      if (!milestone) throw notFound("milestone");
      return { project, milestone };
    });
    const check = await checkMilestone(
      { sql, sessions, states, log: req.log },
      { id, tenantId: project.row.tenantId, resolution: project.row.environmentResolution!, by: runBy(actor) },
      milestone,
    );
    // A linked project's passed milestone gets its tag on the last commit, when there is nothing left to commit.
    if (check.passed && project.row.gitRepoId && sessionGit) {
      const session = await sessions.active(id);
      const git = session
        ? await sessionGit.tagMilestone(session, key).catch((err: unknown) => {
            req.log.error({ err, project: id }, "setting a milestone tag failed");
            return null;
          })
        : null;
      if (git) check.git = git;
    }
    return { check };
  });

  app.get(
    "/v1/lab-projects/:id/milestones/:key/checks",
    authed,
    async (req): Promise<{ checks: LabMilestoneCheck[] }> => {
      const { id, key } = KeyParams.parse(req.params);
      const actor = await labActor(sql, req.user);
      return withActor(sql, actor, async (tx) => {
        await loadProject(tx, actor, id, false);
        const rows = await tx<
          { id: string; passed: boolean; results: LabCheckResult[]; createdAt: Date; checkpointId: string | null }[]
        >`
        select c.id, c.passed, c.results, c.created_at, p.id as checkpoint_id from lab_milestone_checks c
        left join lab_project_checkpoints p on p.check_id = c.id
        where c.project_id = ${id} and c.milestone_key = ${key} order by c.created_at desc limit 20
      `;
        return {
          checks: rows.map((r) => ({
            id: r.id,
            milestone: key,
            passed: r.passed,
            results: r.results,
            at: r.createdAt.toISOString(),
            checkpointId: r.checkpointId,
          })),
        };
      });
    },
  );

  /** Back to a milestone: the session stops (its work kept as the latest state first), then the project gets the checkpoint's files and data. */
  app.post("/v1/lab-projects/:id/milestones/:key/restore", authed, async (req): Promise<{ project: LabProject }> => {
    const { id, key } = KeyParams.parse(req.params);
    const actor = await labActor(sql, req.user);
    const { project, checkpoint } = await withActor(sql, actor, async (tx) => {
      const project = await loadProject(tx, actor, id, true);
      const [checkpoint] = await tx<{ files: Record<string, string>; stateId: string | null }[]>`
        select files, state_id from lab_project_checkpoints where project_id = ${id} and milestone_key = ${key}
      `;
      if (!checkpoint) throw notFound("checkpoint");
      return { project, checkpoint };
    });
    const running = await sessions.active(id);
    if (running) await sessions.stop(running, "stopped");
    if (checkpoint.stateId) {
      const archive = await states.read({ id, tenantId: project.row.tenantId }, checkpoint.stateId);
      if (archive) await states.saveLatest({ id, tenantId: project.row.tenantId }, archive);
    }
    const restored = await withActor(sql, actor, async (tx) => {
      await tx`update lab_projects set files = ${tx.json(checkpoint.files)}, revision = revision + 1, updated_at = now() where id = ${id}`;
      return view(tx, await loadProject(tx, actor, id, true));
    });
    return { project: restored };
  });
}
