/** The manage tools, part 5 of 5, in the catalogue's order. */
import { z } from "zod";
import {
  CreateVoucherRequest,
  InvoicePaymentOptionsRequest,
  PayoutProviderRequest,
  OwnAdyenOptionsRequest,
  SaveMarketplaceSeller,
} from "@academy/contracts";
import { commissionTools } from "../tools-commission.js";
import { id, confirm, empty, admin, finance, NO_SECRETS, withId } from "./manage-fields.js";
import type { ToolSpec } from "../tools.js";

export const manageTools5: ToolSpec[] = [
  {
    name: "disconnect_own_viva",
    title: "Forget the own Viva account",
    permission: finance,
    method: "DELETE",
    path: "/v1/admin/payments/viva",
    input: z.object({ confirm }),
    dangerous: true,
    description:
      "Forget the organisation's own Viva account in Academy: its credentials are deleted and its own sales go back to Stripe. The account stays at Viva; refunds made there later are no longer read back. Ask first.",
  },
  {
    name: "own_adyen",
    title: "Own Adyen account",
    permission: finance,
    method: "GET",
    path: "/v1/admin/payments/adyen",
    input: empty,
    description: `The organisation's own Adyen merchant account for selling outside the marketplace (ADR 0273): whether one is stored (merchant account, test or live with its URL prefix), the address of the standard webhook to create in the Customer Area with its events and when a webhook signed with its HMAC key last arrived, whether Klarna is on, and whether it is ready to sell. Its credentials are entered in the portal; ${NO_SECRETS}`,
  },
  {
    name: "save_own_adyen_options",
    title: "Klarna on the own Adyen account",
    permission: finance,
    method: "PUT",
    path: "/v1/admin/payments/adyen/options",
    input: OwnAdyenOptionsRequest,
    description:
      "Say whether Klarna is on in the organisation's own Adyen account (ADR 0273): only then do its payment links carry the order's line for Klarna. Turn it on at Adyen first.",
  },
  {
    name: "disconnect_own_adyen",
    title: "Forget the own Adyen account",
    permission: finance,
    method: "DELETE",
    path: "/v1/admin/payments/adyen",
    input: z.object({ confirm }),
    dangerous: true,
    description:
      "Forget the organisation's own Adyen account in Academy: its credentials are deleted and its own sales go back to Stripe. The account stays at Adyen; its webhooks are no longer accepted, so refunds made there later aren't booked. Ask first.",
  },
  {
    name: "choose_payout_provider",
    title: "How the organisation is paid",
    permission: finance,
    method: "PUT",
    path: "/v1/admin/marketplace/payout-provider",
    input: PayoutProviderRequest.extend({ confirm }),
    dangerous: true,
    description:
      "Where the platform offers several payout providers, the one the organisation is paid through (null: the first that fits). Ask first.",
  },
  ...commissionTools,
  {
    name: "marketplace_seller_report",
    title: "Yearly sellers' report",
    permission: finance,
    method: "GET",
    path: "/v1/admin/marketplace/seller-report",
    input: z.object({
      year: z.number().int().min(2000).max(2100).optional().describe("Calendar year; default the last one"),
    }),
    description:
      "The organisation's copy of the platform's yearly sellers' report (ADR 0205): per quarter its marketplace sales, what was paid or credited to it, the commission, the tax and the number of sales, and the seller data the platform reports.",
  },
  {
    name: "marketplace_seller_report_csv",
    title: "Yearly sellers' report as CSV",
    permission: finance,
    method: "GET",
    path: "/v1/admin/marketplace/seller-report.csv",
    input: z.object({
      year: z.number().int().min(2000).max(2100).optional().describe("Calendar year; default the last one"),
    }),
    description: "The organisation's copy of the yearly sellers' report as CSV (tax number and IBAN as hints).",
  },
  {
    name: "marketplace_seller",
    title: "Seller data",
    permission: finance,
    method: "GET",
    path: "/v1/admin/marketplace/seller",
    input: empty,
    description:
      "The organisation's seller data for the platform's marketplace (ADR 0205): legal name, address, country, VAT and registration numbers, its VAT note; tax number and IBAN only as hints; which fields are required and missing, and whether self-billing is agreed.",
  },
  {
    name: "save_marketplace_seller",
    title: "Save seller data",
    permission: finance,
    method: "PUT",
    path: "/v1/admin/marketplace/seller",
    input: SaveMarketplaceSeller.omit({ taxNumber: true, iban: true }),
    description:
      "Change the organisation's seller data (left out stays, null clears). The tax number and the IBAN are entered in the portal, never here.",
  },
  {
    name: "save_invoice_payment",
    title: "Payment on invoice",
    permission: finance,
    method: "PUT",
    path: "/v1/admin/payments/invoice",
    input: InvoicePaymentOptionsRequest,
    description:
      "Offer payment on invoice (bank transfer) with due days, and whether access starts at booking or at payment. Needs the organisation's own Stripe account.",
  },
  {
    name: "disconnect_payments",
    title: "Disconnect Stripe",
    permission: finance,
    method: "DELETE",
    path: "/v1/admin/payments",
    input: z.object({ confirm }),
    dangerous: true,
    description:
      "Disconnect the organisation's Stripe account and forget its keys; paid offers can't be bought until one is connected again.",
  },
  {
    name: "list_vouchers",
    title: "Vouchers",
    permission: finance,
    method: "GET",
    path: "/v1/admin/vouchers",
    input: z.object({ userId: id("Learner").optional() }),
    query: ["userId"],
    description:
      "The organisation's vouchers (or one learner's personal ones): discount, what for, validity and redemptions.",
  },
  {
    name: "create_voucher",
    title: "Create a voucher",
    permission: finance,
    method: "POST",
    path: "/v1/admin/vouchers",
    input: z.object(CreateVoucherRequest.shape),
    description:
      "Create a voucher: percentOff or amountOffCents with currency, for everything or a kind (course, live, mentoring) or one offer, optionally personal for one learner, with validity and redemption limit.",
  },
  {
    name: "delete_voucher",
    title: "Delete a voucher",
    permission: finance,
    method: "DELETE",
    path: "/v1/admin/vouchers/{id}",
    input: withId("Voucher").extend({ confirm }),
    dangerous: true,
    description: "Delete a voucher; it can no longer be redeemed.",
  },
  {
    name: "list_learners",
    title: "Learners",
    permission: [admin, finance],
    method: "GET",
    path: "/v1/admin/learners",
    input: z.object({
      kind: z
        .enum(["external", "internal"])
        .optional()
        .describe("external (default): customers; internal: the organisation's own learners"),
    }),
    query: ["kind"],
    description: "The organisation's learners with what they booked and paid and how far they are.",
  },
  {
    name: "learner_stats",
    title: "Learner statistics",
    permission: [admin, finance],
    method: "GET",
    path: "/v1/admin/learners/stats",
    input: empty,
    description:
      "Revenue, bookings and new buyers per month over the last 12 months and all time, and how learners do.",
  },
  {
    name: "get_learner",
    title: "A learner",
    permission: [admin, finance],
    method: "GET",
    path: "/v1/admin/learners/{id}",
    input: withId("Learner"),
    description:
      "One learner: bookings, orders, payments, progress and certificates with the organisation; nothing of their sign-in or other organisations.",
  },
  {
    name: "all_mentoring_packages",
    title: "Every mentor's packages",
    permission: finance,
    method: "GET",
    path: "/v1/admin/mentoring-packages",
    input: empty,
    description: "Every mentor's packages of appointments, to set their prices with update_mentoring_package.",
  },
];
