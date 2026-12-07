import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { sessionScope } from "../../auth/plugin.js";
import { z } from "zod";
import {
  CreateEvidenceRequest,
  ReviewEvidenceRequest,
  CreditEvidenceRequest,
  ImportEvidenceRequest,
  EvidenceStatus,
} from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { parseBody } from "../../errors.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { ObjectStore } from "../../storage/store.js";
import {
  evidenceActor,
  evidenceList,
  evidenceOptions,
  evidenceDetail,
  createEvidence,
  reviewEvidence,
  creditEvidence,
  importEvidence,
  evidenceFile,
  proofKey,
} from "./external-evidence.js";

const Id = z.object({ id: z.uuid() });
const Filters = z.object({
  userId: z.uuid().optional(),
  status: EvidenceStatus.optional(),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
export async function externalEvidenceRoutes(
  app: FastifyInstance,
  deps: { sql: Sql; keyring: Keyring; store: ObjectStore },
) {
  const signedIn = { preHandler: [app.authenticate] };
  const context = (user: { tid: string; sub: string }) => ({ tenantId: user.tid, userId: user.sub });
  app.addHook("onSend", async (_req, reply) => {
    reply.header("cache-control", "no-store");
  });
  app.get("/v1/external-trainings/options", signedIn, async (req) =>
    withTenant(deps.sql, context(req.user), async (tx) =>
      evidenceOptions(tx, await evidenceActor(tx, req.user.sub, await sessionScope(req))),
    ),
  );
  app.get("/v1/external-trainings", signedIn, async (req) => {
    const filter = Filters.parse(req.query);
    return withTenant(deps.sql, context(req.user), async (tx) =>
      evidenceList(tx, await evidenceActor(tx, req.user.sub, await sessionScope(req)), filter),
    );
  });
  app.get("/v1/external-trainings/:id", signedIn, async (req) => {
    const { id } = Id.parse(req.params);
    return withTenant(deps.sql, context(req.user), async (tx) =>
      evidenceDetail(tx, await evidenceActor(tx, req.user.sub, await sessionScope(req)), id),
    );
  });
  app.post("/v1/external-trainings", { ...signedIn, bodyLimit: 15 * 1024 * 1024 }, async (req, reply) => {
    const body = parseBody(CreateEvidenceRequest, req.body);
    const id = randomUUID();
    try {
      const result = await withTenant(deps.sql, context(req.user), async (tx) => {
        const actor = await evidenceActor(tx, req.user.sub, await sessionScope(req));
        // The learning app hands in the person's own evidence only, as a learner (ADR 0344): an administrator's direct entry stays in the portal.
        return createEvidence(
          tx,
          req.user.app ? { ...actor, admin: false, managed: [], asLearner: true } : actor,
          body,
          deps,
          id,
        );
      });
      return reply.code(201).send(result);
    } catch (error) {
      // Only this attempt's random object key, including failed writes/rolled-back approvals.
      await deps.store
        .deletePrefix(proofKey(req.user.tid, body.userId ?? req.user.sub, id))
        .catch((cleanup) => req.log.warn({ err: cleanup }, "proof cleanup failed"));
      throw error;
    }
  });
  app.post("/v1/external-trainings/:id/review", signedIn, async (req) => {
    const { id } = Id.parse(req.params),
      body = parseBody(ReviewEvidenceRequest, req.body);
    return withTenant(deps.sql, context(req.user), async (tx) =>
      reviewEvidence(tx, await evidenceActor(tx, req.user.sub, await sessionScope(req)), id, body),
    );
  });
  app.post("/v1/external-trainings/:id/credit", signedIn, async (req) => {
    const { id } = Id.parse(req.params),
      { recordId } = parseBody(CreditEvidenceRequest, req.body);
    return withTenant(deps.sql, context(req.user), async (tx) =>
      creditEvidence(tx, await evidenceActor(tx, req.user.sub, await sessionScope(req)), id, recordId),
    );
  });
  app.post("/v1/external-trainings/import", signedIn, async (req) => {
    const body = parseBody(ImportEvidenceRequest, req.body);
    return withTenant(deps.sql, context(req.user), async (tx) =>
      importEvidence(tx, await evidenceActor(tx, req.user.sub, await sessionScope(req)), body),
    );
  });
  app.get("/v1/external-trainings/:id/file", signedIn, async (req, reply) => {
    const { id } = Id.parse(req.params);
    const file = await withTenant(deps.sql, context(req.user), async (tx) =>
      evidenceFile(tx, await evidenceActor(tx, req.user.sub, await sessionScope(req)), id, deps),
    );
    return reply
      .type(file.type)
      .header("x-content-type-options", "nosniff")
      .header("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`)
      .send(file.bytes);
  });
}
