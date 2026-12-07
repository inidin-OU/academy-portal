import { withTenant, type Sql, type Tx } from "../db/client.js";
import { audit } from "../compliance/audit.js";

/**
 * Copy-protected PDFs (ADR 0534): they open without a password but restrict copying. They are read
 * only once the organisation confirmed that it may use their content: the uploader with the upload,
 * an administrator for a connector's document. The confirmation stays with the document and is in
 * the audit log; the document then shows that it is copy-protected.
 */

/** Whether the organisation confirmed its rights to this document's content. */
export async function copyProtectedConfirmed(sql: Sql, tenantId: string, documentId: string): Promise<boolean> {
  const [row] = await withTenant(
    sql,
    { tenantId },
    (tx) => tx<{ confirmed: boolean }[]>`
      select copy_protected_confirmed_at is not null as confirmed from knowledge_documents where id = ${documentId}
    `,
  );
  return Boolean(row?.confirmed);
}

/** What the last reading was: of a copy-protected PDF or not. */
export async function markCopyProtected(sql: Sql, tenantId: string, documentId: string, value: boolean) {
  await withTenant(
    sql,
    { tenantId },
    (tx) =>
      tx`update knowledge_documents set copy_protected = ${value} where id = ${documentId} and copy_protected <> ${value}`,
  );
}

/** Records the confirmation on the document and in the audit log. */
export async function confirmCopyProtected(
  tx: Tx,
  c: { tenantId: string; documentId: string; actorId: string; via: "upload" | "document" },
): Promise<void> {
  await tx`
    update knowledge_documents set copy_protected_confirmed_by = ${c.actorId}, copy_protected_confirmed_at = now()
    where id = ${c.documentId}
  `;
  await audit(tx, {
    tenantId: c.tenantId,
    actorId: c.actorId,
    action: "knowledge.copy_protected_confirmed",
    target: `knowledge_document:${c.documentId}`,
    details: { via: c.via },
  });
}
