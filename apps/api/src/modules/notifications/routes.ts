import type { FastifyInstance } from "fastify";
import {
  MailedNotificationKind,
  MarkNotificationsRead,
  SaveNotificationSettings,
  type NotificationKind,
  type NotificationSettingsView,
  type NotificationsList,
  type NotificationView,
} from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import { findCompanionRecord } from "../../companion/home.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { parseBody } from "../../errors.js";
import type { NotificationData } from "./notify.js";
import { mailsKind } from "./notify.js";

interface Row {
  id: string;
  kind: NotificationKind;
  data: NotificationData;
  createdAt: Date;
  readAt: Date | null;
}

const view = (r: Row): NotificationView => ({
  id: r.id,
  kind: r.kind,
  createdAt: r.createdAt.toISOString(),
  readAt: r.readAt?.toISOString() ?? null,
  verdict: r.data.verdict ?? null,
  title: r.data.title,
  courseTitle: r.data.courseTitle ?? null,
  path: r.data.path,
});

/**
 * The signed-in person's own notifications (ADR 0425): newest first, read and unread, and which
 * kinds also come by email. Only ever the caller's own entries.
 */
export async function notificationRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const authed = { preHandler: [app.authenticate] };
  // A platform account's own session too (ADR 0536): it reads its learner record's entries.
  const anyone = { preHandler: [app.authenticateAccount] };

  /**
   * Whose entries a session reads: in an organisation the membership's; in a platform account's own session
   * those of its learner record in the personal academy (ADR 0352, 0536), never made here. Null: none yet.
   */
  const whose = async (user: Claims): Promise<{ tenantId: string; userId: string } | null> =>
    user.kind === "account" || !user.tid
      ? findCompanionRecord(sql, user.acc ?? user.sub)
      : { tenantId: user.tid, userId: user.sub };

  const unread = async (tx: Tx, userId: string) => {
    const [r] = await tx<
      { n: number }[]
    >`select count(*)::int as n from notifications where user_id = ${userId} and read_at is null`;
    return r?.n ?? 0;
  };

  const settings = async (tx: Tx, user: Claims): Promise<NotificationSettingsView> => {
    const email = {} as NotificationSettingsView["email"];
    for (const kind of MailedNotificationKind.options) email[kind] = await mailsKind(tx, user.sub, kind);
    return { email };
  };

  app.get("/v1/notifications", anyone, async (req): Promise<NotificationsList> => {
    const me = await whose(req.user);
    if (!me) return { notifications: [], unread: 0 };
    return withTenant(sql, { tenantId: me.tenantId }, async (tx) => {
      const rows = await tx<Row[]>`
        select id, kind, data, created_at, read_at from notifications where user_id = ${me.userId} order by created_at desc limit 50
      `;
      return { notifications: rows.map(view), unread: await unread(tx, me.userId) };
    });
  });

  app.post("/v1/notifications/read", anyone, async (req): Promise<{ unread: number }> => {
    const body = parseBody(MarkNotificationsRead, req.body ?? {});
    const me = await whose(req.user);
    if (!me) return { unread: 0 };
    return withTenant(sql, { tenantId: me.tenantId }, async (tx) => {
      await tx`
        update notifications set read_at = now()
        where user_id = ${me.userId} and read_at is null ${body.ids ? tx`and id = any(${body.ids}::uuid[])` : tx``}
      `;
      return { unread: await unread(tx, me.userId) };
    });
  });

  app.get("/v1/notifications/settings", authed, async (req): Promise<NotificationSettingsView> => {
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, (tx) => settings(tx, user));
  });

  app.put("/v1/notifications/settings", authed, async (req): Promise<NotificationSettingsView> => {
    const body = parseBody(SaveNotificationSettings, req.body);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      for (const [kind, email] of Object.entries(body.email)) {
        if (email === undefined) continue;
        await tx`
          insert into notification_settings (tenant_id, user_id, kind, email) values (${user.tid}, ${user.sub}, ${kind}, ${email})
          on conflict (tenant_id, user_id, kind) do update set email = excluded.email
        `;
      }
      return settings(tx, user);
    });
  });
}
