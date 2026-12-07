/**
 * Running code on the platform's server: a project's program and a Creative Space code tile's files.
 * Every run passes the lab gate and is queued with `enqueueRun`; free learners don't run code here yet.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { RunLabFilesRequest, RunLabProjectRequest } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import type { Claims } from "../../../auth/plugin.js";
import { toLabRun, type LabRunRow } from "../../../labs/runner.js";
import { creativeActor, withCreative } from "../../creative/access.js";
import { loadArtifact } from "../../creative/artifact-access.js";
import { enqueueRun, labGate } from "../routes.js";
import type { LabProjectContext } from "./context.js";
import { IdParams, loadProject, programOf } from "./shared.js";

const ArtifactParams = z.object({ id: z.uuid(), artifactId: z.uuid() });
const RunParams = ArtifactParams.extend({ runId: z.uuid() });

/** A project's runs: starting one and the person's last ten. */
export function registerProjectRuns(app: FastifyInstance, ctx: LabProjectContext): void {
  const { sql, config, sandbox, onQueued, authed, actorOf } = ctx;
  app.post("/v1/lab-projects/:id/runs", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(RunLabProjectRequest, req.body);
    const actor = await actorOf(req.user);
    // Free learners don't run code on the platform's server yet (ADR 0102); web pages need no server.
    if (actor.kind === "account")
      throw new HttpError(403, "lab_external_learners", "running code isn't available for free learners yet");
    const user = actor.claims;
    const gate = await labGate(config, sandbox, sql);
    const run = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const project = (await loadProject(tx, actor, id, true)).row;
      const program = programOf(project.language, project.files);
      if (body.http && project.language !== "php")
        throw new HttpError(400, "lab_http_php_only", "only PHP projects have a web server");
      return enqueueRun(tx, user, gate, {
        ...program,
        projectId: id,
        taskId: project.taskId ?? undefined,
        mode: "run",
        stdin: body.stdin,
        http: body.http,
      });
    });
    onQueued();
    return reply.status(202).send({ run: toLabRun(run) });
  });

  app.get("/v1/lab-projects/:id/runs", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const actor = await actorOf(req.user);
    if (actor.kind === "account") return { runs: [] };
    const user = actor.claims;
    const rows = await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) => tx<LabRunRow[]>`
      select * from lab_runs where project_id = ${id} and user_id = ${user.sub} and mode = 'run' order by created_at desc limit 10
    `,
    );
    return { runs: rows.map(toLabRun) };
  });
}

/** A Creative Space code tile's runs, under the canvas's routes and with its sign-in. */
export function registerCodeTileRuns(app: FastifyInstance, ctx: LabProjectContext): void {
  const { sql, config, sandbox, onQueued, authed } = ctx;
  /**
   * Runs the code of a Creative Space code tile. The tile's files live on the canvas, so whoever may
   * see the canvas may run them, as themselves and within their own limits.
   */
  app.post("/v1/creative/spaces/:id/artifacts/:artifactId/lab-runs", authed, async (req, reply) => {
    const { id, artifactId } = ArtifactParams.parse(req.params);
    const body = parseBody(RunLabFilesRequest, req.body);
    const actor = await creativeActor(sql, req.user);
    await withCreative(sql, actor, async (tx) => {
      const canvas = await loadArtifact(tx, id, artifactId);
      if (canvas.kind !== "whiteboard") throw notFound("creative board");
    });
    // People without an organisation (free learners) don't run code on the platform's server yet (ADR 0102).
    if (!actor.userId || !actor.tenantId)
      throw new HttpError(403, "lab_external_learners", "running code isn't available for free learners yet");
    const runner: Claims = { ...req.user, sub: actor.userId, tid: actor.tenantId };
    const gate = await labGate(config, sandbox, sql);
    const run = await withTenant(sql, { tenantId: actor.tenantId }, (tx) =>
      enqueueRun(tx, runner, gate, { ...programOf(body.language, body.files), mode: "run", stdin: body.stdin }),
    );
    onQueued();
    return reply.status(202).send({ run: toLabRun(run) });
  });

  /** A code tile asks for its run's result with the same sign-in the canvas uses. */
  app.get("/v1/creative/spaces/:id/artifacts/:artifactId/lab-runs/:runId", authed, async (req) => {
    const { runId } = RunParams.parse(req.params);
    const actor = await creativeActor(sql, req.user);
    if (!actor.userId || !actor.tenantId) throw notFound("lab run");
    const [row] = await withTenant(
      sql,
      { tenantId: actor.tenantId },
      (tx) => tx<LabRunRow[]>`
      select * from lab_runs where id = ${runId} and user_id = ${actor.userId}
    `,
    );
    if (!row) throw notFound("lab run");
    return { run: toLabRun(row) };
  });
}
