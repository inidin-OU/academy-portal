import type { FastifyInstance } from "fastify";
import { MuteRequest, SpeakRequest } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { moderate } from "./access.js";
import type { LiveContext } from "./context.js";
import { grantFor } from "./media.js";
import { stopPresenting } from "./presenting.js";
import { pushParticipants, tellEveryone } from "./push.js";
import { ParticipantParams } from "./schemas.js";

/** Moderators act on people in the room: the right to speak, muting, the camera, removing them. */
export function moderationRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, authed, onMediaServer, syncGrants } = c;

  /** Lets an attendee use their microphone, or takes that right away (which mutes them). */
  app.post("/v1/live-sessions/:id/participants/:userId/speak", authed, async (req) => {
    const { id, userId } = ParticipantParams.parse(req.params);
    const { allowed } = parseBody(SpeakRequest, req.body);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const { target } = await moderate(tx, user, id, userId);
      if (target.role !== "attendee") throw new HttpError(409, "always_speaks", "presenters may always speak");
      await tx`
        update live_participants set may_speak = ${allowed}, hand_raised = case when ${allowed} then false else hand_raised end
        where session_id = ${id} and user_id = ${userId}
      `;
    });
    await syncGrants(user.tid, id, [userId]);
    await pushParticipants(c, user.tid, id);
    await tellEveryone(c, user.tid, id, userId, allowed ? "speak_allowed" : "speak_revoked");
    return { ok: true };
  });

  /** Mutes someone's microphone now. With `lock`, they also lose the right to unmute themselves. */
  app.post("/v1/live-sessions/:id/participants/:userId/mute", authed, async (req) => {
    const { id, userId } = ParticipantParams.parse(req.params);
    const { lock } = parseBody(MuteRequest, req.body ?? {});
    const user = req.user;
    const { s, target } = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const found = await moderate(tx, user, id, userId);
      if (lock && found.target.role === "attendee")
        await tx`update live_participants set may_speak = false where session_id = ${id} and user_id = ${userId}`;
      return found;
    });
    await onMediaServer("mute", (r) => r.muteSources(grantFor(user.tid, s, target).room, userId, ["microphone"]));
    if (lock) {
      await syncGrants(user.tid, id, [userId]);
      await pushParticipants(c, user.tid, id);
    }
    await tellEveryone(c, user.tid, id, userId, "muted");
    return { ok: true };
  });

  /** Switches someone's camera off. Only they can switch it on again; moderators never can. */
  app.post("/v1/live-sessions/:id/participants/:userId/camera-off", authed, async (req) => {
    const { id, userId } = ParticipantParams.parse(req.params);
    const user = req.user;
    const { s, target } = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx) =>
      moderate(tx, user, id, userId),
    );
    await onMediaServer("camera off", (r) => r.muteSources(grantFor(user.tid, s, target).room, userId, ["camera"]));
    await tellEveryone(c, user.tid, id, userId, "camera_off");
    return { ok: true };
  });

  /** Removes someone from the session for good: disconnected now, refused when they come back. */
  app.post("/v1/live-sessions/:id/participants/:userId/remove", authed, async (req) => {
    const { id, userId } = ParticipantParams.parse(req.params);
    const user = req.user;
    const { s, target } = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const found = await moderate(tx, user, id, userId);
      await tx`
        update live_participants set removed_at = now(), removed_by = ${user.sub}, on_stage = false, hand_raised = false,
          may_speak = false, role = 'attendee', breakout_room = null
        where session_id = ${id} and user_id = ${userId}
      `;
      return found;
    });
    await tellEveryone(c, user.tid, id, userId, "removed");
    await onMediaServer("remove", (r) => r.removeParticipant(grantFor(user.tid, s, target).room, userId));
    await pushParticipants(c, user.tid, id);
    await stopPresenting(c, user.tid, id, userId);
    return { ok: true };
  });
}
