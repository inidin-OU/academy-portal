/** Routes for live sessions themselves and for registering people to them. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  CreateLiveSeriesRequest,
  CreateLiveSessionRequest,
  RegisterSelfRequest,
  UpdateLiveSessionRequest,
  type LiveSessionManagement,
} from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { can, requirePermission } from "../../auth/plugin.js";
import { canSee, led } from "./access.js";
import type { LiveContext } from "./context.js";
import { sendRegistrationMail, sendRescheduledMail } from "./mail.js";
import { changePlan } from "./plan-change.js";
import { scheduleSeries, scheduleSession } from "./planning.js";
import { broadcast } from "./push.js";
import { registerSelf, unregister } from "./registration.js";
import * as repo from "./repo.js";
import { IdParams } from "./schemas.js";
import { sessionView } from "./state.js";

/** Planning sessions and series: creating, changing, and the host's view with the invite link. */
export function sessionRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, config, mailer, authed } = c;

  app.post("/v1/live-sessions", { preHandler: [app.authenticate, requirePermission("teach")] }, async (req, reply) => {
    const body = parseBody(CreateLiveSessionRequest, req.body);
    if (body.kind === "in_person" && !body.location) throw new HttpError(400, "location_required", "enter a venue");
    if (body.kind === "in_person") body.recordingMode = "off";
    const { tid: tenantId, sub: userId } = req.user;
    // Selling is the organisation's decision, as for courses.
    if (body.priceCents !== null && !can(req.user, "manageFinance"))
      throw new HttpError(403, "price_admin_only", "only accounting sets prices");
    const session = await withTenant(sql, { tenantId, userId }, (tx) => scheduleSession(tx, req.user, body));
    return reply.status(201).send({ session });
  });

  /**
   * Plans a series: the same session on each date, linked so that one registration (and one
   * payment) covers them all.
   */
  app.post("/v1/live-series", { preHandler: [app.authenticate, requirePermission("teach")] }, async (req, reply) => {
    const body = parseBody(CreateLiveSeriesRequest, req.body);
    if (body.kind === "in_person" && !body.location) throw new HttpError(400, "location_required", "enter a venue");
    if (body.kind === "in_person") body.recordingMode = "off";
    const { tid: tenantId, sub: userId } = req.user;
    if (body.priceCents !== null && !can(req.user, "manageFinance"))
      throw new HttpError(403, "price_admin_only", "only accounting sets prices");
    const starts = [...body.starts].sort((a, b) => Date.parse(a) - Date.parse(b));
    const sessions = await withTenant(sql, { tenantId, userId }, (tx) => scheduleSeries(tx, req.user, body, starts));
    return reply.status(201).send({ sessions });
  });

  /** The host and admins change what was planned (until the session ends). */
  app.patch("/v1/live-sessions/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateLiveSessionRequest, req.body);
    const user = req.user;
    const { session, moved } = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx) =>
      changePlan(tx, user, id, body),
    );
    await broadcast(c, user.tid, id, { kind: "status", session });
    for (const person of moved?.people ?? []) {
      void sendRescheduledMail(mailer, config.webUrl, person, moved!.after, moved!.organisation).catch((err) =>
        c.log.error({ err }, "change mail failed"),
      );
    }
    return { session };
  });

  /** For the host and admins: the invite link's code, the registrations and the co-presenters. */
  app.get("/v1/live-sessions/:id/manage", authed, async (req): Promise<LiveSessionManagement> => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await led(tx, user, id);
      const registrations = await tx<
        (Omit<LiveSessionManagement["registrations"][number], "createdAt"> & { createdAt: Date })[]
      >`
        select r.user_id, u.name, u.email, r.source, r.created_at
        from live_registrations r join users u on u.id = r.user_id
        where r.session_id = ${id} and r.status = 'active' order by r.created_at
      `;
      const presenters = await tx<LiveSessionManagement["presenters"]>`
        select p.user_id, u.name from live_session_presenters p join users u on u.id = p.user_id where p.session_id = ${id} order by u.name
      `;
      return {
        inviteCode: s.inviteCode,
        registrations: registrations.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
        presenters: [...presenters],
      };
    });
  });

  /** A new invite link: the old one stops working (people already registered stay registered). */
  app.post("/v1/live-sessions/:id/invite-code", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      await led(tx, user, id);
      const [row] = await tx<{ inviteCode: string }[]>`
        update live_sessions set invite_code = replace(gen_random_uuid()::text, '-', '') where id = ${id} returning invite_code
      `;
      return { inviteCode: row!.inviteCode };
    });
  });
}

/** Registering for sessions, the trainers to choose as co-presenters, and the sessions one may see. */
export function registrationRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, config, mailer, authed } = c;

  /**
   * Signed-in people register themselves: for public sessions, with the invite link's code, or
   * for any session they may see. The confirmation email carries a calendar entry.
   */
  app.post("/v1/live-sessions/:id/register", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(RegisterSelfRequest, req.body ?? {});
    const user = req.user;
    const { s, isNew, person, organisation, dates } = await withTenant(
      sql,
      { tenantId: user.tid, userId: user.sub },
      (tx) => registerSelf(tx, user, id, body),
    );
    if (isNew) {
      void sendRegistrationMail(mailer, config.webUrl, {
        person,
        session: s,
        organisation,
        timeZone: body.timeZone,
        dates,
      }).catch((err) => c.log.error({ err }, "registration mail failed"));
    }
    return { registered: true };
  });

  /** Cancels one's own registration (for a series: for all its dates). */
  app.delete("/v1/live-sessions/:id/register", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx) => unregister(tx, user, id));
    return { registered: false };
  });

  /** Trainers who can be co-presenters. */
  app.get("/v1/live-sessions/trainers", { preHandler: [app.authenticate, requirePermission("teach")] }, async (req) => {
    const trainers = await withTenant(
      sql,
      { tenantId: req.user.tid, userId: req.user.sub },
      (tx) => tx<{ userId: string; name: string }[]>`
      select id as user_id, name from users where roles_can(roles, 'teach') and erased_at is null order by name
    `,
    );
    return { trainers: [...trainers] };
  });

  app.get("/v1/live-sessions", authed, async (req) => {
    const { courseId } = z.object({ courseId: z.uuid().optional() }).parse(req.query);
    const rows = await withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, (tx) =>
      repo.listSessions(tx, req.user.sub, courseId),
    );
    return { sessions: rows.filter((s) => canSee(s, req.user)).map(repo.toSession) };
  });

  /** Read-only view (no join): the summary page for ended sessions and the lobby before joining. */
  app.get("/v1/live-sessions/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx) => sessionView(tx, user, id));
  });
}
