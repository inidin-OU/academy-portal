import type { FastifyInstance } from "fastify";
import type { MediaToken } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { assertLiveRoomFits } from "../../billing/plans.js";
import { joinToken } from "../../realtime/livekit.js";
import { led, requireLive, visible } from "./access.js";
import { breakoutNumbers } from "./breakouts.js";
import type { LiveContext } from "./context.js";
import { cancelSession, endSession, joinSession } from "./lifecycle.js";
import { sendCancelledMail } from "./mail.js";
import { grantFor } from "./media.js";
import { pushParticipants, pushStatus } from "./push.js";
import * as repo from "./repo.js";
import { IdParams } from "./schemas.js";

/** Joining the room and its media server, and the session's course of events: calling it off, starting and ending it. */
export function roomRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, config, mailer, authed, rooms } = c;

  /** Joins (idempotently) and returns the full room state. */
  app.post("/v1/live-sessions/:id/join", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    // The plan's room size (ADR 0098); people already in the room and its host always get back in.
    await assertLiveRoomFits(sql, user.tid, id, user.sub);
    const { result, isNew } = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx) =>
      joinSession(c, tx, user, id),
    );
    if (isNew) await pushParticipants(c, user.tid, id);
    return result;
  });

  /** A token for the media server: the main room, or one's breakout room, with one's current rights. */
  app.post("/v1/live-sessions/:id/media-token", authed, async (req): Promise<MediaToken> => {
    // Not in the last half hour before a maintenance lock (ADR 0284).
    await app.maintenance?.assertNoNewWork();
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    if (!rooms.available)
      throw new HttpError(409, "no_media_server", "this server has no media server; use the peer-to-peer transport");
    return withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await visible(tx, user, id);
      requireLive(s);
      const me = (await repo.participants(tx, id)).find((p) => p.userId === user.sub);
      if (!me) throw new HttpError(409, "not_joined", "join the session first");
      if (s.kind === "in_person")
        throw new HttpError(409, "in_person_session", "this session takes place at its venue");
      const grant = grantFor(user.tid, s, me);
      const lk = await rooms.forToken(tx, id);
      return {
        url: lk.url,
        token: joinToken(lk, { identity: user.sub, name: user.name }, grant),
        room: grant.room,
        sources: grant.sources,
      };
    });
  });

  /**
   * The host or an admin calls a planned session off. It stays, with its registrations; everyone
   * registered gets an email whose calendar file removes the entry. Paid registrations are
   * counted, for the refunds (Admin → Sales). Other dates of a series go on.
   */
  app.post("/v1/live-sessions/:id/cancel", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const { s, people, organisation, refundsDue } = await withTenant(
      sql,
      { tenantId: user.tid, userId: user.sub },
      (tx) => cancelSession(tx, user, id),
    );
    for (const person of people) {
      void sendCancelledMail(mailer, config.webUrl, person, s, organisation).catch((err) =>
        c.log.error({ err }, "cancellation mail failed"),
      );
    }
    await pushStatus(c, user.tid, id);
    return { cancelled: true, notified: people.length, refundsDue };
  });

  app.post("/v1/live-sessions/:id/start", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await led(tx, user, id);
      if (s.status === "cancelled") throw new HttpError(409, "cancelled", "this session was cancelled");
      if (s.status !== "scheduled") throw new HttpError(409, "already_started", "the session has already started");
      await tx`update live_sessions set status = 'live', started_at = now() where id = ${id}`;
      await appendEvent(
        tx,
        user.tid,
        "session.started",
        { sessionId: id, title: s.title, courseId: s.courseId, ...(s.invitees ? { private: true } : {}) },
        `live-sessions/${id}`,
      );
    });
    await pushStatus(c, user.tid, id);
    return { ok: true };
  });

  app.post("/v1/live-sessions/:id/end", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const breakouts = await breakoutNumbers(sql, user.tid, id);
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx) => endSession(tx, user, id));
    await pushStatus(c, user.tid, id);
    await pushParticipants(c, user.tid, id);
    await c.closeRooms(user.tid, id, breakouts, true);
    return { ok: true };
  });
}
