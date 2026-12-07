/** The knowledge document routes: listing and reading documents, and an administrator's decision on one. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  KnowledgeDecisionRequest,
  KnowledgeDocumentQuery,
  type KnowledgeDocumentAccess,
  type KnowledgeDocumentDetail,
  type KnowledgeDocumentPage,
  type KnowledgeDocumentView,
} from "@academy/contracts";
import type { Keyring } from "../../crypto/keyring.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { manifestOf } from "../../knowledge/connectors.js";
import { KNOWLEDGE_RULES_VERSION, settledStatus } from "../../knowledge/status.js";
import { isPartial } from "../../knowledge/read-gaps.js";
import { confirmedSql } from "../../knowledge/validity.js";
import { knowledgeEnabled } from "../mentor/access.js";
import { copyProtectedRoute } from "./copy-protected-route.js";
import { analyseAgain } from "./requeue-document.js";
export { analyseAgain } from "./requeue-document.js";

const PAGE_SIZE = 50;
const IdParams = z.object({ id: z.uuid() });

type Row = Omit<
  KnowledgeDocumentView,
  "modifiedAt" | "analysedAt" | "updatedAt" | "validFrom" | "validUntil" | "summary" | "version" | "partial"
> & {
  summary: string | null;
  docVersion: string | null;
  modifiedAt: Date | null;
  analysedAt: Date | null;
  updatedAt: Date;
  validFrom: Date | string | null;
  validUntil: Date | string | null;
};

const day = (v: Date | string | null) =>
  v === null ? null : typeof v === "string" ? v.slice(0, 10) : v.toISOString().slice(0, 10);

const columns = (tx: Tx) => tx`
  d.id, d.source_id, s.name as source_name, d.title, d.path, d.link, d.mime, d.size::float8 as size, d.modified_at, d.status, d.status_reason,
  d.restricted, d.summary, d.doc_type, d.training_value, d.sensitivity, d.personal_data, d.department, d.valid_from, d.valid_until,
  d.people, d.people_use, d.special_categories, d.redactions, d.cut_passages, d.cut_reason, d.read_gaps, d.copy_protected,
  (d.copy_protected_confirmed_at is not null) as copy_protected_confirmed, (d.uploaded_at is not null) as uploaded, d.progress, d.handling, d.stage, (d.handling_by is null) as handling_by_rules,
  d.doc_version, ${confirmedSql(tx)} as validity_confirmed, d.language, d.duplicate_of, d.decision, d.analysed_at, d.updated_at,
  (select json_build_object('id', n.id, 'title', n.title) from knowledge_documents n where n.id = d.near_duplicate_of) as near_duplicate_of,
  coalesce((select json_agg(json_build_object('id', t.id, 'name', t.name) order by t.name)
    from knowledge_document_topics dt join knowledge_topics t on t.id = dt.topic_id where dt.document_id = d.id), '[]') as topics
`;

/** A document's row as the admin lists show it. */
const viewOf =
  (keyring: Keyring) =>
  async (tx: Tx, tenantId: string, r: Row): Promise<KnowledgeDocumentView> => ({
    id: r.id,
    sourceId: r.sourceId,
    sourceName: r.sourceName,
    title: r.title,
    path: r.path,
    link: r.link,
    mime: r.mime,
    size: r.size,
    modifiedAt: r.modifiedAt?.toISOString() ?? null,
    status: r.status,
    statusReason: r.statusReason,
    restricted: r.restricted,
    summary: r.summary ? await keyring.decryptOr(tx, tenantId, "knowledge_documents.summary", r.summary, "") : null,
    docType: r.docType,
    trainingValue: r.trainingValue,
    sensitivity: r.sensitivity,
    personalData: r.personalData,
    people: r.people,
    specialCategories: r.specialCategories,
    redactions: r.redactions,
    peopleUse: r.peopleUse,
    cutPassages: r.cutPassages,
    cutReason: r.cutReason,
    readGaps: r.readGaps,
    partial: isPartial(r.cutPassages, r.readGaps),
    copyProtected: r.copyProtected,
    copyProtectedConfirmed: r.copyProtectedConfirmed,
    uploaded: r.uploaded,
    progress: r.progress,
    handling: r.handling,
    handlingByRules: r.handlingByRules,
    stage: r.stage,
    department: r.department,
    validFrom: day(r.validFrom),
    validUntil: day(r.validUntil),
    version: r.docVersion,
    validityConfirmed: r.validityConfirmed,
    language: r.language,
    topics: r.topics,
    duplicateOf: r.duplicateOf,
    nearDuplicateOf: r.nearDuplicateOf,
    decision: r.decision,
    analysedAt: r.analysedAt?.toISOString() ?? null,
    updatedAt: r.updatedAt.toISOString(),
  });

/** The organisation's administrators, where its knowledge sources are switched on. */
const knowledgeAdmins = (app: FastifyInstance, sql: Sql) => ({
  preHandler: [
    app.authenticate,
    requirePermission("manageOrg"),
    async (req: { user: { tid: string } }) => {
      if (!(await knowledgeEnabled(sql, req.user.tid)))
        throw new HttpError(409, "knowledge_disabled", "knowledge sources aren't switched on for your organisation");
    },
  ],
});

/** What the parts of the document routes share: the services, the route options and the view builder, built once. */
type DocumentContext = {
  sql: Sql;
  keyring: Keyring;
  admins: ReturnType<typeof knowledgeAdmins>;
  toView: ReturnType<typeof viewOf>;
};

/** The review list and the documents of an organisation's knowledge sources (ADR 0016). */
export async function knowledgeDocumentRoutes(app: FastifyInstance, { sql, keyring }: { sql: Sql; keyring: Keyring }) {
  const admins = knowledgeAdmins(app, sql);

  const toView = viewOf(keyring);

  const ctx: DocumentContext = { sql, keyring, admins, toView };
  registerDocumentViews(app, ctx);
  registerDecisions(app, ctx);
}

/** The document list (filtered, paged) and one document with its access and the reasons for its status. */
function registerDocumentViews(app: FastifyInstance, { sql, keyring, admins, toView }: DocumentContext) {
  app.get("/v1/admin/knowledge/documents", admins, async (req): Promise<KnowledgeDocumentPage> => {
    const q = KnowledgeDocumentQuery.parse(req.query ?? {});
    const tenantId = req.user.tid;
    return withTenant(sql, { tenantId }, async (tx) => {
      const where = tx`
        where true
        ${q.source ? tx`and d.source_id = ${q.source}` : tx``}
        ${q.status ? tx`and d.status = ${q.status}` : tx``}
        ${q.type ? tx`and d.doc_type = ${q.type}` : tx``}
        ${q.topic ? tx`and exists (select 1 from knowledge_document_topics dt where dt.document_id = d.id and dt.topic_id = ${q.topic})` : tx``}
        ${q.q ? tx`and (d.title ilike ${`%${q.q.replace(/[%_\\]/g, "\\$&")}%`} or d.path ilike ${`%${q.q.replace(/[%_\\]/g, "\\$&")}%`})` : tx``}
      `;
      const [count] = await tx<{ total: number }[]>`select count(*)::int as total from knowledge_documents d ${where}`;
      const total = count!.total;
      const rows = await tx<Row[]>`
        select ${columns(tx)} from knowledge_documents d join knowledge_sources s on s.id = d.source_id ${where}
        order by d.updated_at desc, d.id limit ${PAGE_SIZE} offset ${(q.page - 1) * PAGE_SIZE}
      `;
      return {
        documents: await Promise.all(rows.map((r) => toView(tx, tenantId, r))),
        total,
        page: q.page,
        pageSize: PAGE_SIZE,
      };
    });
  });

  app.get("/v1/admin/knowledge/documents/:id", admins, async (req): Promise<{ document: KnowledgeDocumentDetail }> => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    return withTenant(sql, { tenantId }, async (tx) => {
      const [row] = await tx<
        (Row & {
          reasons: string | null;
          passages: number;
          manifest: unknown;
          connectorType: string;
          accessKnown: boolean;
        })[]
      >`
        select ${columns(tx)}, d.reasons, c.manifest, c.connector_type, d.access_known,
          (select count(*)::int from knowledge_document_chunks k where k.document_id = d.id) as passages
        from knowledge_documents d join knowledge_sources s on s.id = d.source_id join knowledge_connectors c on c.id = s.connector_id
        where d.id = ${id}
      `;
      if (!row) throw notFound("document");
      const readers = await tx<
        {
          kind: KnowledgeDocumentAccess["readers"][number]["kind"];
          system: string;
          name: string | null;
          role: string;
          restricts: boolean;
        }[]
      >`
        select p.kind, p.system, coalesce(p.display_name, p.external_id) as name, a.role, p.access_relevant as restricts
        from knowledge_document_access a join knowledge_principals p on p.id = a.principal_id
        where a.document_id = ${id} order by a.role, p.kind, lower(coalesce(p.display_name, p.external_id))
      `;
      const reasons = row.reasons
        ? (JSON.parse(
            await keyring.decryptOr(tx, tenantId, "knowledge_documents.reasons", row.reasons, "null"),
          ) as KnowledgeDocumentDetail["reasons"])
        : null;
      return {
        document: {
          ...(await toView(tx, tenantId, row)),
          reasons,
          passages: row.passages,
          canFetch:
            manifestOf({ manifest: row.manifest, connectorType: row.connectorType })?.capabilities.fetch ?? false,
          access: {
            known: row.accessKnown,
            readers: readers
              .filter((r) => r.role === "reader")
              .map(({ kind, system, name }) => ({ kind, system, name })),
            labels: readers.filter((r) => r.role === "label").map(({ name, restricts }) => ({ name, restricts })),
          },
        },
      };
    });
  });
}

/** Copy protection and the administrator's decision on a document. */
function registerDecisions(app: FastifyInstance, { sql, admins }: DocumentContext) {
  copyProtectedRoute(app, { sql, admins });
  /**
   * An administrator's decision: release a document under review, leave one out (its passages are
   * deleted), or have it analysed again. Documents with personal data can't be released.
   */
  app.post("/v1/admin/knowledge/documents/:id/decision", admins, async (req): Promise<{ status: string }> => {
    const { id } = IdParams.parse(req.params);
    const { decision } = parseBody(KnowledgeDecisionRequest, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    return withTenant(sql, { tenantId }, async (tx) => {
      const [d] = await tx<
        {
          status: string;
          personalData: boolean | null;
          sensitivity: "internal" | "confidential" | "personal" | null;
          restricted: boolean | null;
          accessKnown: boolean;
          contentHash: string | null;
          analysisModel: string | null;
        }[]
      >`
        select status, personal_data, sensitivity, restricted, access_known, content_hash, analysis_model from knowledge_documents
        where id = ${id} for update
      `;
      if (!d) throw notFound("document");
      let status: string;
      if (decision === "reanalyse") {
        if (!["ready", "review", "excluded", "failed", "skipped"].includes(d.status))
          throw new HttpError(409, "not_analysed", "the document hasn't been read yet");
        status = await analyseAgain(tx, id);
      } else {
        if (!["ready", "review", "excluded"].includes(d.status))
          throw new HttpError(409, "not_analysed", "the document hasn't been analysed yet");
        if (decision === "release" && (d.personalData || d.sensitivity === "personal")) {
          throw new HttpError(409, "personal_data", "documents with personal data stay out of knowledge sources");
        }
        // Left out means its passages are gone: it comes back by being read again.
        if (decision === "release" && d.status === "excluded")
          throw new HttpError(409, "reanalyse_first", "have the document analysed again first");
        status = settledStatus({
          personalData: d.personalData,
          sensitivity: d.sensitivity,
          restricted: d.restricted,
          accessKnown: d.accessKnown,
          decision,
        });
        if (decision === "exclude") {
          await tx`delete from knowledge_document_chunks where document_id = ${id}`;
          await tx`delete from knowledge_document_topics where document_id = ${id}`;
        }
        await tx`
          update knowledge_documents set status = ${status}, decision = ${decision}, decided_by = ${actorId}, decided_at = now(),
            status_reason = ${decision === "exclude" ? "excluded_by_admin" : null}, updated_at = now()
          where id = ${id}
        `;
      }
      // A decision holds for this version: its content, the model that read it and the rules (ADR 0482).
      const details = { contentHash: d.contentHash, model: d.analysisModel, rules: KNOWLEDGE_RULES_VERSION, status };
      await audit(tx, {
        tenantId,
        actorId,
        action: `knowledge.document_${decision}`,
        target: `knowledge_document:${id}`,
        details,
      });
      return { status };
    });
  });
}
