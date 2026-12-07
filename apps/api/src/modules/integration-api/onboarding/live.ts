/**
 * The onboarding routes for live sessions: read the organisation's sessions, register a person and cancel the
 * registration. Mentoring calls are never part of them.
 */
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { IntegrationAttendee, IntegrationLiveQuery, IntegrationLiveSession, type Locale } from "@academy/contracts";
import { audit } from "../../../compliance/audit.js";
import { HttpError, notFound } from "../../../errors.js";
import * as live from "../../live/repo.js";
import { completeWaitlistBooking, leaveWaitlist, reconcileWaitlist } from "../../live/waitlist.js";
import { sendRegistrationMail } from "../../live/mail.js";
import { lockLive } from "../../live/logistics-common.js";
import { integrationActor, withIntegrationTenant as withTenant, actorAudit } from "../auth.js";
import { documented } from "../openapi.js";
import { PersonParams, after, iso, page, person, secured, type OnboardingContext } from "./shared.js";

const liveView = (s: Record<string, unknown>) =>
  IntegrationLiveSession.parse({ ...s, scheduledStart: iso(s.scheduledStart as Date) });

/** Registers the live session list, then registering a person, then cancelling a registration. */
export function registerLive(app: FastifyInstance, ctx: OnboardingContext) {
  registerLiveList(app, ctx);
  registerAttendance(app, ctx);
  registerCancellation(app, ctx);
}

/** The paged list of the organisation's live sessions with their active registrations. */
function registerLiveList(app: FastifyInstance, { deps }: OnboardingContext) {
  app.get(
    "/v1/integration-api/live-sessions",
    documented("Read the organisation's live sessions", {
      query: IntegrationLiveQuery,
      response: z.object({ items: z.array(IntegrationLiveSession), next: z.uuid().nullable() }),
      security: secured("live:read"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "live:read");
      if (!actor) return;
      const q = IntegrationLiveQuery.parse(req.query);
      return withTenant(deps.sql, actor, async (tx) => {
        // Mentoring calls belong to their two people, not to the organisation's sessions.
        const rows = await tx`
        select s.id, s.title, s.course_id, s.status, s.scheduled_start, s.duration_minutes, s.visibility, s.capacity,
          (select count(*)::int from live_registrations g where g.session_id = s.id and g.status = 'active') as registrations
        from live_sessions s where s.mentoring_workspace_id is null
          and (${q.from ?? null}::timestamptz is null or s.scheduled_start >= ${q.from ?? null}::timestamptz)
          and (${after(q.after)}::uuid is null or s.id > ${after(q.after)}::uuid) order by s.id limit ${q.limit + 1}`;
        return page(rows.map(liveView), q.limit);
      });
    },
  );
}

/** Registers a person for a session or its whole series; a new registration is audited and mailed. */
function registerAttendance(app: FastifyInstance, { deps }: OnboardingContext) {
  app.put(
    "/v1/integration-api/live-sessions/:id/attendees/:personId",
    documented("Register a person for a live session (for a series: all its dates)", {
      response: IntegrationAttendee,
      security: secured("live:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "live:write");
      if (!actor) return;
      const { id, personId } = PersonParams.parse(req.params);
      const out = await withTenant(deps.sql, actor, async (tx) => {
        await person(tx, personId);
        const s = await live.getSession(tx, id, personId);
        if (!s || s.mentoringWorkspaceId) throw notFound("live session");
        // An invitation list is kept by its trainer; a paid session is booked through checkout.
        if (s.invitees) throw new HttpError(409, "session_private", "this session has its own invitation list");
        if (s.priceCents !== null && !s.viewerRegistered)
          throw new HttpError(402, "payment_required", "this session has to be booked first");
        if (!s.courseAccessible)
          throw new HttpError(403, "course_access", "this person may not take the session's course");
        const isNew = await live.register(tx, { s, userId: personId, source: "invite" }).catch((err: unknown) => {
          if (err instanceof live.RegistrationError)
            throw new HttpError(
              409,
              err.code,
              err.code === "full"
                ? "this session is fully booked"
                : err.code === "cancelled"
                  ? "this session was cancelled"
                  : "this session has ended",
            );
          throw err;
        });
        await completeWaitlistBooking(tx, s, personId);
        await reconcileWaitlist(tx, s);
        const [p] = await tx<
          { id: string; email: string; name: string; locale: Locale | null }[]
        >`select id, email, name, locale from users where id = ${personId}`;
        const [org] = await tx<{ name: string }[]>`select name from tenants where id = ${actor.tenantId}`;
        const dates = (await live.seriesSessions(tx, s)).filter((d) => d.status === "scheduled" || d.status === "live");
        if (isNew)
          await audit(tx, {
            ...actorAudit(actor),
            action: "live.registered",
            target: `live-session:${id}`,
            details: { ...actorAudit(actor).details, userId: personId },
          });
        return { isNew, s, person: p!, organisation: org!.name, dates };
      });
      if (out.isNew)
        void sendRegistrationMail(deps.mailer, deps.config.webUrl, {
          person: out.person,
          session: out.s,
          organisation: out.organisation,
          timeZone: null,
          dates: out.dates,
        }).catch((err) => app.log.error({ err }, "registration mail failed"));
      return { sessionId: id, personId, changed: out.isNew };
    },
  );
}

/** Cancels a person's registration for a session or its whole series and takes them off its waiting list. */
function registerCancellation(app: FastifyInstance, { deps }: OnboardingContext) {
  app.delete(
    "/v1/integration-api/live-sessions/:id/attendees/:personId",
    documented("Cancel a person's registration (for a series: all its dates)", {
      response: IntegrationAttendee,
      security: secured("live:write"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "live:write");
      if (!actor) return;
      const { id, personId } = PersonParams.parse(req.params);
      const changed = await withTenant(deps.sql, actor, async (tx) => {
        await lockLive(tx, actor.tenantId);
        const s = await live.getSession(tx, id, personId);
        if (!s || s.mentoringWorkspaceId) throw notFound("live session");
        const rows = await tx`
        update live_registrations set status = 'cancelled', cancelled_at = now()
        where user_id = ${personId} and status = 'active'
          and session_id in (select x.id from live_sessions s join live_sessions x on x.id = s.id or (s.series_id is not null and x.series_id = s.series_id) where s.id = ${id})`;
        await leaveWaitlist(tx, s, personId, true);
        if (rows.count)
          await audit(tx, {
            ...actorAudit(actor),
            action: "live.unregistered",
            target: `live-session:${id}`,
            details: { ...actorAudit(actor).details, userId: personId },
          });
        return rows.count > 0;
      });
      return { sessionId: id, personId, changed };
    },
  );
}
