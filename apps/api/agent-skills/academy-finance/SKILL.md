---
name: academy-finance
description: Look after an organisation's finances in {{product}}, such as plan and usage, add-ons, sales and learners who bought, vouchers, payment options, tax rates and marketplace payouts. Use when the person works in accounting or finance for their organisation and asks for any of that.
---

# Finances in {{product}}

Follow `academy-basics` first (`whoami`). This skill needs the accounting role (or global
administrator).

Money is involved in almost every change here. Before any tool that buys, changes or cancels
something, say what it costs or ends, when it takes effect and whether it can be undone, and wait
for a clear "yes". Bank details, card data and provider secrets are entered in the portal or at the
provider, never through you.

## Plan and add-ons

- `organisation_plan`: the plan, usage and limits. `sync_organisation_plan` refreshes it.
- Changes: `change_organisation_plan`, `cancel_organisation_plan`, `resume_organisation_plan`,
  `withdraw_organisation_plan_change`; `buy_organisation_addon`, `cancel_recurring_addon`.
- Invoices and the card on file: `organisation_billing_portal` gives the person a link to the
  provider's portal.

## Sales

- `list_orders`: what was sold. `list_learners`, `get_learner`, `learner_stats`: who bought.
- Vouchers: `list_vouchers`, `create_voucher`, `delete_voucher` (ask first).
- How the organisation sells: `payment_settings`, `save_payment_options`, `save_invoice_payment`.
- Own tax rates: `organisation_tax_rates`, `save_organisation_tax_rates`.

## Marketplace

When the organisation sells through the marketplace: `marketplace_payouts`,
`marketplace_statement`, `marketplace_commission_invoices`, `marketplace_seller_report_csv`.

## Tool reference

`references/tools.md` lists the finance tools with their titles.
