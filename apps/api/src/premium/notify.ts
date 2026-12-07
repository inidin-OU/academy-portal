import type { Locale } from "@academy/contracts";
import { siteNameOf } from "../auth/invitations.js";
import { renderMail } from "../mail/templates.js";
import type { PremiumDeps, PremiumRow } from "./subscriptions.js";
import { confirmationLines, day, money, pricePer } from "./texts.js";

/** A trial that ends within a week and was not cancelled: its reminder is due. */
const trialEnding = (r: PremiumRow, now: number): r is PremiumRow & { trialEnd: Date } =>
  r.status === "trialing" &&
  !!r.trialEnd &&
  !r.cancelAtPeriodEnd &&
  !r.trialRemindedAt &&
  r.trialEnd.getTime() - now <= 7 * 86400_000 &&
  r.trialEnd.getTime() > now;

/** A yearly plan whose first year ends in 30 to 45 days, with a monthly price after it: its reminder is due. */
const yearEnding = (r: PremiumRow, now: number): r is PremiumRow & { periodEnd: Date; thenMonthCents: number } =>
  r.interval === "year" &&
  !!r.thenMonthCents &&
  r.status === "active" &&
  !r.cancelAtPeriodEnd &&
  !!r.periodEnd &&
  !r.yearRemindedAt &&
  r.periodEnd.getTime() - now <= 45 * 86400_000 &&
  r.periodEnd.getTime() > now;

/**
 * The emails consumer law asks for (ADR 0092), each sent once: the contract confirmation with its
 * terms and the ways out (§ 312f BGB), a reminder a week before a trial ends, and one 30 to 45 days
 * before a yearly plan's first year ends.
 */
export async function notify(deps: PremiumDeps, id: string): Promise<void> {
  if (!deps.mailer) return;
  const [r] = await deps.sql<(PremiumRow & { email: string; name: string; locale: Locale | null })[]>`
    select ps.*, a.email, a.name, a.locale from premium_subscriptions ps join accounts a on a.id = ps.account_id
    where ps.id = ${id} and ps.status in ('trialing', 'active', 'past_due')`;
  if (!r) return;
  const loc = (r.locale ?? "de") as Locale,
    web = deps.config.webUrl,
    now = Date.now();
  const base = { name: r.name || r.email, organisation: siteNameOf(deps.config), link: `${web}/premium` };
  const claim = async (col: "confirmed_at" | "trial_reminded_at" | "year_reminded_at") =>
    (
      await deps.sql`update premium_subscriptions set ${deps.sql(col)} = now() where id = ${id} and ${deps.sql(col)} is null`
    ).count === 1;
  if (!r.confirmedAt && (await claim("confirmed_at"))) {
    const plan = {
      interval: r.interval,
      amountCents: r.amountCents,
      currency: r.currency,
      thenMonthCents: r.thenMonthCents,
      trialEnd: r.status === "trialing" ? r.trialEnd : null,
      zone: r.customerTimeZone,
    };
    await deps.mailer.send(
      renderMail("premium_started", loc, r.email, { ...base, details: confirmationLines(loc, plan, r.termsUrl, web) }),
    );
  }
  if (trialEnding(r, now) && (await claim("trial_reminded_at"))) {
    await deps.mailer.send(
      renderMail("premium_trial_ending", loc, r.email, {
        ...base,
        link: `${web}/cancel`,
        when: day(r.trialEnd, loc, r.customerTimeZone),
        topic: pricePer(loc, r.amountCents, r.currency, r.interval),
      }),
    );
  }
  if (yearEnding(r, now) && (await claim("year_reminded_at"))) {
    await deps.mailer.send(
      renderMail("premium_year_ending", loc, r.email, {
        ...base,
        link: `${web}/cancel`,
        when: day(r.periodEnd, loc, r.customerTimeZone),
        topic: money(r.thenMonthCents, r.currency, loc),
      }),
    );
  }
}
