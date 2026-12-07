import { z } from "zod";
import type { ToolSpec } from "./tools.js";

const month = z
  .string()
  .regex(/^\d{4}-\d{2}$/)
  .describe("YYYY-MM, a finished month");

/**
 * The platform's commission invoices to an organisation for its marketplace sales as seller (ADR 0205): one per
 * finished month, and corrective invoices for sales whose payment was reported after the month's invoice (ADR 0552).
 */
export const commissionTools: ToolSpec[] = [
  {
    name: "marketplace_commission_invoices",
    title: "Commission invoices",
    permission: "manageFinance",
    method: "GET",
    path: "/v1/admin/marketplace/commission-invoices",
    input: z.object({}),
    description:
      "The platform's commission invoices for the organisation's marketplace sales as seller (ADR 0205): month, number once issued, commission and its tax; a corrective invoice names the month's invoice it corrects (`corrects`).",
  },
  {
    name: "marketplace_commission_invoice",
    title: "A commission invoice",
    permission: "manageFinance",
    method: "GET",
    path: "/v1/admin/marketplace/commission-invoices/{month}",
    input: z.object({ month }),
    description: "The commission invoice of a finished month as PDF (issued on first request).",
  },
  {
    name: "marketplace_commission_invoice_by_number",
    title: "A commission invoice by its number",
    permission: "manageFinance",
    method: "GET",
    path: "/v1/admin/marketplace/commission-invoices/{month}/{number}",
    input: z.object({
      month,
      number: z.string().describe("The invoice's number, e.g. COM-2027-00012: the month's own or a corrective one"),
    }),
    description:
      "An issued commission invoice of the month as PDF, by its number: the month's own or a corrective invoice (ADR 0552). Never issues one.",
  },
];
