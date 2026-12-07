/**
 * The topic kit routes for the block factory and course planning: starting, listing, resuming, approving and
 * returning jobs, planning a course and reading a topic's research.
 */
import type { FastifyInstance } from "fastify";
import {
  ResumeKitJobRequest,
  ReturnKitStepRequest,
  StartKitJobRequest,
  StartKitJobsRequest,
  StartKitPlanRequest,
  type KitJobView,
  type KitResearchView,
} from "@academy/contracts";
import { parseBody } from "../../../errors.js";
import {
  approveKitStep,
  kitJob,
  kitJobs,
  resumeKitJob,
  returnKitStep,
  startKitJob,
  startKitJobs,
  startKitPlan,
} from "../../../kits/factory.js";
import { topicResearch } from "../../../kits/research.js";
import { IdParams, KeyParams, resumeInPerson, type KitRouteContext } from "./context.js";

/** Registers the block factory's routes (ADR 0181): start one or many jobs, list and read them, resume at the cap. */
export function registerKitFactory(app: FastifyInstance, ctx: KitRouteContext) {
  const { side, sql, p, own } = ctx;
  // ── The block factory (ADR 0181) ──

  app.post(`${p}/:id/blocks/:key/jobs`, side.write, async (req, reply) => {
    const { id, key } = KeyParams.parse(req.params);
    await own(req, "topic", id);
    const body = parseBody(StartKitJobRequest, req.body);
    const jobId = await startKitJob(sql, id, key, body, await side.actor(req));
    await side.record(req, "kit.job_started", `kit_job:${jobId}`, {
      block: key,
      kind: body.kind,
      costCap: body.costCap,
      sources: body.sourceUrls.length,
    });
    return reply.code(201).send({ job: await kitJob(sql, jobId) });
  });

  app.post(`${p}/:id/jobs`, side.write, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    await own(req, "topic", id);
    const body = parseBody(StartKitJobsRequest, req.body);
    const done = await startKitJobs(sql, id, body, await side.actor(req));
    await side.record(req, "kit.jobs_started", `kit_topic:${id}`, {
      kind: body.kind,
      blocks: done.started.length,
      costCap: body.costCap,
    });
    return reply.code(201).send(done);
  });

  app.get(`${p}/:id/jobs`, side.read, async (req): Promise<{ jobs: KitJobView[] }> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "topic", id);
    return { jobs: await kitJobs(sql, id) };
  });

  app.get(`${p}/jobs/:id`, side.read, async (req): Promise<{ job: KitJobView }> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "job", id);
    return { job: await kitJob(sql, id) };
  });

  // At its cost cap a run waits for a person (course cost caps): going on with a higher cap is theirs, signed in,
  // never an agent's or an access token's, also on the REST API (ADR 0530).
  app.post(`${p}/jobs/:id/resume`, side.write, async (req): Promise<{ job: KitJobView }> => {
    const { id } = resumeInPerson(req);
    await own(req, "job", id);
    const { costCap } = parseBody(ResumeKitJobRequest, req.body);
    await resumeKitJob(sql, id, costCap);
    await side.record(req, "kit.job_resumed", `kit_job:${id}`, { costCap });
    return { job: await kitJob(sql, id) };
  });
}

/** Registers course planning, step mode and research (ADR 0185): plan, approve or return a step, read research. */
export function registerKitPlanning(app: FastifyInstance, ctx: KitRouteContext) {
  const { side, sql, p, own } = ctx;
  // ── Course planning, step mode and research (ADR 0185) ──

  app.post(`${p}/:id/plan`, side.write, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    await own(req, "topic", id);
    const body = parseBody(StartKitPlanRequest, req.body);
    const jobId = await startKitPlan(sql, id, body, await side.actor(req));
    await side.record(req, "kit.plan_started", `kit_job:${jobId}`, {
      hours: body.hours,
      targetLevel: body.targetLevel,
      stepwise: body.stepwise,
      costCap: body.costCap,
    });
    return reply.code(201).send({ job: await kitJob(sql, jobId) });
  });

  app.post(`${p}/jobs/:id/approve`, side.write, async (req): Promise<{ job: KitJobView }> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "job", id);
    await approveKitStep(sql, id);
    await side.record(req, "kit.step_approved", `kit_job:${id}`, {});
    return { job: await kitJob(sql, id) };
  });

  app.post(`${p}/jobs/:id/return`, side.write, async (req): Promise<{ job: KitJobView }> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "job", id);
    const { feedback } = parseBody(ReturnKitStepRequest, req.body);
    await returnKitStep(sql, id, feedback);
    await side.record(req, "kit.step_returned", `kit_job:${id}`, {});
    return { job: await kitJob(sql, id) };
  });

  app.get(`${p}/:id/research`, side.read, async (req): Promise<{ research: KitResearchView[] }> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "topic", id);
    return { research: await topicResearch(sql, id) };
  });
}
