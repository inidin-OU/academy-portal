import type { FastifyInstance } from "fastify";
import {
  RequestKnowledgeProtection,
  SaveKnowledgeReviewConnection,
  SwitchKnowledgeReviewManaged,
  type KnowledgeProtectionView,
  type KnowledgeReviewConnectionView,
  type KnowledgeReviewManagedView,
} from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { Keyring } from "../../crypto/keyring.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import {
  ReviewError,
  managedRow,
  managedView,
  probeReview,
  recheck,
  reviewKey,
  reviewRow,
  reviewView,
  saveReview,
  switchManaged,
  type ProbeIo,
} from "../../knowledge/review-connection.js";
import { knowledgeEnabled } from "../mentor/access.js";

/**
 * The data protection of an organisation's knowledge sources (ADR 0482): its review model, set and
 * checked by its administrators, and its request for the protection mode, which the operator
 * decides in the console. Administrators only, and only with knowledge sources on. A review model
 * the platform runs for the organisation (ADR 0486) is shown without its address and key, and the
 * administrators switch it on and off; while it is on, their own can't be changed.
 */
export async function knowledgePrivacyRoutes(
  app: FastifyInstance,
  { sql, keyring, probe }: { sql: Sql; keyring: Keyring; probe?: ProbeIo },
) {
  const admins = adminsOf(app, sql);
  const refused = (err: unknown): never => {
    if (err instanceof ReviewError) throw new HttpError(422, err.code, err.message);
    throw err;
  };

  app.get("/v1/admin/knowledge/review-connection", admins, async (req): Promise<ReviewModels> =>
    withTenant(sql, { tenantId: req.user.tid }, (tx) => reviewModels(tx)),
  );

  app.put("/v1/admin/knowledge/review-connection/managed", admins, async (req): Promise<ReviewModels> => {
    const { enabled } = parseBody(SwitchKnowledgeReviewManaged, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    return withTenant(sql, { tenantId }, async (tx) => {
      if (!(await switchManaged(tx, enabled, actorId)))
        throw new HttpError(404, "not_found", "the platform runs no review model for your organisation");
      await audit(tx, {
        tenantId,
        actorId,
        action: enabled ? "knowledge.review_managed_on" : "knowledge.review_managed_off",
        target: "review:managed",
      });
      return reviewModels(tx);
    });
  });

  app.put(
    "/v1/admin/knowledge/review-connection",
    admins,
    async (req): Promise<{ connection: KnowledgeReviewConnectionView }> => {
      const body = parseBody(SaveKnowledgeReviewConnection, req.body);
      const { tid: tenantId, sub: actorId } = req.user;
      if ((await withTenant(sql, { tenantId }, (tx) => managedRow(tx)))?.orgEnabled)
        throw new HttpError(
          409,
          "review_managed",
          "the platform's review model is on for your organisation: switch it off to set your own",
        );
      // A key left out keeps the one set.
      const apiKey =
        body.apiKey ??
        (await withTenant(sql, { tenantId }, async (tx) => {
          const r = await reviewRow(tx);
          return r ? reviewKey(tx, keyring, tenantId, r) : null;
        }));
      const seen = await probeReview({ url: body.url, apiKey, model: body.model }, probe).catch(refused);
      return withTenant(sql, { tenantId }, async (tx) => {
        await saveReview(
          tx,
          keyring,
          tenantId,
          { url: body.url, apiKey, model: body.model, declaredBy: actorId },
          seen,
        );
        await audit(tx, {
          tenantId,
          actorId,
          action: "knowledge.review_connection_set",
          target: `review:${seen.server}`,
        });
        return { connection: reviewView((await reviewRow(tx))!) };
      });
    },
  );

  app.post(
    "/v1/admin/knowledge/review-connection/check",
    admins,
    async (req): Promise<{ connection: KnowledgeReviewConnectionView }> => {
      const tenantId = req.user.tid;
      return withTenant(sql, { tenantId }, async (tx) => {
        const r = await reviewRow(tx);
        if (!r) throw new HttpError(404, "not_found", "no review model is set");
        await recheck(tx, r, await reviewKey(tx, keyring, tenantId, r), probe);
        return { connection: reviewView((await reviewRow(tx))!) };
      });
    },
  );

  app.delete("/v1/admin/knowledge/review-connection", admins, async (req): Promise<{ ok: true }> => {
    const { tid: tenantId, sub: actorId } = req.user;
    return withTenant(sql, { tenantId }, async (tx) => {
      await tx`delete from knowledge_review_connections`;
      await audit(tx, { tenantId, actorId, action: "knowledge.review_connection_removed", target: "review" });
      return { ok: true as const };
    });
  });
  await app.register(knowledgeProtectionRoutes, { sql });
}

/** The organisation's own review model and the one the platform runs for it (ADR 0486). */
interface ReviewModels {
  connection: KnowledgeReviewConnectionView | null;
  managed: KnowledgeReviewManagedView | null;
}

async function reviewModels(tx: Tx): Promise<ReviewModels> {
  const r = await reviewRow(tx);
  const m = await managedRow(tx);
  return { connection: r ? reviewView(r) : null, managed: m ? managedView(m) : null };
}

/** The request for the protection mode (ADR 0482): administrators ask, the operator decides in the console. */
async function knowledgeProtectionRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const admins = adminsOf(app, sql);
  app.get("/v1/admin/knowledge/protection", admins, async (req): Promise<KnowledgeProtectionView> =>
    withTenant(sql, { tenantId: req.user.tid }, async (tx) => protectionView(tx, req.user.tid)),
  );

  app.post("/v1/admin/knowledge/protection/request", admins, async (req): Promise<KnowledgeProtectionView> => {
    const body = parseBody(RequestKnowledgeProtection, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    return withTenant(sql, { tenantId }, async (tx) => {
      const [t] = await tx<
        { state: string }[]
      >`select knowledge_protection as state from tenants where id = ${tenantId} for update`;
      if (t?.state === "on") throw new HttpError(409, "protection_on", "the protection mode is on already");
      if (t?.state === "requested")
        throw new HttpError(409, "protection_requested", "a request is waiting for the operator");
      await tx`
        insert into knowledge_protection_requests (tenant_id, responsibility, purpose_basis, contract_flow, readiness, requested_by)
        values (${tenantId}, ${body.responsibility}, ${body.purposeBasis}, ${body.contractFlow}, ${body.readiness}, ${actorId})
      `;
      await tx`update tenants set knowledge_protection = 'requested' where id = ${tenantId}`;
      await audit(tx, { tenantId, actorId, action: "knowledge.protection_requested", target: `tenant:${tenantId}` });
      return protectionView(tx, tenantId);
    });
  });
}

async function protectionView(tx: Tx, tenantId: string): Promise<KnowledgeProtectionView> {
  const [t] = await tx<{ state: KnowledgeProtectionView["state"] }[]>`
    select knowledge_protection as state from tenants where id = ${tenantId}
  `;
  const [r] = await tx<
    { requestedAt: Date; decidedAt: Date | null; decision: "approved" | "declined" | null; note: string | null }[]
  >`
    select requested_at, decided_at, decision, note from knowledge_protection_requests order by requested_at desc limit 1
  `;
  return {
    state: t?.state ?? "off",
    request: r
      ? {
          requestedAt: r.requestedAt.toISOString(),
          decidedAt: r.decidedAt?.toISOString() ?? null,
          decision: r.decision,
          note: r.note,
        }
      : null,
  };
}

/** Administrators of an organisation with knowledge sources on. */
function adminsOf(app: FastifyInstance, sql: Sql) {
  return {
    preHandler: [
      app.authenticate,
      requirePermission("manageOrg"),
      async (req: { user: { tid: string } }) => {
        if (!(await knowledgeEnabled(sql, req.user.tid)))
          throw new HttpError(409, "knowledge_disabled", "knowledge sources aren't switched on for your organisation");
      },
    ],
  };
}
