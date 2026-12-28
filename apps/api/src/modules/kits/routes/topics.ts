/**
 * The topic kit routes for topics themselves and for their blocks and block versions: the list, the cost estimate,
 * creating, changing, archiving and deleting a topic, its competencies, and writing, approving and blocking versions.
 */
import type { FastifyInstance } from "fastify";
import {
  ApproveKitVersionRequest,
  ArchiveKitTopicRequest,
  BlockKitVersionRequest,
  CreateKitTopicRequest,
  CreateKitVersionRequest,
  SaveKitBlockRequest,
  SaveKitCompetenciesRequest,
  UpdateKitTopicRequest,
  UpdateKitVersionRequest,
  type KitBlockView,
  type KitBlockEstimate,
  type KitTopicSummary,
  type KitTopicView,
  type KitVersionView,
} from "@academy/contracts";
import { parseBody } from "../../../errors.js";
import {
  approveVersion,
  blockVersion,
  blockView,
  createTopic,
  createVersion,
  deleteTopic,
  deleteVersion,
  saveBlock,
  saveCompetencies,
  topicSummaries,
  updateTopic,
  updateVersion,
  versionView,
} from "../../../kits/store.js";
import { archiveTopic } from "../../../kits/topic-changes.js";
import { IdParams, KeyParams, type KitRouteContext } from "./context.js";
import { warnIgnored } from "../../../logging/ignored.js";

/** Registers the routes of the area's topics: list, estimate, create, read, change, archive, delete, competencies. */
export function registerKitTopics(app: FastifyInstance, ctx: KitRouteContext) {
  const { deps, side, scope, sql, p, own, topic } = ctx;
  app.get(`${p}`, side.read, async (req): Promise<{ topics: KitTopicSummary[] }> => ({
    topics: await topicSummaries(sql, scope.owner(req)),
  }));

  /**
   * What writing one block costs about now (ADR 0418): shown before a person starts writing; null where it can't
   * be told.
   */
  app.get(`${p}/estimate`, side.read, async (req): Promise<{ estimate: KitBlockEstimate | null }> => ({
    estimate: deps.estimate
      ? await deps
          .estimate(scope.owner(req))
          .catch(
            warnIgnored("kits.block-estimate", "the block estimate can't be counted now: the page shows none", null),
          )
      : null,
  }));

  app.post(`${p}`, side.write, async (req, reply) => {
    const body = parseBody(CreateKitTopicRequest, req.body);
    const id = await createTopic(sql, body, await side.actor(req), scope.owner(req));
    await side.record(req, "kit.topic_created", `kit_topic:${id}`, { key: body.key });
    return reply.code(201).send(await topic(id));
  });

  app.get(`${p}/:id`, side.read, async (req): Promise<{ topic: KitTopicView }> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "topic", id);
    return topic(id);
  });

  app.patch(`${p}/:id`, side.write, async (req): Promise<{ topic: KitTopicView }> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "topic", id);
    const body = parseBody(UpdateKitTopicRequest, req.body);
    await updateTopic(sql, id, body);
    await side.record(req, "kit.topic_changed", `kit_topic:${id}`, { changed: Object.keys(body) });
    return topic(id);
  });

  // Out of the list or back (ADR 0226); deleting takes everything in it, not while the factory works on it.
  app.post(`${p}/:id/archive`, side.write, async (req): Promise<{ topic: KitTopicView }> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "topic", id);
    const { archived } = parseBody(ArchiveKitTopicRequest, req.body);
    await archiveTopic(sql, id, archived);
    await side.record(req, archived ? "kit.topic_archived" : "kit.topic_restored", `kit_topic:${id}`, {});
    return topic(id);
  });

  app.delete(`${p}/:id`, side.write, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    await own(req, "topic", id);
    const gone = await deleteTopic(sql, id);
    await side.record(req, "kit.topic_deleted", `kit_topic:${id}`, gone);
    return reply.code(204).send();
  });

  app.put(`${p}/:id/competencies`, side.write, async (req): Promise<{ topic: KitTopicView }> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "topic", id);
    const { competencies } = parseBody(SaveKitCompetenciesRequest, req.body);
    await saveCompetencies(sql, id, competencies);
    await side.record(req, "kit.competencies_saved", `kit_topic:${id}`, { count: competencies.length });
    return topic(id);
  });
}

/** Registers the routes of a topic's blocks and their versions: save, read, write, change, approve and block. */
export function registerKitBlocks(app: FastifyInstance, ctx: KitRouteContext) {
  const { side, sql, p, own } = ctx;
  // ── Blocks and their versions ──

  app.put(`${p}/:id/blocks/:key`, side.write, async (req): Promise<{ block: KitBlockView }> => {
    const { id, key } = KeyParams.parse(req.params);
    await own(req, "topic", id);
    await saveBlock(sql, id, key, parseBody(SaveKitBlockRequest, req.body));
    await side.record(req, "kit.block_saved", `kit_topic:${id}`, { block: key });
    return { block: await blockView(sql, id, key) };
  });

  app.get(`${p}/:id/blocks/:key`, side.read, async (req): Promise<{ block: KitBlockView }> => {
    const { id, key } = KeyParams.parse(req.params);
    await own(req, "topic", id);
    return { block: await blockView(sql, id, key) };
  });

  app.post(`${p}/:id/blocks/:key/versions`, side.write, async (req, reply) => {
    const { id, key } = KeyParams.parse(req.params);
    await own(req, "topic", id);
    const body = parseBody(CreateKitVersionRequest, req.body);
    const versionId = await createVersion(sql, id, key, body, await side.actor(req));
    await side.record(req, "kit.version_created", `kit_version:${versionId}`, { block: key, variant: body.variant });
    return reply.code(201).send({ version: await versionView(sql, versionId) });
  });

  app.get(`${p}/versions/:id`, side.read, async (req): Promise<{ version: KitVersionView }> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "version", id);
    return { version: await versionView(sql, id) };
  });

  app.put(`${p}/versions/:id`, side.write, async (req): Promise<{ version: KitVersionView }> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "version", id);
    await updateVersion(sql, id, parseBody(UpdateKitVersionRequest, req.body));
    await side.record(req, "kit.version_changed", `kit_version:${id}`, {});
    return { version: await versionView(sql, id) };
  });

  app.delete(`${p}/versions/:id`, side.write, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    await own(req, "version", id);
    await deleteVersion(sql, id);
    await side.record(req, "kit.version_deleted", `kit_version:${id}`, {});
    return reply.code(204).send();
  });

  app.post(`${p}/versions/:id/approve`, side.review, async (req): Promise<{ version: KitVersionView }> => {
    const { id } = IdParams.parse(req.params);
    await own(req, "version", id);
    const { acceptThinner } = parseBody(ApproveKitVersionRequest, req.body ?? {});
    await approveVersion(sql, id, await side.actor(req), acceptThinner);
    await side.record(req, "kit.version_approved", `kit_version:${id}`, acceptThinner ? { acceptThinner } : {});
    return { version: await versionView(sql, id) };
  });

  app.post(
    `${p}/versions/:id/block`,
    side.review,
    async (req): Promise<{ version: KitVersionView; compositions: string[] }> => {
      const { id } = IdParams.parse(req.params);
      await own(req, "version", id);
      const { reason } = parseBody(BlockKitVersionRequest, req.body);
      const { compositions } = await blockVersion(sql, id, reason, await side.actor(req));
      await side.record(req, "kit.version_blocked", `kit_version:${id}`, { compositions: compositions.length });
      return { version: await versionView(sql, id), compositions };
    },
  );
}
