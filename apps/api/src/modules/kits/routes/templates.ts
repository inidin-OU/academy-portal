/**
 * The topic kit routes for module and project templates: saving and deleting modules, saving, reading and approving
 * projects, starting a path, and pinning a project's composition, also in another language.
 */
import type { FastifyInstance } from "fastify";
import {
  ComposeKitCourseRequest,
  SaveKitModuleRequest,
  SaveKitProjectRequest,
  StartKitPathRequest,
  type KitCompositionView,
  type KitProjectView,
  type KitTopicView,
} from "@academy/contracts";
import { HttpError, parseBody } from "../../../errors.js";
import { composeCourse, compositionView, projectView, saveModule, saveProject } from "../../../kits/store.js";
import { approveProject, deleteModule } from "../../../kits/topic-changes.js";
import { kitJob, startKitPath } from "../../../kits/factory.js";
import { composeInLanguage } from "../../../kits/translate.js";
import { IdParams, KeyParams, type KitRouteContext } from "./context.js";

/** Registers the routes of a topic's module templates and project templates: save, delete, read and approve. */
export function registerKitTemplates(app: FastifyInstance, ctx: KitRouteContext) {
  const { side, sql, p, own, topic } = ctx;
  // ── Module templates ──

  app.put(`${p}/:id/modules/:key`, side.write, async (req): Promise<{ topic: KitTopicView }> => {
    const { id, key } = KeyParams.parse(req.params);
    await own(req, "topic", id);
    await saveModule(sql, id, key, parseBody(SaveKitModuleRequest, req.body));
    await side.record(req, "kit.module_saved", `kit_topic:${id}`, { module: key });
    return topic(id);
  });

  app.delete(`${p}/:id/modules/:key`, side.write, async (req): Promise<{ topic: KitTopicView }> => {
    const { id, key } = KeyParams.parse(req.params);
    await own(req, "topic", id);
    await deleteModule(sql, id, key);
    await side.record(req, "kit.module_deleted", `kit_topic:${id}`, { module: key });
    return topic(id);
  });

  // ── Project templates and their compositions ──

  app.put(`${p}/:id/projects/:key`, side.write, async (req): Promise<{ project: KitProjectView }> => {
    const { id, key } = KeyParams.parse(req.params);
    await own(req, "topic", id);
    await saveProject(sql, id, key, parseBody(SaveKitProjectRequest, req.body));
    await side.record(req, "kit.project_saved", `kit_topic:${id}`, { project: key });
    return { project: await projectView(sql, id, key) };
  });

  app.get(`${p}/:id/projects/:key`, side.read, async (req): Promise<{ project: KitProjectView }> => {
    const { id, key } = KeyParams.parse(req.params);
    await own(req, "topic", id);
    return { project: await projectView(sql, id, key) };
  });

  app.post(`${p}/:id/projects/:key/approve`, side.review, async (req): Promise<{ project: KitProjectView }> => {
    const { id, key } = KeyParams.parse(req.params);
    await own(req, "topic", id);
    await approveProject(sql, id, key, await side.actor(req));
    await side.record(req, "kit.project_approved", `kit_topic:${id}`, { project: key });
    return { project: await projectView(sql, id, key) };
  });
}

/** Registers the routes that start a path, refuse an organisation's own environment, and pin compositions. */
export function registerKitCompositions(app: FastifyInstance, ctx: KitRouteContext) {
  const { side, sql, p, own } = ctx;
  app.post(`${p}/:id/paths`, side.write, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    await own(req, "topic", id);
    const body = parseBody(StartKitPathRequest, req.body);
    const jobId = await startKitPath(sql, id, body, await side.actor(req));
    await side.record(req, "kit.path_started", `kit_job:${jobId}`, {
      project: body.projectKey,
      costCap: body.costCap,
      stepwise: body.stepwise,
    });
    return reply.code(201).send({ job: await kitJob(sql, jobId) });
  });

  app.post(
    `${p}/:id/environment-from-design`,
    side.write,
    async (req): Promise<{ topic: KitTopicView; created: boolean }> => {
      const { id } = IdParams.parse(req.params);
      await own(req, "topic", id);
      // The lab's environments are the platform's: an organisation's topic uses the code lab as it is (ADR 0245).
      throw new HttpError(
        409,
        "kit_org_environment",
        "an organisation's topic uses the code lab's environments as they are",
      );
    },
  );

  app.post(`${p}/:id/projects/:key/compositions`, side.write, async (req, reply) => {
    const { id, key } = KeyParams.parse(req.params);
    await own(req, "topic", id);
    const { items, language, translate, costCap } = parseBody(ComposeKitCourseRequest, req.body);
    // In a language the topic isn't translated into yet: a translation job first, which composes it (ADR 0248).
    const made =
      translate && language
        ? await composeInLanguage(sql, id, { projectKey: key, items, language, by: await side.actor(req), costCap })
        : { compositionId: await composeCourse(sql, id, { key, items, by: await side.actor(req), language }) };
    if ("jobId" in made) {
      await side.record(req, "kit.translation_started", `kit_topic:${id}`, {
        jobId: made.jobId,
        language,
        costCap,
        compose: key,
      });
      return reply.code(202).send({ job: await kitJob(sql, made.jobId) });
    }
    await side.record(req, "kit.composition_pinned", `kit_composition:${made.compositionId}`, {
      project: key,
      items: items.length,
      language: language ?? null,
    });
    return reply.code(201).send({ composition: await compositionView(sql, made.compositionId) });
  });

  app.get(`${p}/compositions/:id`, side.read, async (req): Promise<{ composition: KitCompositionView }> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "composition", id);
    return { composition: await compositionView(sql, id) };
  });
}
