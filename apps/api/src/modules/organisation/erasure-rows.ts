/**
 * The organisation's rows as its erasure removes them, in one transaction (modules/organisation/erasure.ts runs it,
 * tried again after a deadlock): the lock order and the steps of that transaction in one place (ADR 0315).
 */
import type { Tx } from "../../db/client.js";
import { consoleTickets } from "../../db/console-schema.js";
import { archiveOrganisationRecords } from "../../compliance/accounting-archive.js";
import { logErasure, type ErasureEntry } from "../../compliance/erasure-log.js";

/**
 * Its tickets and canned answers are the console's (its ADR 0004): it erases them; their files' ticket ids come
 * back.
 */
async function eraseTickets(tx: Tx, tenantId: string): Promise<string[]> {
  if (!(await consoleTickets(tx))) return [];
  const [gone] = await tx<{ ids: string[] | null }[]>`select platform.tickets_erase_tenant(${tenantId}) as ids`;
  return gone?.ids ?? [];
}

/** What the erasure's transaction did: the accounting records archived, its log entry, the tickets that had files. */
export interface ErasedRows {
  archived: Record<string, number>;
  erasureId: string;
  ticketFiles: string[];
}

/**
 * The organisation's rows, in one transaction. The tenant row is locked first: the transactions that need it after
 * a billing row (a Checkout, an ordered lab node, a paid pack's runs, an abandoned Checkout's rows, an account's
 * erasure) take it first as well, the others never take it, so erasure and they wait for each other instead of
 * deadlocking (ADR 0315, lock order). Then, in this order: the accounting archive, the billing rows emptied, the
 * console's tickets erased, the tenant deleted, the erasure log.
 */
export async function eraseRows(tx: Tx, tenantId: string, replay: ErasureEntry | undefined): Promise<ErasedRows> {
  await tx`select id from tenants where id = ${tenantId} for update`;
  // The accounting records first, in the same transaction: they outlive the organisation (ADR 0324).
  // The erasure log keeps that it went (ADR 0330): a restored backup can't bring it back for good.
  const archived = await archiveOrganisationRecords(tx, tenantId);
  // Orders and subscriptions stay for the books (their tenant goes to null) for ten years, without
  // a person in them: what someone wrote with a request, the address
  // of a payment page, what Checkout was asked with, and who ordered go now. The sweep deletes them
  // ten years after the end of their financial year (retention/platform.ts).
  await tx`update organisation_addon_orders set message = '', checkout_url = null, created_by = null, ticket_id = null where tenant_id = ${tenantId}`;
  await tx`update organisation_subscriptions set checkout_url = null, checkout_request = '{}'::jsonb, created_by = null where tenant_id = ${tenantId}`;
  await tx`update organisation_subscription_addons set created_by = null, ticket_id = null where tenant_id = ${tenantId}`;
  const ticketFiles = await eraseTickets(tx, tenantId);
  await tx`delete from tenants where id = ${tenantId}`;
  const erasureId = await logErasure(tx, {
    id: replay?.id,
    erasedAt: replay?.erasedAt,
    kind: "organisation",
    tenantId,
  });
  return { archived, erasureId, ticketFiles };
}
