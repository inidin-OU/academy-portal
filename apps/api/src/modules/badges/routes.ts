// Open Badges routes: a learner's credentials, an admin's revoke, the public verify and the issuer documents.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { BadgeSummary } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { Config } from "../../config.js";
import { OB_CONTEXT, issuerId, verifyBadge } from "../../interop/badges.js";

const IdParams = z.object({ id: z.uuid() });
const TenantParams = z.object({ tenantId: z.uuid() });
const CourseParams = z.object({ courseId: z.uuid() });
const VerifyRequest = z.object({ jwt: z.string().min(10).max(20_000) });

interface BadgeRow {
  id: string;
  courseId: string;
  credential: { name: string; credentialSubject?: { achievement?: { name?: string } } };
  trainingRecordId: string | null;
  jwt: string;
  issuedAt: Date;
  revokedAt: Date | null;
}

/** Registers the Open Badges routes: credentials, revoke, verify, and the issuer, achievement and credential documents. */
export async function badgeRoutes(app: FastifyInstance, { sql, config }: { sql: Sql; config: Config }) {
  const toSummary = (b: BadgeRow): BadgeSummary => ({
    id: b.id,
    courseId: b.courseId,
    name: b.credential.name,
    kind: b.trainingRecordId ? "training" : "course",
    course: b.credential.credentialSubject?.achievement?.name ?? b.credential.name,
    issuedAt: b.issuedAt.toISOString(),
    revoked: b.revokedAt !== null,
    url: `${config.webUrl}/badges/${b.id}`,
    jwt: b.jwt,
  });

  app.get("/v1/me/badges", { preHandler: [app.authenticate] }, async (req) => {
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<BadgeRow[]>`
      select id, course_id, credential, training_record_id, jwt, issued_at, revoked_at from badges where user_id = ${req.user.sub} order by issued_at desc
    `,
    );
    return { badges: rows.map(toSummary) };
  });

  // ── A credential and its check: signed in (ADR 0337). The holder downloads it signed in and hands it
  // on; whoever receives it checks it themselves against the issuer's profile and key below. ──

  app.get("/v1/badges/credentials/:id", { preHandler: [app.authenticateAccount] }, async (req) => {
    const { id } = IdParams.parse(req.params);
    const [b] = await sql<
      (BadgeRow & { tenantId: string })[]
    >`select id, tenant_id, course_id, credential, jwt, issued_at, revoked_at from badges where id = ${id}`;
    if (!b) throw notFound("credential");
    return {
      credential: b.credential,
      jwt: b.jwt,
      revoked: b.revokedAt !== null,
      verification: await verifyBadge(sql, b.jwt),
    };
  });

  app.post("/v1/badges/verify", { preHandler: [app.authenticateAccount] }, async (req) => {
    const { jwt } = parseBody(VerifyRequest, req.body);
    return { verification: await verifyBadge(sql, jwt) };
  });

  // ── Machine-readable documents a credential points to (Open Badges 3.0): no personal data, read by
  // the software that checks a credential, so they stay without sign-in (ADR 0337). ──

  /** The issuer's profile (Open Badges `Profile`), with every key (one per cryptosuite, ADR 0623) credentials are checked against. */
  app.get("/v1/badges/issuers/:tenantId", async (req) => {
    const { tenantId } = TenantParams.parse(req.params);
    const [t] = await sql<{ name: string; keys: Record<string, unknown>[] }[]>`
      select t.name, coalesce((select jsonb_agg(k.public_jwk order by k.created_at) from badge_issuer_keys k
        where k.tenant_id = t.id), '[]'::jsonb) as keys
      from tenants t where t.id = ${tenantId}
    `;
    if (!t) throw notFound("issuer");
    return {
      "@context": OB_CONTEXT,
      id: issuerId(config.cell.apiUrl, tenantId),
      type: ["Profile"],
      name: t.name,
      ...(t.keys.length
        ? {
            verificationMethod: t.keys.map((jwk) => ({
              id: jwk.kid,
              type: "JsonWebKey",
              controller: issuerId(config.cell.apiUrl, tenantId),
              publicKeyJwk: jwk,
            })),
          }
        : {}),
    };
  });

  app.get("/v1/badges/achievements/:courseId", async (req) => {
    const { courseId } = CourseParams.parse(req.params);
    const [c] = await sql<
      { title: string; summary: string; status: string }[]
    >`select title, summary, status from courses where id = ${courseId} and trashed_at is null`;
    if (!c || c.status !== "published") throw notFound("achievement");
    return {
      "@context": OB_CONTEXT,
      id: `${config.cell.apiUrl}/v1/badges/achievements/${courseId}`,
      type: ["Achievement"],
      achievementType: "Course",
      name: c.title,
      description: c.summary || c.title,
    };
  });

  app.post(
    "/v1/admin/badges/:id/revoke",
    { preHandler: [app.authenticate, requirePermission("manageOrg")] },
    async (req) => {
      const { id } = IdParams.parse(req.params);
      const user = req.user;
      await withTenant(sql, { tenantId: user.tid }, async (tx) => {
        const rows = await tx`update badges set revoked_at = now() where id = ${id} and revoked_at is null`;
        if (rows.count === 0) throw new HttpError(404, "not_found", "credential not found or already revoked");
        await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "badge.revoked", target: `badge:${id}` });
      });
      return { ok: true };
    },
  );
}
