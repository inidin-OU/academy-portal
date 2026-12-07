import { randomBytes } from "node:crypto";
import {
  ANALYSIS_ONLY_DAYS,
  QUARANTINE_DAYS,
  type KnowledgeUploadAreaView,
  type KnowledgeUploadView,
  type Locale,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { audit } from "../compliance/audit.js";
import type { Mailer } from "../mail/mailer.js";
import { renderMail } from "../mail/templates.js";
import { hashConnectorToken, tokenPrefix } from "./connectors.js";

/**
 * Uploaded files in an organisation's knowledge (ADR 0400). An organisation's administrators keep
 * upload areas: knowledge sources of their own, each with its audience (ADR 0020), whose documents
 * people upload in the browser. The connector behind them never connects; it only gives the areas
 * the place every source has. Who uploads declares what the material is: their organisation's own,
 * licensed for keeping (with its proof), or licensed for analysis only, which keeps its text at most
 * ANALYSIS_ONLY_DAYS. A trainer's upload waits for an administrator (quarantine): read and sealed,
 * not analysed, searched or used; approved it is analysed like any document, rejected or left for
 * QUARANTINE_DAYS it is deleted, and the trainer is told.
 */

interface Log {
  warn(obj: unknown, msg?: string): void;
}

/** The organisation's connector for its upload areas, made with the first area. */
export async function uploadConnector(tx: Tx, tenantId: string, actorId: string | null): Promise<string> {
  const [found] = await tx<{ id: string }[]>`select id from knowledge_connectors where for_uploads`;
  if (found) return found.id;
  // A token nobody ever sees: the connector never signs in.
  const token = `kc_uploads_${randomBytes(24).toString("base64url")}`;
  const [made] = await tx<{ id: string }[]>`
    insert into knowledge_connectors (tenant_id, name, mode, connector_type, settings, token_hash, token_prefix, created_by, for_uploads)
    values (${tenantId}, 'Uploads', 'customer', 'academy.upload', '{}', ${hashConnectorToken(token)}, ${tokenPrefix(token)}, ${actorId}, true)
    on conflict (tenant_id) where for_uploads do update set updated_at = now()
    returning id
  `;
  return made!.id;
}

interface AreaRow {
  id: string;
  name: string;
  audienceAll: boolean;
  classIds: string[];
  kitTopicIds: string[];
  counts: Record<string, number> | null;
  createdAt: Date;
}

const areaColumns = (tx: Tx) => tx`
  s.id, s.name, s.audience_all,
  coalesce((select array_agg(k.class_id) from knowledge_source_classes k where k.source_id = s.id), '{}') as class_ids,
  coalesce((select array_agg(st.topic_id order by st.added_at) from knowledge_source_kit_topics st where st.source_id = s.id), '{}') as kit_topic_ids,
  (select json_object_agg(d.status, d.n) from (select status, count(*)::int as n from knowledge_documents where source_id = s.id group by status) d) as counts,
  s.created_at
`;

const areaView = (r: AreaRow): KnowledgeUploadAreaView => ({
  id: r.id,
  name: r.name,
  audience: { all: r.audienceAll, classIds: r.classIds },
  kitTopicIds: r.kitTopicIds,
  counts: r.counts ?? {},
  createdAt: r.createdAt.toISOString(),
});

/** The organisation's upload areas (in its tenant context). */
export async function uploadAreas(tx: Tx): Promise<KnowledgeUploadAreaView[]> {
  const rows = await tx<AreaRow[]>`
    select ${areaColumns(tx)} from knowledge_sources s join knowledge_connectors c on c.id = s.connector_id
    where c.for_uploads order by s.name, s.created_at
  `;
  return rows.map(areaView);
}

/** One upload area, or undefined when the id isn't one of the organisation's areas. */
export async function uploadArea(tx: Tx, id: string): Promise<KnowledgeUploadAreaView | undefined> {
  const [row] = await tx<AreaRow[]>`
    select ${areaColumns(tx)} from knowledge_sources s join knowledge_connectors c on c.id = s.connector_id
    where c.for_uploads and s.id = ${id}
  `;
  return row ? areaView(row) : undefined;
}

export interface UploadRow {
  id: string;
  areaId: string;
  areaName: string;
  title: string;
  path: string;
  size: number | null;
  status: KnowledgeUploadView["status"];
  statusReason: string | null;
  origin: KnowledgeUploadView["origin"];
  licenceProof: string | null;
  held: boolean;
  uploadedBy: string | null;
  uploadedById: string | null;
  uploadedAt: Date | null;
  expiresAt: Date | null;
  declaration: string | null;
  copyProtected: boolean;
}

export const uploadColumns = (tx: Tx) => tx`
  d.id, d.source_id as area_id, s.name as area_name, d.title, d.path, d.size::float8 as size, d.status, d.status_reason, d.origin, d.licence_proof,
  d.held, u.name as uploaded_by, d.uploaded_by as uploaded_by_id, d.uploaded_at, d.expires_at, d.declaration,
  d.copy_protected
`;

export const uploadView = (r: UploadRow): KnowledgeUploadView => ({
  id: r.id,
  areaId: r.areaId,
  areaName: r.areaName,
  title: r.title,
  path: r.path,
  size: r.size,
  status: r.status,
  statusReason: r.statusReason,
  origin: r.origin,
  licenceProof: r.licenceProof,
  held: r.held,
  uploadedBy: r.uploadedBy,
  uploadedAt: r.uploadedAt?.toISOString() ?? null,
  expiresAt: r.expiresAt?.toISOString() ?? null,
  copyProtected: r.copyProtected,
});

/** Uploaded documents (in the tenant context), newest first; filtered by uploader, ids, or held ones. */
export async function uploads(
  tx: Tx,
  filter: { by?: string; ids?: string[]; held?: boolean; limit?: number },
): Promise<UploadRow[]> {
  return tx<UploadRow[]>`
    select ${uploadColumns(tx)}
    from knowledge_documents d join knowledge_sources s on s.id = d.source_id join knowledge_connectors c on c.id = s.connector_id
    left join users u on u.id = d.uploaded_by
    where c.for_uploads
      ${filter.by ? tx`and d.uploaded_by = ${filter.by}` : tx``}
      ${filter.ids ? tx`and d.id = any(${filter.ids}::uuid[])` : tx``}
      ${filter.held ? tx`and d.held` : tx``}
    order by d.uploaded_at desc nulls last, d.created_at desc
    limit ${filter.limit ?? 500}
  `;
}

type Outcome = "approved" | "rejected" | "expired";

/** Tells the person who uploaded what became of their upload. */
export async function tellUploader(
  deps: { mailer: Mailer; webUrl: string; log: Log },
  to: { email: string; name: string; locale: Locale | null; organisation: string },
  title: string,
  outcome: Outcome,
): Promise<void> {
  await deps.mailer
    .send(
      renderMail("knowledge_upload_decided", to.locale, to.email, {
        name: to.name,
        organisation: to.organisation,
        link: `${deps.webUrl.replace(/\/$/, "")}/knowledge-uploads`,
        topic: title,
        when: outcome,
      }),
    )
    .catch((err: unknown) => deps.log.warn({ err }, "knowledge: the uploader couldn't be told"));
}

/** Who uploaded a document, to tell them (in the tenant context); null when they are gone. */
export async function uploaderOf(
  tx: Tx,
  userId: string | null,
): Promise<{ email: string; name: string; locale: Locale | null; organisation: string } | null> {
  if (!userId) return null;
  const [u] = await tx<{ email: string; name: string; locale: Locale | null; organisation: string }[]>`
    select u.email, u.name, u.locale, t.name as organisation from users u join tenants t on t.id = u.tenant_id
    where u.id = ${userId} and u.erased_at is null and u.suspended_at is null
  `;
  return u ?? null;
}

/**
 * Deletes what is due: uploads that waited QUARANTINE_DAYS for an administrator (their uploader is
 * told), and text licensed for analysis only past its time. Their passages go with the document.
 */
export async function expireUploads(deps: { sql: Sql; mailer: Mailer; webUrl: string; log: Log }): Promise<number> {
  const due = await deps.sql<
    { id: string; tenantId: string; title: string; held: boolean; uploadedBy: string | null }[]
  >`
    select id, tenant_id, title, held, uploaded_by from knowledge_documents where expires_at <= now() order by expires_at limit 200
  `;
  for (const d of due) {
    const told = await withTenant(deps.sql, { tenantId: d.tenantId }, async (tx) => {
      const gone = await tx`delete from knowledge_documents where id = ${d.id} and expires_at <= now()`;
      if (!gone.count) return null;
      await audit(tx, {
        tenantId: d.tenantId,
        actorId: null,
        action: d.held ? "knowledge.upload_expired" : "knowledge.upload_text_deleted",
        target: `knowledge_document:${d.id}`,
        details: {
          title: d.title,
          reason: d.held
            ? `not decided within ${QUARANTINE_DAYS} days`
            : `licensed for analysis only, at most ${ANALYSIS_ONLY_DAYS} days`,
        },
      });
      return d.held ? uploaderOf(tx, d.uploadedBy) : null;
    });
    if (told) await tellUploader(deps, told, d.title, "expired");
  }
  return due.length;
}

/** Tells an organisation's administrators, once a day at most, that trainers' uploads wait for them. */
export async function noticeHeldUploads(deps: { sql: Sql; mailer: Mailer; webUrl: string; log: Log }): Promise<number> {
  const tenants = await deps.sql<{ id: string; name: string }[]>`
    select t.id, t.name from tenants t
    where (t.knowledge_held_notified_at is null or t.knowledge_held_notified_at < now() - interval '1 day')
      and exists (select 1 from knowledge_documents d where d.tenant_id = t.id and d.held and d.status = 'quarantined')
  `;
  for (const t of tenants) {
    const { people, count } = await withTenant(deps.sql, { tenantId: t.id }, async (tx) => {
      const [n] = await tx<
        { n: number }[]
      >`select count(*)::int as n from knowledge_documents where held and status = 'quarantined'`;
      const admins = await tx<{ email: string; name: string; locale: Locale | null }[]>`
        select email, name, locale from users where erased_at is null and suspended_at is null and roles_can(roles, 'manageOrg')
      `;
      return { people: admins, count: n?.n ?? 0 };
    });
    await deps.sql`update tenants set knowledge_held_notified_at = now() where id = ${t.id}`;
    const link = `${deps.webUrl.replace(/\/$/, "")}/admin/knowledge#uploads`;
    for (const p of people) {
      await deps.mailer
        .send(
          renderMail("knowledge_uploads_waiting", p.locale, p.email, {
            name: p.name,
            organisation: t.name,
            link,
            count,
          }),
        )
        .catch((err: unknown) =>
          deps.log.warn({ err, tenantId: t.id }, "knowledge: the administrators couldn't be told about held uploads"),
        );
    }
  }
  return tenants.length;
}
