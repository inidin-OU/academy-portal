/**
 * The platform's retention (ADR 0324) of inactive free accounts: 24 months without signing in, an email 30 days before,
 * then erased like a deletion by the person; what the sweep does and what is due next.
 */
import type { Locale } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { renderMail } from "../mail/templates.js";
import { siteNameOf } from "../auth/invitations.js";
import { REVOKE_FOREVER, revokeAccount } from "../auth/plugin.js";
import { platformAudit } from "../auth/platform.js";
import { eraseAccount, eraseMembership } from "../compliance/erase.js";
import { noticeMembers, notifyRecipients } from "../compliance/recipients.js";
import { untilNotPassedSql } from "../time/person.js";
import {
  MAX_ERASURES,
  MAX_NOTICES,
  ZONE,
  type Db,
  type Forecast,
  type PlatformRetentionDeps,
} from "./platform-plan.js";

/** The last time anyone used the account: its sign-in, a membership's sign-in, or its creation. */
const lastUse = (sql: Db) =>
  sql`greatest(a.created_at, a.last_sign_in_at, (select max(u.last_sign_in_at) from users u where u.account_id = a.id))`;

/**
 * The accounts the 24 months apply to: the platform's own (free learners, Pro), not an
 * organisation's, and none that is staff anywhere; none with a running Pro subscription (a contract) or Pro the platform
 * gave by hand (`platform_plans`, ADR 0087) that has not ended, none
 * whose person restricted the processing of their data (Art. 18: they asked us to keep it).
 */
const freeAccount = (sql: Db) => sql`a.tenant_id is null
  and not exists (select 1 from users m where m.account_id = a.id and not m.external and m.erased_at is null)
  and not exists (select 1 from premium_subscriptions s where s.account_id = a.id
    and (s.status in ('trialing', 'active', 'past_due') or s.period_end > now()))
  and not exists (select 1 from platform_plans pp where pp.account_id = a.id
    and ${untilNotPassedSql(sql, "pp.until", "a.id")})
  and not exists (select 1 from person_rights r where r.account_id = a.id and r.restricted_at is not null)
  and a.email not like '%.invalid'`;

/** An account the sweep mails or erases. */
export interface Person {
  id: string;
  email: string;
  name: string;
  locale: Locale | null;
}

const day = (d: Date, locale: Locale | null) =>
  d.toLocaleDateString(locale ?? "en", { dateStyle: "long", timeZone: ZONE });

/**
 * Erases an account nobody used for 24 months, as its person deleting it would (the compliance
 * routes' DELETE /v1/me/account): every membership (training records stay pseudonymised), the
 * organisations that got their data told (Art. 19), then the account with its content and files.
 */
export async function eraseInactiveAccount(deps: PlatformRetentionDeps, person: Person): Promise<void> {
  const { sql } = deps;
  const members = await sql<
    { id: string; tenantId: string }[]
  >`select id, tenant_id from users where account_id = ${person.id} and erased_at is null`;
  const told = await noticeMembers(sql, person.id);
  for (const m of members) await eraseMembership(deps, m.tenantId, m.id, { id: null });
  await notifyRecipients(
    { sql, mailer: deps.mailer, config: deps.config, log: deps.log },
    { accountId: null, name: "A deleted account", change: "erased", members: told, inactive: true },
  );
  await platformAudit(sql, {
    actorId: null,
    action: "account.erased_inactive",
    target: `account:${person.id}`,
    details: { memberships: members.length },
  });
  await eraseAccount(deps, person.id);
  await revokeAccount(deps.redis, person.id, REVOKE_FOREVER);
  await deps.mailer
    .send(
      renderMail("account_inactive_erased", person.locale, person.email, {
        name: person.name || person.email,
        organisation: siteNameOf(deps.config),
        link: deps.config.webUrl,
      }),
    )
    .catch((err: unknown) => deps.log.warn({ err }, "the confirmation of an inactive account's erasure was not sent"));
}

/** Takes back the notices of accounts used again, erases the due ones and mails the next; how many of each. */
export async function sweepInactive(
  deps: PlatformRetentionDeps,
  months: number,
  noticeDays: number,
): Promise<{ erased: number; notified: number }> {
  const { sql } = deps;
  const period = sql`make_interval(months => ${months})`;
  // Signed in since the email, or no longer an account the period applies to: the notice is taken back.
  await sql`delete from account_inactivity_notices n using accounts a where a.id = n.account_id
    and (${lastUse(sql)} > n.notified_at or not (${freeAccount(sql)}))`;
  let erased = 0;
  const due = await sql<Person[]>`
    select a.id, a.email, a.name, a.locale from account_inactivity_notices n join accounts a on a.id = n.account_id
    where n.erase_after <= now() and ${lastUse(sql)} <= n.notified_at and ${lastUse(sql)} < now() - ${period} and ${freeAccount(sql)}
    order by n.erase_after limit ${MAX_ERASURES}`;
  for (const p of due) {
    try {
      await eraseInactiveAccount(deps, p);
      erased++;
    } catch (err) {
      deps.log.error({ err, account: p.id }, "an inactive account could not be erased");
    }
  }
  let notified = 0;
  const toTell = await sql<(Person & { eraseAfter: Date })[]>`
    select a.id, a.email, a.name, a.locale,
      greatest(now() + make_interval(days => ${noticeDays}), ${lastUse(sql)} + ${period}) as erase_after
    from accounts a
    where ${freeAccount(sql)} and ${lastUse(sql)} < now() - ${period} + make_interval(days => ${noticeDays})
      and not exists (select 1 from account_inactivity_notices n where n.account_id = a.id)
    order by ${lastUse(sql)} limit ${MAX_NOTICES}`;
  for (const p of toTell) {
    try {
      await deps.mailer.send(
        renderMail("account_inactive", p.locale, p.email, {
          name: p.name || p.email,
          organisation: siteNameOf(deps.config),
          when: day(p.eraseAfter, p.locale),
          link: `${deps.config.webUrl}/login`,
        }),
      );
      // Recorded once the email went: no erasure without it.
      await sql`insert into account_inactivity_notices (account_id, erase_after) values (${p.id}, ${p.eraseAfter}) on conflict do nothing`;
      notified++;
    } catch (err) {
      deps.log.warn({ err, account: p.id }, "the notice to an inactive account was not sent; tried again tomorrow");
    }
  }
  return { erased, notified };
}

/** What of the inactive accounts is due now, within 30 days, mailed and to be mailed. */
export async function forecastInactive(sql: Sql, months: number, noticeDays: number): Promise<Forecast> {
  const period = sql`make_interval(months => ${months})`;
  const [n] = await sql<{ due: number; soon: number; notified: number; next: Date | null }[]>`
    select count(*) filter (where erase_after <= now())::int as due, count(*) filter (where erase_after <= now() + interval '30 days')::int as soon,
      count(*)::int as notified, min(erase_after) as next
    from account_inactivity_notices`;
  const [t] = await sql<{ n: number }[]>`
    select count(*)::int as n from accounts a
    where ${freeAccount(sql)} and ${lastUse(sql)} < now() - ${period} + make_interval(days => ${noticeDays + 30})
      and not exists (select 1 from account_inactivity_notices x where x.account_id = a.id)`;
  return {
    dueNow: n!.due,
    within30Days: n!.soon,
    nextAt: n!.next?.toISOString() ?? null,
    notified: n!.notified,
    toNotify30Days: t!.n,
  };
}
