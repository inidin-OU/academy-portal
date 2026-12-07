import type postgres from "postgres";
import type { DocumentAccess, Principal } from "@academy/contracts";
import type { Tx } from "../db/client.js";

/** Who reads knowledge, and how it is filtered for them (ADR 0020). */
export type KnowledgeViewer = { userId: string; mode: "person" | "trainer" | "admin" };

/** The SQL condition limiting documents (alias `d`) to what the viewer may see. */
export const viewerFilter = (tx: Tx, viewer: KnowledgeViewer | undefined) =>
  !viewer || viewer.mode === "admin"
    ? tx``
    : viewer.mode === "trainer"
      ? tx`and knowledge_trainer_can_read(d.id, ${viewer.userId})`
      : tx`and knowledge_person_can_read(d.id, ${viewer.userId})`;

/** Administrators see all knowledge; other staff what they may read and the areas they are given. */
export async function viewerOf(tx: Tx, userId: string): Promise<KnowledgeViewer> {
  const [u] = await tx<
    { admin: boolean }[]
  >`select roles_can(roles, 'manageOrg') as admin from users where id = ${userId}`;
  return { userId, mode: u?.admin ? "admin" : "trainer" };
}

const norm = (system: string, id: string) =>
  system === "email" || system === "domain" || system === "google" ? id.toLowerCase() : id;

interface Row {
  kind: string;
  system: string;
  external_id: string;
  display_name: string | null;
}

/**
 * Stores what the sources say about who may read their documents: the principals (once per
 * organisation) and each document's readers and labels. A person or group with an address is a
 * reader by that address too, so people the portal knows only by email match. `null`: unknown.
 */
export async function storeAccess(
  tx: Tx,
  tenantId: string,
  items: { documentId: string; access: DocumentAccess | null }[],
): Promise<void> {
  if (!items.length) return;
  const known = items.filter((i) => i.access);
  const unknown = items.filter((i) => !i.access).map((i) => i.documentId);
  if (unknown.length) {
    await tx`update knowledge_documents set access_known = false where id = any(${unknown}::uuid[])`;
    await tx`delete from knowledge_document_access where document_id = any(${unknown}::uuid[])`;
  }
  if (!known.length) return;

  const readersOf = (p: Principal): Row[] => {
    const own: Row = {
      kind: p.kind,
      system: p.system,
      external_id: norm(p.system, p.id),
      display_name: p.name ?? p.email ?? null,
    };
    return p.email && p.system !== "email" && p.kind !== "everyone"
      ? [own, { kind: p.kind, system: "email", external_id: p.email.toLowerCase(), display_name: p.name ?? p.email }]
      : [own];
  };
  const perDoc = known.map((i) => ({
    documentId: i.documentId,
    readers: i.access!.readers.flatMap(readersOf),
    labels: i.access!.labels.map((l): Row => ({
      kind: "label",
      system: l.system,
      external_id: l.id,
      display_name: l.name ?? null,
    })),
  }));
  const all = new Map<string, Row>();
  for (const d of perDoc)
    for (const r of [...d.readers, ...d.labels]) all.set(`${r.kind}|${r.system}|${r.external_id}`, r);
  const ids = new Map<string, string>();
  const principals = [...all.values()];
  if (principals.length) {
    const rows = await tx<{ id: string; kind: string; system: string; externalId: string }[]>`
      insert into knowledge_principals (tenant_id, kind, system, external_id, display_name)
      select ${tenantId}, x.kind, x.system, x.external_id, x.display_name
      from jsonb_to_recordset(${tx.json(principals as unknown as postgres.JSONValue)}) as x(kind text, system text, external_id text, display_name text)
      on conflict (tenant_id, kind, system, external_id) do update
        set display_name = coalesce(excluded.display_name, knowledge_principals.display_name), updated_at = now()
      returning id, kind, system, external_id
    `;
    for (const r of rows) ids.set(`${r.kind}|${r.system}|${r.externalId}`, r.id);
  }
  const documentIds = perDoc.map((d) => d.documentId);
  await tx`delete from knowledge_document_access where document_id = any(${documentIds}::uuid[])`;
  const links = perDoc.flatMap((d) => [
    ...d.readers.map((r) => ({
      document_id: d.documentId,
      principal_id: ids.get(`${r.kind}|${r.system}|${r.external_id}`)!,
      role: "reader",
    })),
    ...d.labels.map((r) => ({
      document_id: d.documentId,
      principal_id: ids.get(`${r.kind}|${r.system}|${r.external_id}`)!,
      role: "label",
    })),
  ]);
  if (links.length) {
    await tx`
      insert into knowledge_document_access (tenant_id, document_id, principal_id, role)
      select ${tenantId}, x.document_id, x.principal_id, x.role
      from jsonb_to_recordset(${tx.json(links as unknown as postgres.JSONValue)}) as x(document_id uuid, principal_id uuid, role text)
      on conflict do nothing
    `;
  }
  await tx`update knowledge_documents set access_known = true where id = any(${documentIds}::uuid[])`;
}
