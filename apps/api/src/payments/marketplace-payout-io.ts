import type { Locale, PayoutWithheld } from "@academy/contracts";
import { withTenant, type Sql } from "../db/client.js";
import type { Config } from "../config.js";
import type { Keyring } from "../crypto/keyring.js";
import { HttpError, notFound } from "../errors.js";
import type { Mailer } from "../mail/mailer.js";
import { renderMail } from "../mail/templates.js";
import { siteNameOf } from "../auth/invitations.js";
import { marketplaceSettings } from "./marketplace.js";
import { releaseRun } from "./marketplace-runs.js";
import { routeShares } from "./marketplace-mollie.js";
import { payMangopay } from "./marketplace-mangopay.js";
import { payAdyen } from "./marketplace-adyen.js";
import { payViva } from "./marketplace-viva.js";
import { transferPayout } from "./stripe-connect.js";
import { statementPdf, type StatementLine } from "./marketplace-documents.js";

/**
 * What leaves Academy around a payout run (ADR 0205): reminders to organisations whose
 * seller data is missing, the run's SEPA file and CSV, and the statement of one payout.
 */

/** Organisations withheld from a run get a mail to their administrators, once per run. */
export async function remindSellers(
  deps: { sql: Sql; mailer: Mailer; webUrl: string },
  withheld: { tenantId: string; reasons: PayoutWithheld[] }[],
  log: { error(obj: unknown, msg: string): void },
): Promise<void> {
  for (const w of withheld) {
    const admins = await deps.sql<{ name: string; email: string; locale: Locale | null; organisation: string }[]>`
      select u.name, u.email, u.locale, t.name as organisation from users u join tenants t on t.id = u.tenant_id
      where u.tenant_id = ${w.tenantId} and u.erased_at is null and roles_can(u.roles, 'manageOrg') and u.email not like '%.invalid'`;
    for (const a of admins) {
      await deps.mailer
        .send(
          renderMail("marketplace_seller_missing", a.locale, a.email, {
            name: a.name,
            organisation: a.organisation,
            link: `${deps.webUrl}/admin/sales#payments`,
            tenantId: w.tenantId,
          }),
        )
        .catch((err: unknown) => log.error({ err, tenantId: w.tenantId }, "seller data reminder failed"));
    }
  }
}

/** The statement of a released payout; `tenantId` limits it to the organisation's own. */
export async function statementOf(
  deps: { sql: Sql; keyring: Keyring; config: Config },
  payoutId: string,
  tenantId: string | null,
  locale: Locale | null,
): Promise<{ number: string; bytes: Uint8Array }> {
  const { sql, config } = deps;
  const [p] = await sql<
    {
      tenantId: string;
      organisation: string;
      currency: string;
      amountCents: number;
      statementNumber: string | null;
      runNumber: string;
      releasedAt: Date | null;
      timeZone: string;
    }[]
  >`
    select p.tenant_id, t.name as organisation, p.currency, p.amount_cents, p.statement_number, r.number as run_number, r.released_at, r.time_zone
    from marketplace_payouts p join marketplace_payout_runs r on r.id = p.run_id join tenants t on t.id = p.tenant_id
    where p.id = ${payoutId} ${tenantId ? sql`and p.tenant_id = ${tenantId}` : sql``}`;
  if (!p || !p.statementNumber) throw notFound("statement");
  const lines = await sql<(StatementLine & { occurredAt: Date })[]>`
    select e.occurred_at, e.kind, coalesce(c.title, o.course_title, l.title, m.title) as item, e.gross_cents, e.tax_cents, e.commission_cents, e.share_cents
    from marketplace_entries e left join orders o on o.id = e.order_id
      left join courses c on c.id = o.course_id left join live_sessions l on l.id = o.live_session_id left join mentoring_packages m on m.id = o.mentoring_package_id
    where e.payout_id = ${payoutId} and e.kind <> 'payout' order by e.occurred_at`;
  const seller = await withTenant(sql, { tenantId: p.tenantId }, async (tx) => {
    const [row] = await tx<
      {
        legalName: string | null;
        addressLine1: string | null;
        addressLine2: string | null;
        postalCode: string | null;
        city: string | null;
        country: string | null;
        vatNumber: string | null;
        vatNote: string | null;
        ibanHint: string | null;
      }[]
    >`
      select legal_name, address_line1, address_line2, postal_code, city, country, vat_number, vat_note, iban_hint from marketplace_sellers where tenant_id = ${p.tenantId}`;
    return row ?? null;
  });
  const m = await marketplaceSettings(sql);
  const bytes = await statementPdf({
    locale,
    selfBilling: m.payouts.statements === "self_billing",
    number: p.statementNumber,
    runNumber: Number(p.runNumber),
    issuedAt: p.releasedAt ?? new Date(),
    timeZone: p.timeZone,
    platform: m.payouts.payoutAccount?.name ?? siteNameOf(config),
    seller,
    organisation: p.organisation,
    currency: p.currency,
    lines: lines.map((l) => ({ ...l, date: l.occurredAt })),
    paidCents: p.amountCents,
  });
  return { number: p.statementNumber, bytes };
}

/**
 * Releases a run; a Stripe run pays each payout by a transfer to the organisation's connected
 * account, a Mollie run by routes from the payments the platform took with Mollie, a Mangopay
 * run by moving the money out of the buyers' wallets and wiring the organisation's wallet, an
 * Adyen run by transferring resale shares to the organisation's balance account and paying it out,
 * a Viva run by transferring the shares to the organisation's connected account.
 */
export async function release(deps: { sql: Sql; config: Config }, runId: string, by: string | null): Promise<void> {
  const { sql, config } = deps;
  const [run] = await sql<{ provider: string }[]>`select provider from marketplace_payout_runs where id = ${runId}`;
  if (run?.provider === "mollie") {
    const mollie = config.mollie;
    if (!mollie) throw new HttpError(409, "mollie_not_configured", "the platform has no Mollie account");
    return releaseRun(sql, runId, by, (p) => routeShares(sql, mollie, p));
  }
  if (run?.provider === "mangopay") {
    const mangopay = config.mangopay;
    if (!mangopay) throw new HttpError(409, "mangopay_not_configured", "the platform has no Mangopay account");
    return releaseRun(sql, runId, by, (p) => payMangopay(sql, mangopay, p));
  }
  if (run?.provider === "adyen") {
    const adyen = config.adyen;
    if (!adyen) throw new HttpError(409, "adyen_not_configured", "the platform has no Adyen account");
    return releaseRun(sql, runId, by, (p) => payAdyen(sql, adyen, p));
  }
  if (run?.provider === "viva") {
    const viva = config.viva;
    if (!viva?.marketplace)
      throw new HttpError(409, "viva_not_configured", "the platform has no Viva marketplace account");
    return releaseRun(sql, runId, by, (p) => payViva(sql, viva, p));
  }
  if (run?.provider !== "stripe") return releaseRun(sql, runId, by);
  if (!config.stripe) throw new HttpError(409, "stripe_not_configured", "the platform has no Stripe account");
  const stripe = config.stripe;
  return releaseRun(sql, runId, by, async (p) => {
    const [org] = await sql<
      { account: string | null }[]
    >`select stripe_connected_account as account from organisation_payments where tenant_id = ${p.tenantId}`;
    if (!org?.account) throw new Error("no connected Stripe account");
    return transferPayout(stripe, { ...p, accountId: org.account });
  });
}
