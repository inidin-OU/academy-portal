import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  SaveMarketplaceSeller,
  SelfBillingRequest,
  type CommissionInvoiceView,
  type MarketplaceSellerView,
  type SellerReportView,
} from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { saveSeller, sellerView } from "../../payments/marketplace-sellers.js";
import { invoiceSigned, saleInvoicePdf } from "../../payments/marketplace-invoices.js";
import { commissionInvoicePdf } from "../../payments/commission-invoices.js";
import { commissionMonths } from "../../payments/commission-period.js";
import { defaultReportYear, sellerReport, sellerReportCsv } from "../../payments/seller-report.js";
import type { Commerce } from "./context.js";
import { agreeToSelfBilling, sendPdfAttachment } from "./marketplace-documents.js";
import { localeOfUser } from "./repo.js";
import { IdParams } from "./schemas.js";

const InvoiceLink = z.object({ exp: z.coerce.number().int(), sig: z.string().max(100) });
const MonthParams = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) });
const InvoiceNumberParams = MonthParams.extend({ number: z.string().regex(/^COM-\d{4}-\d{5,}$/) });

/** The invoices Academy issues for the marketplace (ADR 0205), the sellers' report and the seller data. */
export function marketplaceInvoiceRoutes(app: FastifyInstance, c: Commerce) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageFinance")] };
  const docs = { sql: c.sql, config: c.config };

  /** A buyer's invoice, by the signed address Purchases & invoices hands out, signed in (ADR 0337: the address and the session). */
  app.get("/v1/marketplace/invoices/:id", { preHandler: [app.signedInMedia] }, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { exp, sig } = InvoiceLink.parse(req.query);
    if (!invoiceSigned(docs, id, exp, sig)) throw notFound("invoice");
    const pdf = await saleInvoicePdf(docs, id);
    if (!pdf) throw notFound("invoice");
    return reply
      .header("content-type", "application/pdf")
      .header("content-disposition", `inline; filename="${pdf.number}.pdf"`)
      .header("cache-control", "private, no-store")
      .send(Buffer.from(pdf.bytes));
  });

  /** The platform's commission invoices to the organisation for its sales as agency: one per finished month, and its corrections. */
  app.get(
    "/v1/admin/marketplace/commission-invoices",
    admins,
    async (req): Promise<{ invoices: CommissionInvoiceView[] }> => ({
      invoices: await commissionMonths(c.sql, req.user.tid),
    }),
  );
  app.get("/v1/admin/marketplace/commission-invoices/:month", admins, async (req, reply) => {
    const { month } = MonthParams.parse(req.params);
    const [me] = await localeOfUser(c.sql, req.user.sub);
    const pdf = await commissionInvoicePdf(docs, req.user.tid, month, me?.locale ?? null);
    if (!pdf)
      throw new HttpError(409, "commission_invoice_unavailable", "there is no commission invoice for this month (yet)");
    return sendPdfAttachment(reply, pdf);
  });
  /** An invoice of the month already issued, by its number: the month's own or a corrective one (ADR 0552). */
  app.get("/v1/admin/marketplace/commission-invoices/:month/:number", admins, async (req, reply) => {
    const { month, number } = InvoiceNumberParams.parse(req.params);
    const [me] = await localeOfUser(c.sql, req.user.sub);
    const pdf = await commissionInvoicePdf(docs, req.user.tid, month, me?.locale ?? null, number);
    if (!pdf) throw notFound("commission invoice");
    return sendPdfAttachment(reply, pdf);
  });

  /**
   * The organisation's copy of the yearly sellers' report (ADR 0205): its own figures per quarter; without a year the
   * company's year before this one, worked out on each request.
   */
  const ReportYear = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() });
  const reportYear = (query: unknown) => ReportYear.parse(query).year ?? defaultReportYear();
  app.get("/v1/admin/marketplace/seller-report", admins, async (req): Promise<SellerReportView> =>
    sellerReport(c.sql, reportYear(req.query), req.user.tid),
  );
  app.get("/v1/admin/marketplace/seller-report.csv", admins, async (req, reply) => {
    const year = reportYear(req.query);
    const csv = await sellerReportCsv(await sellerReport(c.sql, year, req.user.tid));
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="seller-report-${year}.csv"`)
      .header("cache-control", "no-store")
      .send(csv);
  });

  /** Admin → Sales → Verkäuferdaten (ADR 0205): the organisation's seller data, tax number and IBAN only as hints. */
  app.get("/v1/admin/marketplace/seller", admins, async (req): Promise<MarketplaceSellerView> =>
    withTenant(c.sql, { tenantId: req.user.tid }, (tx) => sellerView(tx, c.sql, req.user.tid)),
  );

  app.put("/v1/admin/marketplace/seller", admins, async (req): Promise<MarketplaceSellerView> => {
    const body = parseBody(SaveMarketplaceSeller, req.body);
    const user = req.user;
    return withTenant(c.sql, { tenantId: user.tid }, async (tx) => {
      const fields = await saveSeller(tx, user.tid, c.keyring, body, user.sub);
      // Which fields changed, never their values.
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "marketplace.seller_saved",
        details: { fields },
      });
      return sellerView(tx, c.sql, user.tid);
    });
  });

  /** Agreeing to self-billing (or taking the agreement back), with who and when. */
  app.put("/v1/admin/marketplace/seller/self-billing", admins, async (req): Promise<MarketplaceSellerView> => {
    const { agree } = parseBody(SelfBillingRequest, req.body);
    return agreeToSelfBilling(c.sql, req.user, agree);
  });
}
