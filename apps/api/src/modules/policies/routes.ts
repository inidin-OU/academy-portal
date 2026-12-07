import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  AcknowledgePolicyRequest,
  PolicyContent,
  type PolicyAcknowledgementView,
  type PolicyOverview,
} from "@academy/contracts";
import { can, requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { complete, studyable } from "../learning/routes.js";

const IdParams = z.object({ id: z.uuid() });
const fingerprint = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
interface AckRow {
  id: string;
  userId: string;
  name: string | null;
  email: string | null;
  versionNumber: number | null;
  statement: string;
  textSha256: string;
  acknowledgedAt: Date;
}
const view = (r: AckRow, current: string, withPerson: boolean): PolicyAcknowledgementView => ({
  id: r.id,
  person: withPerson && r.name ? { id: r.userId, name: r.name, email: r.email ?? "" } : null,
  version: r.versionNumber,
  statement: r.statement,
  acknowledgedAt: r.acknowledgedAt.toISOString(),
  current: r.textSha256 === current,
});

/**
 * Policies and acknowledgements (ADR 0054). Confirming the statement completes the item through
 * the usual path, so required rounds, reminders and reports follow; a new version published with
 * retraining reopens the rounds and asks everyone again.
 */
export async function policyRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const authed = { preHandler: [app.authenticate] };
  const teaching = { preHandler: [app.authenticate, requirePermission("teach")] };

  app.post("/v1/learning-objects/:id/acknowledge", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    parseBody(AcknowledgePolicyRequest, req.body);
    const user = req.user;
    const ack = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const ctx = await studyable(tx, user, id);
      if (ctx.learningObject.type !== "policy") throw notFound("policy");
      if (ctx.courseStatus !== "published")
        throw new HttpError(409, "policy_unpublished", "only a published policy can be confirmed");
      const content = PolicyContent.parse(ctx.learningObject.content);
      const sha = fingerprint(content.text);
      const [row] = await tx<AckRow[]>`
        insert into policy_acknowledgements (tenant_id, learning_object_id, user_id, statement, text_sha256)
        values (${user.tid}, ${id}, ${user.sub}, ${content.statement}, ${sha})
        returning id, user_id, null::text as name, null::text as email, version_number, statement, text_sha256, acknowledged_at`;
      await complete(tx, user, ctx);
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "policy.acknowledged",
        target: `learning-object:${id}`,
        details: { version: row!.versionNumber },
      });
      return view(row!, sha, false);
    });
    return reply.code(201).send({ acknowledgement: ack });
  });

  app.get("/v1/learning-objects/:id/acknowledgements", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const ctx = await studyable(tx, user, id);
      if (ctx.learningObject.type !== "policy") throw notFound("policy");
      const sha = fingerprint(PolicyContent.parse(ctx.learningObject.content).text);
      const rows = await tx<
        AckRow[]
      >`select id, user_id, null::text as name, null::text as email, version_number, statement, text_sha256, acknowledged_at
        from policy_acknowledgements where learning_object_id = ${id} and user_id = ${user.sub} order by acknowledged_at desc`;
      return { acknowledgements: rows.map((r) => view(r, sha, false)) };
    });
  });

  /** Who confirmed which version, and who still has to, for the course's makers and administrators. */
  app.get("/v1/courses/:id/policies", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const policies = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [course] = await tx<{ createdBy: string | null }[]>`select created_by from courses where id = ${id}`;
      if (!course || (!can(user, "manageOrg") && course.createdBy !== user.sub)) throw notFound("course");
      const items = await tx<
        { id: string; title: string; content: unknown }[]
      >`select lo.id, lo.title, lo.content from learning_objects lo
        join course_modules m on m.id = lo.module_id where m.course_id = ${id} and lo.type = 'policy' order by m.position, lo.position`;
      const [version] = await tx<
        { number: number | null }[]
      >`select max(number) as number from course_versions where course_id = ${id}`;
      const out: PolicyOverview[] = [];
      for (const item of items) {
        const sha = fingerprint(PolicyContent.parse(item.content).text);
        const acks = await tx<
          AckRow[]
        >`select a.id, a.user_id, u.name, u.email, a.version_number, a.statement, a.text_sha256, a.acknowledged_at
          from policy_acknowledgements a join users u on u.id = a.user_id and u.erased_at is null
          where a.learning_object_id = ${item.id} order by a.acknowledged_at desc limit 2000`;
        const pending = await tx<{ id: string; name: string; email: string; dueAt: Date }[]>`
          select distinct on (u.id) u.id, u.name, u.email, r.due_at from training_records r
          join training_requirements q on q.id = r.requirement_id and q.archived_at is null and q.course_id = ${id}
          join users u on u.id = r.user_id and u.erased_at is null and u.suspended_at is null
          where r.status = 'open' and not exists (select 1 from policy_acknowledgements a
            where a.learning_object_id = ${item.id} and a.user_id = u.id and a.acknowledged_at >= r.opened_at)
          order by u.id, r.due_at limit 2000`;
        out.push({
          itemId: item.id,
          title: item.title,
          currentVersion: version?.number ?? null,
          acknowledgements: acks.map((a) => view(a, sha, true)),
          pending: pending.map((p) => ({ id: p.id, name: p.name, email: p.email, dueAt: p.dueAt.toISOString() })),
        });
      }
      return out;
    });
    return { policies };
  });
}
