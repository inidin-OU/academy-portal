import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  CreateLabRunRequest,
  LabContent,
  type LabHttpRequest,
  type LabLanguage,
  type LabRuntime,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import type { Claims } from "../../auth/plugin.js";
import type { Config } from "../../config.js";
import { toLabRun, type LabRunRow } from "../../labs/runner.js";
import type { Sandbox } from "../../labs/sandbox.js";
import { externalLearnersNow } from "../../labs/nodes.js";
import { studyable } from "../learning/routes.js";

const IdParams = z.object({ id: z.uuid() });

/** What a run may use: the sandbox's languages and the limits per person. */
export interface LabGate {
  limits: Config["labs"];
  /** Whether free learners may run code now (ADR 0215): with the console's lab policy auto once a remote node is up. */
  externalLearners: boolean;
  /** Languages the sandbox runs right now, asked before the transaction. */
  languages: LabLanguage[];
}

export const labGate = async (config: Config, sandbox: Sandbox, sql: Sql): Promise<LabGate> => ({
  limits: config.labs,
  languages: await sandbox.languages(),
  externalLearners: await externalLearnersNow(sql, config.labs.externalLearners),
});

/** Queues a sandbox run, keeping each user to a few runs in flight and a number a day. */
export async function enqueueRun(
  tx: Tx,
  user: Claims,
  gate: LabGate,
  run: {
    learningObjectId?: string;
    docId?: string;
    projectId?: string;
    taskId?: string;
    mode: "run" | "submit";
    language: LabLanguage;
    code: string;
    stdin?: string;
    /** Pages to request from the project's web server instead of running the program (PHP projects). */
    http?: LabHttpRequest[];
    /** A project's other files and the program's own file name. */
    files?: Record<string, string>;
    entry?: string;
    /** A terminal session: counted like a run, but not queued (it runs while its socket is open). */
    terminal?: boolean;
  },
): Promise<LabRunRow> {
  if (!gate.languages.includes(run.language))
    throw new HttpError(
      400,
      "lab_language_unavailable",
      `no lab node runs ${run.language} code yet: its image goes on a node under Admin console → Lab → Images`,
    );
  // Free learners from the public catalogue: only once code runs on a server apart from the platform's (ADR 0102).
  if (!gate.externalLearners) {
    const [me] = await tx<{ external: boolean }[]>`select external from users where id = ${user.sub}`;
    if (me?.external)
      throw new HttpError(403, "lab_external_learners", "running code isn't available for free learners yet");
  }
  // Serialise this user's enqueues so the in-flight check cannot be raced.
  await tx`select pg_advisory_xact_lock(hashtext('lab-runs:' || ${user.sub}))`;
  const [count] = await tx<{ active: number; today: number }[]>`
    select count(*) filter (where status in ('queued', 'running'))::int as active,
           count(*) filter (where created_at > now() - interval '24 hours')::int as today
    from lab_runs where user_id = ${user.sub} and (status in ('queued', 'running') or created_at > now() - interval '24 hours')
  `;
  if (count!.today >= gate.limits.dailyRunsPerUser)
    throw new HttpError(429, "lab_daily_limit", "you have run code often today; try again tomorrow");
  if (count!.active >= gate.limits.maxActivePerUser)
    throw new HttpError(429, "too_many_runs", "wait for your running code to finish");
  const [row] = await tx<LabRunRow[]>`
    insert into lab_runs (tenant_id, user_id, learning_object_id, doc_id, project_id, task_id, mode, language, code, stdin, http, files, entry, status, started_at)
    values (${user.tid}, ${user.sub}, ${run.learningObjectId ?? null}, ${run.docId ?? null}, ${run.projectId ?? null}, ${run.taskId ?? null}, ${run.mode},
      ${run.language}, ${run.code}, ${run.stdin ?? null}, ${run.http ? tx.json(run.http) : null}, ${run.files ? tx.json(run.files) : null}, ${run.entry ?? null},
      ${run.terminal ? "done" : "queued"}, ${run.terminal ? new Date() : null})
    returning *
  `;
  return row!;
}

export async function labRoutes(
  app: FastifyInstance,
  { sql, config, sandbox, onQueued }: { sql: Sql; config: Config; sandbox: Sandbox; onQueued: () => void },
) {
  const authed = { preHandler: [app.authenticate] };

  /** What this server's sandbox can run, for authors choosing a language and learners about to run. */
  app.get("/v1/labs/runtime", authed, async (): Promise<LabRuntime> => ({
    languages: await sandbox.languages(),
    externalLearners: await externalLearnersNow(sql, config.labs.externalLearners),
  }));

  app.post("/v1/learning-objects/:id/lab-runs", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CreateLabRunRequest, req.body);
    const user = req.user;
    const gate = await labGate(config, sandbox, sql);
    const run = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const ctx = await studyable(tx, user, id);
      const lab = ctx.learningObject.type === "lab" ? LabContent.safeParse(ctx.learningObject.content).data : undefined;
      if (!lab) throw new HttpError(400, "not_lab", "this learning object is not a lab");
      return enqueueRun(tx, user, gate, {
        learningObjectId: id,
        mode: body.mode,
        language: lab.language,
        code: body.code,
        stdin: body.stdin,
      });
    });
    onQueued();
    return reply.status(202).send({ run: toLabRun(run) });
  });

  app.get("/v1/learning-objects/:id/lab-runs", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const rows = await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) => tx<LabRunRow[]>`
      select * from lab_runs where learning_object_id = ${id} and user_id = ${user.sub} order by created_at desc limit 10
    `,
    );
    return { runs: rows.map(toLabRun) };
  });

  app.get("/v1/lab-runs/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const [row] = await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) => tx<LabRunRow[]>`
      select r.* from lab_runs r
      where r.id = ${id} and (r.user_id = ${user.sub}
        -- Runs of a shared code doc are visible to everyone in its hub.
        or exists (select 1 from collab_docs d join hub_members m on m.hub_id = d.hub_id
                   where d.id = r.doc_id and m.user_id = ${user.sub}))
    `,
    );
    if (!row) throw notFound("lab run");
    return { run: toLabRun(row) };
  });
}
