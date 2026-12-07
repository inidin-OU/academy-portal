import type { FastifyReply } from "fastify";
import type { MarketplaceSellerView } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import type { Claims } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { sellerView } from "../../payments/marketplace-sellers.js";

// The marketplace's documents for the organisation (statements, invoices) and its agreement to
// self-billing.

/** Sends a PDF to download, never cached. */
export const sendPdfAttachment = (reply: FastifyReply, pdf: { number: string; bytes: Uint8Array }) =>
  reply
    .header("content-type", "application/pdf")
    .header("content-disposition", `attachment; filename="${pdf.number}.pdf"`)
    .header("cache-control", "no-store")
    .send(Buffer.from(pdf.bytes));

/** Agreeing to self-billing (or taking the agreement back), with who and when. */
export const agreeToSelfBilling = (sql: Sql, user: Claims, agree: boolean): Promise<MarketplaceSellerView> =>
  withTenant(sql, { tenantId: user.tid }, async (tx) => {
    await tx`insert into marketplace_sellers (tenant_id, updated_by) values (${user.tid}, ${user.sub}) on conflict (tenant_id) do nothing`;
    await tx`update marketplace_sellers set self_billing_agreed_at = ${agree ? tx`now()` : null}, self_billing_agreed_by = ${agree ? user.sub : null},
        updated_by = ${user.sub}, updated_at = now() where tenant_id = ${user.tid}`;
    await audit(tx, {
      tenantId: user.tid,
      actorId: user.sub,
      action: agree ? "marketplace.self_billing_agreed" : "marketplace.self_billing_withdrawn",
    });
    return sellerView(tx, sql, user.tid);
  });
