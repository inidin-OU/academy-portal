import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { KnowledgeConflictDecision, knowledgeConflictStatuses, type KnowledgeConflictView } from "@academy/contracts";
import type { Keyring } from "../../crypto/keyring.js";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { knowledgeEnabled } from "../mentor/access.js";

const IdParams = z.object({ id: z.uuid() });
const ConflictQuery = z.object({ status: z.enum(knowledgeConflictStatuses).default("open") });

type Doc = KnowledgeConflictView["documents"][number];

/** Contradictions between documents (ADR 0017), for administrators to settle at the source. */
export async function knowledgeConflictRoutes(app: FastifyInstance, { sql, keyring }: { sql: Sql; keyring: Keyring }) {
  const admins = {
    preHandler: [
      app.authenticate,
      requirePermission("manageOrg"),
      async (req: { user: { tid: string } }) => {
        if (!(await knowledgeEnabled(sql, req.user.tid)))
          throw new HttpError(409, "knowledge_disabled", "knowledge sources aren't switched on for your organisation");
      },
    ],
  };

  app.get("/v1/admin/knowledge/conflicts", admins, async (req): Promise<{ conflicts: KnowledgeConflictView[] }> => {
    const { status } = ConflictQuery.parse(req.query ?? {});
    const tenantId = req.user.tid;
    return withTenant(sql, { tenantId }, async (tx) => {
      const doc = (
        alias: string,
      ) => tx`json_build_object('id', ${tx(alias)}.id, 'title', ${tx(alias)}.title, 'link', ${tx(alias)}.link,
        'modifiedAt', ${tx(alias)}.modified_at, 'version', ${tx(alias)}.doc_version)`;
      const rows = await tx<
        {
          id: string;
          status: KnowledgeConflictView["status"];
          similarity: number;
          summary: string | null;
          createdAt: Date;
          a: Doc;
          b: Doc;
        }[]
      >`
        select c.id, c.status, c.similarity, c.summary, c.created_at, ${doc("a")} as a, ${doc("b")} as b
        from knowledge_conflicts c join knowledge_documents a on a.id = c.document_a join knowledge_documents b on b.id = c.document_b
        where c.status = ${status} and c.summary is not null
        order by c.created_at desc limit 200
      `;
      const conflicts: KnowledgeConflictView[] = [];
      for (const r of rows) {
        const found = JSON.parse(
          await keyring.decryptOr(tx, tenantId, "knowledge_conflicts.summary", r.summary!, "null"),
        ) as { summary: string; aspects: string[] } | null;
        conflicts.push({
          id: r.id,
          status: r.status,
          similarity: Math.round(r.similarity * 100) / 100,
          documents: [r.a, r.b].map((d) => ({
            ...d,
            modifiedAt: d.modifiedAt ? new Date(d.modifiedAt).toISOString() : null,
          })),
          summary: found?.summary ?? "",
          aspects: found?.aspects ?? [],
          createdAt: r.createdAt.toISOString(),
        });
      }
      return { conflicts };
    });
  });

  /** Settled (the sources were fixed), not a contradiction after all, or open again. */
  app.post("/v1/admin/knowledge/conflicts/:id", admins, async (req): Promise<{ status: string }> => {
    const { id } = IdParams.parse(req.params);
    const { status } = parseBody(KnowledgeConflictDecision, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    return withTenant(sql, { tenantId }, async (tx) => {
      const updated = await tx`
        update knowledge_conflicts set status = ${status}, decided_by = ${status === "open" ? null : actorId}, decided_at = ${status === "open" ? null : new Date()}
        where id = ${id} and status in ('open', 'resolved', 'dismissed')
        returning id
      `;
      if (!updated.length) throw notFound("conflict");
      await audit(tx, {
        tenantId,
        actorId,
        action: `knowledge.conflict_${status}`,
        target: `knowledge_conflict:${id}`,
      });
      return { status };
    });
  });
}
