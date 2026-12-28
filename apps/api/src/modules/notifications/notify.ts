import type { FastifyBaseLogger } from "fastify";
import {
  topics,
  type GradeVerdict,
  type Locale,
  type MailedNotificationKind,
  type NotificationKind,
} from "@academy/contracts";
import type { Config } from "../../config.js";
import { companionRecord } from "../../companion/home.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import type { Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import { ignorePublishFailure } from "../../logging/ignored.js";

/** What an entry stores (ADR 0425): ids, titles and the verdict, never the feedback or the work. */
export interface NotificationData {
  /** Null for an entry that grades nothing (a lab environment that moved, ADR 0517). */
  verdict: GradeVerdict | null;
  title: string;
  courseTitle: string | null;
  path: string;
}

/** How many entries a person keeps, and for how long: older ones go when a new one comes. */
const KEEP = 200;
const KEEP_DAYS = 365;

export interface NotifyDeps {
  sql: Sql;
  hub: RealtimeHub;
  mailer: Mailer;
  config: Config;
  log?: FastifyBaseLogger;
}

/** A recorded entry, to `deliverNotification` once the transaction is committed. */
export interface PendingNotification {
  tenantId: string;
  userId: string;
  kind: NotificationKind;
  data: NotificationData;
}

/**
 * Records an entry in the person's own notifications, in the caller's transaction. None while
 * the person restricts reminders and notifications drawn from their learning data (ADR 0297):
 * then null, and nothing is mailed either.
 */
export async function recordNotification(tx: Tx, input: PendingNotification): Promise<PendingNotification | null> {
  const [row] = await tx<
    { restricted: boolean }[]
  >`select person_restricts(${input.userId}, 'reminders') as restricted`;
  if (row?.restricted) return null;
  await tx`
    insert into notifications (tenant_id, user_id, kind, data)
    values (${input.tenantId}, ${input.userId}, ${input.kind}, ${tx.json(input.data as never)})
  `;
  await tx`
    delete from notifications where user_id = ${input.userId} and (
      created_at < now() - make_interval(days => ${KEEP_DAYS})
      or id in (select id from notifications where user_id = ${input.userId} order by created_at desc offset ${KEEP})
    )
  `;
  return input;
}

/**
 * A platform account's own notification (ADR 0536), for what belongs to the account and no organisation (its
 * own lab projects). It is kept with the account's learner record in the personal academy (ADR 0352), made
 * on first use as the companion makes it: the person reads it in every session (notifications/routes.ts),
 * and it goes with that record (erasure, data export). The caller's transaction keeps its own organisation
 * context. Null without such a record (a single instance has no free learners, ADR 0269; a record suspended
 * or erased) and while the person restricts notifications.
 */
export async function recordAccountNotification(
  tx: Tx,
  academy: () => Promise<{ tenantId: string }>,
  accountId: string,
  entry: Omit<PendingNotification, "tenantId" | "userId">,
): Promise<PendingNotification | null> {
  const record = await companionRecord(tx as unknown as Sql, academy, accountId);
  if (!record) return null;
  const [was] = await tx<
    { tenantId: string }[]
  >`select coalesce(current_setting('app.tenant_id', true), '') as tenant_id`;
  await tx`select set_config('app.tenant_id', ${record.tenantId}, true)`;
  try {
    return await recordNotification(tx, { ...entry, tenantId: record.tenantId, userId: record.id });
  } finally {
    await tx`select set_config('app.tenant_id', ${was?.tenantId ?? ""}, true)`;
  }
}

/** Whether the person gets this kind by email: on unless they switched it off. */
export async function mailsKind(tx: Tx, userId: string, kind: MailedNotificationKind): Promise<boolean> {
  const [row] = await tx<
    { email: boolean }[]
  >`select email from notification_settings where user_id = ${userId} and kind = ${kind}`;
  return row?.email ?? true;
}

const MAILED: Partial<Record<NotificationKind, MailedNotificationKind>> = { submission_graded: "submission_graded" };

/**
 * After commit: tells the person's open tabs, and emails them when the kind is mailed and they
 * haven't switched it off. A lab task's decision is already mailed through its inbox thread.
 */
export async function deliverNotification(deps: NotifyDeps, n: PendingNotification | null): Promise<void> {
  if (!n) return;
  await deps.hub.publish(topics.user(n.tenantId, n.userId), { kind: "notification" }).catch(ignorePublishFailure);
  const mailed = MAILED[n.kind];
  if (!mailed) return;
  const to = await withTenant(deps.sql, { tenantId: n.tenantId }, async (tx) => {
    if (!(await mailsKind(tx, n.userId, mailed))) return null;
    const [u] = await tx<{ email: string; name: string; locale: Locale | null; organisation: string }[]>`
      select u.email, u.name, u.locale, t.name as organisation from users u join tenants t on t.id = u.tenant_id
      where u.id = ${n.userId} and u.erased_at is null and u.suspended_at is null and not person_restricts(u.id, 'reminders')
    `;
    return u ?? null;
  });
  if (!to) return;
  try {
    await deps.mailer.send(
      renderMail(mailed, to.locale, to.email, {
        tenantId: n.tenantId,
        name: to.name,
        organisation: to.organisation,
        link: `${deps.config.webUrl}${n.data.path}`,
        topic: n.data.title,
        when: n.data.verdict ?? undefined,
      }),
    );
  } catch (err) {
    deps.log?.warn({ err }, "notification email failed");
  }
}
