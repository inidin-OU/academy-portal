/**
 * The topic kit routes for sources, translations and the course: the source register, given sources, the source
 * agent, a topic's languages, withdrawing a source, retrying and cancelling a job, and a draft course from the kit.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  AddKitGivenSourceRequest,
  ApproveKitSourceRequest,
  RetryKitJobRequest,
  StartKitScoutRequest,
  StartKitTranslationRequest,
  type KitJobView,
  type KitTopicSourcesView,
  type KitTranslationsView,
} from "@academy/contracts";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { cancelKitJob, kitJob, retryKitJob } from "../../../kits/factory.js";
import { addGivenSource, removeGivenSource } from "../../../kits/given.js";
import { approveSource, startKitScout, topicSources, withdrawSource } from "../../../kits/sources.js";
import { courseFromKit } from "../../../kits/course.js";
import { orgHasDeepL, startKitTranslation, translationsView } from "../../../kits/translate.js";
import { IdParams, type KitRouteContext } from "./context.js";

/** Registers the source register's routes (ADR 0228, 0230, 0231): read, approve, give, remove, and scout. */
export function registerKitSources(app: FastifyInstance, ctx: KitRouteContext) {
  const { side, scope, sql, p, own } = ctx;
  // The source register and the module catalogue (ADR 0228): what a topic's sources are, who let them in, and what
  // its approved blocks rest on.
  app.get(`${p}/:id/sources`, side.read, async (req): Promise<KitTopicSourcesView> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "topic", id);
    return topicSources(sql, id);
  });

  // A person lets a source in and answers for it: no check, the person's confirmation and words are kept.
  app.post(`${p}/sources`, side.write, async (req) => {
    const body = parseBody(ApproveKitSourceRequest, req.body);
    const id = await approveSource(
      sql,
      { url: body.url, title: body.title ?? null },
      { kind: "person", account: await side.actor(req), basis: body.basis },
      scope.owner(req),
    );
    if (!id) throw new HttpError(400, "kit_source_address", "only http and https addresses");
    await side.record(req, "kit.source_approved", `kit_source:${id}`, { url: body.url, basis: body.basis });
    return { id };
  });

  // A source a person gives the topic to build the course from (ADR 0230): let in on their word, no check.
  app.post(`${p}/:id/given`, side.write, async (req): Promise<KitTopicSourcesView> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "topic", id);
    const body = parseBody(AddKitGivenSourceRequest, req.body);
    const sourceId = await addGivenSource(sql, id, body, await side.actor(req)).catch(() => null);
    if (!sourceId) throw new HttpError(400, "kit_source_address", "only http and https addresses");
    await side.record(req, "kit.source_given", `kit_topic:${id}`, {
      url: body.url,
      scope: body.scope,
      basis: body.basis,
      sourceId,
    });
    return topicSources(sql, id);
  });

  app.delete(`${p}/:id/given/:sourceId`, side.write, async (req): Promise<KitTopicSourcesView> => {
    const { id, sourceId } = z.object({ id: z.uuid(), sourceId: z.uuid() }).parse(req.params);
    await own(req, "topic", id);
    if (!(await removeGivenSource(sql, id, sourceId))) throw notFound("given source");
    await side.record(req, "kit.source_given_removed", `kit_topic:${id}`, { sourceId });
    return topicSources(sql, id);
  });

  // The source agent scouts the topic now (ADR 0231).
  app.post(`${p}/:id/scout`, side.write, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    await own(req, "topic", id);
    const body = parseBody(StartKitScoutRequest, req.body ?? {});
    const jobId = await startKitScout(sql, id, body.costCap, await side.actor(req));
    await side.record(req, "kit.scout_started", `kit_topic:${id}`, { jobId, costCap: body.costCap });
    return reply.code(201).send({ job: await kitJob(sql, jobId) });
  });
}

/**
 * Registers a topic's translations (ADR 0241), withdrawing a source, retrying a job, a draft course from the kit
 * (ADR 0246) and cancelling a job.
 */
export function registerKitTranslationsAndCourse(app: FastifyInstance, ctx: KitRouteContext) {
  const { deps, side, scope, sql, p, own } = ctx;
  // A topic in other languages (ADR 0241): where each language stands, and a translation job for one.
  // An organisation's topic is translated with its own DeepL account (ADR 0266).
  const translations = async (req: FastifyRequest, id: string) => {
    return translationsView(sql, id, await orgHasDeepL(sql, scope.owner(req)));
  };
  app.get(`${p}/:id/translations`, side.read, async (req): Promise<KitTranslationsView> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "topic", id);
    return translations(req, id);
  });

  app.post(`${p}/:id/translations`, side.write, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    await own(req, "topic", id);
    // An organisation's topic on its own DeepL account; without one, refused (ADR 0266).
    const body = parseBody(StartKitTranslationRequest, req.body ?? {});
    const jobId = await startKitTranslation(sql, id, body, await side.actor(req));
    await side.record(req, "kit.translation_started", `kit_topic:${id}`, {
      jobId,
      language: body.language,
      costCap: body.costCap,
    });
    return reply.code(201).send({ job: await kitJob(sql, jobId) });
  });

  app.post(`${p}/sources/:id/withdraw`, side.write, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    await own(req, "source", id);
    const row = await withdrawSource(sql, id);
    if (!row) throw notFound("source");
    await side.record(req, "kit.source_withdrawn", `kit_source:${id}`, row);
    return reply.code(204).send();
  });

  app.post(`${p}/jobs/:id/retry`, side.write, async (req): Promise<{ job: KitJobView }> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "job", id);
    const { stage } = parseBody(RetryKitJobRequest, req.body ?? {});
    const done = await retryKitJob(sql, id, stage);
    await side.record(req, "kit.job_retried", `kit_job:${id}`, { stage: done.stage });
    return { job: await kitJob(sql, id) };
  });

  // A draft course from the topic's approved blocks, in the owner's catalogue (ADR 0246).
  app.post(`${p}/:id/course`, side.write, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    await own(req, "topic", id);
    const made = await courseFromKit(
      sql,
      id,
      await scope.courseOwner(req),
      deps.pictures ? { pictures: deps.pictures } : {},
    );
    await side.record(req, "kit.course_made", `kit_topic:${id}`, {
      courseId: made.courseId,
      lessons: made.lessons,
      skipped: made.skipped,
    });
    return reply.code(201).send(made);
  });

  app.post(`${p}/jobs/:id/cancel`, side.write, async (req): Promise<{ job: KitJobView }> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "job", id);
    await cancelKitJob(sql, id);
    await side.record(req, "kit.job_cancelled", `kit_job:${id}`, {});
    return { job: await kitJob(sql, id) };
  });
}
