import type { Locale } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";
import { renderMail } from "../mail/templates.js";
import { mailDay } from "../notices/texts.js";
import { eraseMembership, type EraseDeps } from "./erase.js";
import { userZoneSql } from "../time/deadlines.js";

/*
 * People from a foreign LMS are ephemeral (ADR 0429, point 4): a guest lives as long as the launch.
 * `users.lms_guest_until` marks a guest and says when they go: 24 hours after each launch, at once
 * after a cmi5 "terminated", a quarter of an hour after the LTI grade of a completed course went
 * back. The sweep (every ten minutes, on the owner connection) erases them like any membership
 * (erasure log, replay after a restore); only counts without a person remain.
 *
 * People an LMS made before this record (point 5) wait with `infinity` until their organisation's
 * administrators were told by mail (table `lms_guest_notices`), then go 30 days later.
 */

/** How long a guest lives after a launch: longer than any session (JWT_TTL, 8 h). */
export const GUEST_HOURS = 24;
/** How long a guest whose LTI course is complete still sees it before they go. */
export const AFTER_COMPLETION_MINUTES = 15;
/** How long earlier LMS people stay after their administrators were told. */
export const NOTICE_DAYS = 30;
/** At most this many guests per sweep: an erasure is a large transaction. */
const PER_SWEEP = 100;
const MAIL_TRIES = 5;

/** A launch: the guest lives on for GUEST_HOURS from now. */
export async function guestLaunched(tx: Tx, userId: string): Promise<void> {
  await tx`update users set lms_guest_until = now() + make_interval(hours => ${GUEST_HOURS}) where id = ${userId} and erased_at is null`;
}

/** The launch is over (cmi5 terminated, LTI course complete): the guest goes after `minutes`. */
export async function guestDone(sql: Sql | Tx, userId: string, minutes = 0): Promise<void> {
  await sql`
    update users set lms_guest_until = least(lms_guest_until, now() + make_interval(mins => ${minutes}))
    where id = ${userId} and lms_guest_until is not null and erased_at is null`;
}

type SweepDeps = EraseDeps & { mailer: NonNullable<EraseDeps["mailer"]>; config: NonNullable<EraseDeps["config"]> };

/** Tells administrators about earlier LMS people, then erases the guests whose time is up. */
export async function sweepLmsGuests(deps: SweepDeps): Promise<{ erased: number; failed: number }> {
  await mailGuestNotices(deps);
  const due = await deps.sql<{ id: string; tenantId: string }[]>`
    select id, tenant_id from users
    where lms_guest_until < now() and erased_at is null and account_id is null
    order by lms_guest_until limit ${PER_SWEEP}`;
  let erased = 0;
  let failed = 0;
  for (const g of due) {
    try {
      await eraseMembership(deps, g.tenantId, g.id, { id: null });
      erased++;
    } catch (err) {
      failed++;
      deps.log?.error({ err, userId: g.id }, "erasing a guest from an LMS failed");
    }
  }
  return { erased, failed };
}

/**
 * One mail per organisation to its administrators: how many earlier LMS people go, and on which day.
 * Their 30 days start with it. A mail the server keeps refusing is given up after MAIL_TRIES: erasing
 * is what the law asks for, telling is a courtesy.
 */
async function mailGuestNotices(deps: SweepDeps): Promise<void> {
  const { sql, mailer, config } = deps;
  const open = await sql<{ tenantId: string; guests: number; attempts: number }[]>`
    select tenant_id, guests, attempts from lms_guest_notices where mailed_at is null`;
  for (const n of open) {
    const day = new Date(Date.now() + NOTICE_DAYS * 86_400_000);
    const [t] = await sql<{ name: string }[]>`select name from tenants where id = ${n.tenantId}`;
    const admins = await sql<{ email: string; name: string; locale: Locale | null; zone: string }[]>`
      select email, name, locale, ${userZoneSql(sql, "users.id")} as zone from users
      where tenant_id = ${n.tenantId} and roles && array['global_admin', 'org_admin'] and erased_at is null and suspended_at is null
        and email not like '%.invalid'`;
    let sent = true;
    try {
      for (const a of admins) {
        await mailer.send(
          renderMail("lms_guests_erasure", a.locale, a.email, {
            name: a.name || a.email,
            organisation: t?.name ?? "",
            count: n.guests,
            when: mailDay(day, a.locale, a.zone),
            link: `${config.webUrl}/admin/people`,
          }),
        );
      }
    } catch (err) {
      sent = false;
      deps.log?.warn({ err, tenantId: n.tenantId }, "the mail about erasing earlier LMS people failed");
    }
    if (!sent && n.attempts + 1 < MAIL_TRIES) {
      await sql`update lms_guest_notices set attempts = attempts + 1 where tenant_id = ${n.tenantId}`;
      continue;
    }
    await sql.begin(async (tx) => {
      await tx`update lms_guest_notices set mailed_at = now(), erase_after = ${day}, attempts = attempts + ${sent ? 0 : 1} where tenant_id = ${n.tenantId}`;
      await tx`update users set lms_guest_until = ${day} where tenant_id = ${n.tenantId} and lms_guest_until = 'infinity' and erased_at is null`;
    });
  }
}
