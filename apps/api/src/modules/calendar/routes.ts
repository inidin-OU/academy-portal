/** Calendar routes (ADR 0091): each person's feed and the organisation's Outlook link. */
import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  SaveOutlookCalendarRequest,
  type CalendarFeedCreated,
  type MyCalendarView,
  type OutlookCalendarView,
} from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql } from "../../db/client.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { Config } from "../../config.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { calendarIcs } from "../../calendar/ics.js";
import { personEvents } from "../../calendar/entries.js";
import { OUTLOOK_PERMISSION, placeInOutlook } from "../../calendar/outlook.js";
import { productName } from "../../operator/operator.js";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const FeedParams = z.object({ tenant: z.uuid(), file: z.string().regex(/^[A-Za-z0-9_-]{32,64}\.ics$/) });

/** The services the calendar routes use. */
interface CalendarDeps {
  sql: Sql;
  keyring: Keyring;
  config: Config;
}

/** What the calendar route groups share, built once per registration. */
function calendarContext(app: FastifyInstance, { sql, keyring, config }: CalendarDeps) {
  const authed = { preHandler: [app.authenticate] };
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  const feedUrl = (tenantId: string, token: string) =>
    `${config.cell.apiUrl.replace(/\/$/, "")}/v1/calendar/feed/${tenantId}/${token}.ics`;
  return { sql, keyring, config, authed, admins, feedUrl };
}

type CalendarContext = ReturnType<typeof calendarContext>;

/** A person's own calendar and its subscribable feed. */
function registerMyCalendarRoutes(app: FastifyInstance, shared: CalendarContext): void {
  const { sql, config, authed, feedUrl } = shared;
  // ── My calendar ──
  app.get("/v1/me/calendar", authed, async (req): Promise<{ calendar: MyCalendarView }> => {
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const [f] = await tx<
        { createdAt: Date; lastReadAt: Date | null }[]
      >`select created_at, last_read_at from calendar_feeds where user_id = ${user.sub}`;
      const [o] =
        await tx`select 1 from outlook_calendars o join sso_connections c on c.id = o.connection_id and c.active where o.tenant_id = ${user.tid}`;
      return {
        calendar: {
          feed: f ? { createdAt: f.createdAt.toISOString(), lastReadAt: f.lastReadAt?.toISOString() ?? null } : null,
          outlook: !!o,
        },
      };
    });
  });

  /** Makes the feed's address, or a new one (the old address stops working). Shown once. */
  app.post("/v1/me/calendar/feed", authed, async (req): Promise<{ feed: CalendarFeedCreated }> => {
    const user = req.user;
    const token = randomBytes(32).toString("base64url");
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      await tx`insert into calendar_feeds (tenant_id, user_id, token_hash) values (${user.tid}, ${user.sub}, ${hash(token)})
        on conflict (tenant_id, user_id) do update set token_hash = excluded.token_hash, created_at = now(), last_read_at = null`;
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "calendar.feed_created" });
    });
    const url = feedUrl(user.tid, token);
    return { feed: { url, webcal: url.replace(/^https?:/, "webcal:") } };
  });

  app.delete("/v1/me/calendar/feed", authed, async (req) => {
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      await tx`delete from calendar_feeds where user_id = ${user.sub}`;
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "calendar.feed_removed" });
    });
    return { ok: true };
  });

  /**
   * The feed itself: no sign-in, the secret in the address decides. Calendar apps fetch it every
   * few hours. A suspended or erased membership gets nothing.
   */
  app.get("/v1/calendar/feed/:tenant/:file", async (req, reply) => {
    const parsed = FeedParams.safeParse(req.params);
    if (!parsed.success) throw notFound("calendar");
    const { tenant, file } = parsed.data;
    const body = await withTenant(sql, { tenantId: tenant }, async (tx) => {
      const [f] = await tx<{ userId: string; name: string }[]>`
        select f.user_id, u.name from calendar_feeds f join users u on u.id = f.user_id
        where f.token_hash = ${hash(file.slice(0, -4))} and u.erased_at is null and u.suspended_at is null`;
      if (!f) return null;
      await tx`update calendar_feeds set last_read_at = now() where user_id = ${f.userId} and (last_read_at is null or last_read_at < now() - interval '10 minutes')`;
      await tx`select set_config('app.user_id', ${f.userId}, true)`;
      const [org] = await tx<{ name: string }[]>`select name from tenants where id = ${tenant}`;
      return calendarIcs(await personEvents(tx, f.userId, config.webUrl), {
        method: "PUBLISH",
        name: org?.name ?? "Academy",
      });
    });
    if (!body) throw notFound("calendar");
    return reply
      .header("content-type", "text/calendar; charset=utf-8")
      .header("cache-control", "private, max-age=300")
      .header("content-disposition", 'inline; filename="academy.ics"')
      .send(body);
  });
}

/** The organisation's choice to write appointments straight into Outlook. */
function registerOutlookRoutes(app: FastifyInstance, shared: CalendarContext): void {
  const { sql, keyring, config, admins } = shared;
  // ── Outlook for the organisation ──
  const view = (tenantId: string): Promise<OutlookCalendarView> =>
    withTenant(sql, { tenantId }, async (tx) => {
      const connections = await tx<
        { id: string; name: string }[]
      >`select id, name from sso_connections where provider = 'microsoft' order by created_at`;
      const [o] = await tx<
        { connectionId: string; lastError: string | null; lastUsedAt: Date | null; updatedAt: Date }[]
      >`
      select connection_id, last_error, last_used_at, updated_at from outlook_calendars`;
      return {
        connections,
        setup: o
          ? {
              connectionId: o.connectionId,
              lastError: o.lastError,
              lastUsedAt: o.lastUsedAt?.toISOString() ?? null,
              updatedAt: o.updatedAt.toISOString(),
            }
          : null,
        permission: OUTLOOK_PERMISSION,
      };
    });

  app.get("/v1/admin/outlook", admins, async (req) => ({ outlook: await view(req.user.tid) }));

  app.put("/v1/admin/outlook", admins, async (req) => {
    const body = parseBody(SaveOutlookCalendarRequest, req.body);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [c] = await tx`select id from sso_connections where id = ${body.connectionId} and provider = 'microsoft'`;
      if (!c) throw notFound("Microsoft sign-in connection");
      await tx`insert into outlook_calendars (tenant_id, connection_id, updated_by) values (${req.user.tid}, ${body.connectionId}, ${req.user.sub})
        on conflict (tenant_id) do update set connection_id = excluded.connection_id, updated_by = excluded.updated_by, last_error = null, updated_at = now()`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "outlook.saved",
        details: { connectionId: body.connectionId },
      });
    });
    return { outlook: await view(req.user.tid) };
  });

  /** Stops writing to Outlook. Entries already there stay; changes then travel as invitations again. */
  app.delete("/v1/admin/outlook", admins, async (req) => {
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await tx`delete from outlook_calendars where tenant_id = ${req.user.tid}`;
      await tx`delete from outlook_events where tenant_id = ${req.user.tid}`;
      await audit(tx, { tenantId: req.user.tid, actorId: req.user.sub, action: "outlook.removed" });
    });
    return { ok: true };
  });

  /** Puts a short entry into the administrator's own Outlook calendar tomorrow and takes it out again. */
  app.post("/v1/admin/outlook/test", admins, async (req) => {
    const user = req.user;
    const start = new Date(Date.now() + 24 * 3600_000);
    start.setUTCMinutes(0, 0, 0);
    const event = {
      uid: `test-${user.sub}@academy`,
      title: `${await productName(sql)} ✓`,
      description: "",
      start,
      end: new Date(start.getTime() + 15 * 60_000),
      url: `${config.webUrl}/home`,
    };
    const deps = { sql, keyring, config };
    const made = await placeInOutlook(user.tid, user.sub, [event], { fresh: true }, deps);
    if (!made.size) {
      const [o] = await withTenant(
        sql,
        { tenantId: user.tid },
        (tx) => tx<{ lastError: string | null }[]>`select last_error from outlook_calendars`,
      );
      throw new HttpError(
        502,
        "integration_provider",
        `Microsoft Outlook: ${o?.lastError ?? "the entry could not be made"}`,
      );
    }
    await placeInOutlook(user.tid, user.sub, [{ ...event, cancelled: true }], { fresh: false }, deps);
    return { ok: true };
  });
}

/**
 * Appointments in people's calendars (ADR 0091): each person's feed, which calendar apps
 * subscribe to, and the organisation's choice to write appointments straight into Outlook.
 */
export async function calendarRoutes(app: FastifyInstance, deps: CalendarDeps) {
  const shared = calendarContext(app, deps);
  registerMyCalendarRoutes(app, shared);
  registerOutlookRoutes(app, shared);
}
