import type { FastifyInstance } from "fastify";
import { KnowledgeSearchQuery, type KnowledgeSearchResult } from "@academy/contracts";
import type { AiGateway } from "../../ai/gateway.js";
import type { Keyring } from "../../crypto/keyring.js";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import type { EmbeddingsResolver } from "../../integrations/embeddings.js";
import { viewerOf } from "../../knowledge/access.js";
import { embedQuery, searchKnowledge } from "../../knowledge/search.js";
import { withLiveNames, type LiveNamesDeps } from "../../knowledge/live-names.js";
import type { VectorStore } from "../../knowledge/vectors.js";
import { knowledgeEnabled } from "../mentor/access.js";

/**
 * Searching the organisation's knowledge (ADR 0017): trainers find passages to build courses from.
 * Only ready documents are searched; those under review or left out are not.
 */
export async function knowledgeSearchRoutes(
  app: FastifyInstance,
  deps: {
    sql: Sql;
    keyring: Keyring;
    gateway: AiGateway;
    vectors: VectorStore;
    embeddings: EmbeddingsResolver;
    /** Reading the names of documents searched only live (ADR 0495); without it they stay removed. */
    live?: LiveNamesDeps;
  },
) {
  const { sql, keyring, gateway } = deps;
  const trainers = {
    preHandler: [
      app.authenticate,
      requirePermission("teach"),
      async (req: { user: { tid: string } }) => {
        if (!(await knowledgeEnabled(sql, req.user.tid)))
          throw new HttpError(409, "knowledge_disabled", "knowledge sources aren't switched on for your organisation");
      },
    ],
  };

  app.get("/v1/knowledge/search", trainers, async (req): Promise<KnowledgeSearchResult> => {
    const q = KnowledgeSearchQuery.parse(req.query ?? {});
    const { tid: tenantId, sub: userId } = req.user;
    // Embedding the query counts against the rate limit and budget; when they are used up, words still search.
    const allowed = await gateway.admit(tenantId, userId, "learning").then(
      () => true,
      () => false,
    );
    const vector = allowed ? await embedQuery(deps, tenantId, userId, q.q) : null;
    // Looking something up (the documents list), not choosing a course's material: documents searched only too (ADR 0495).
    const lookup = q.lookup === "true";
    // Only what the person may see: administrators all, trainers by their permissions and areas (ADR 0020).
    const found = await withTenant(sql, { tenantId }, async (tx) =>
      searchKnowledge(tx, keyring, tenantId, {
        query: q.q,
        limit: q.limit,
        topicId: q.topic,
        ...(q.source ? { sourceIds: [q.source] } : {}),
        vector,
        viewer: await viewerOf(tx, userId),
        lookup,
      }),
    );
    // Their names are read live, outside the transaction: the source may take a while to answer.
    const hits = lookup && deps.live ? await withLiveNames(deps.live, { tenantId, userId }, found) : found;
    return { hits, mode: vector ? "hybrid" : "text" };
  });
}
