import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  BreakoutTimerRequest,
  BroadcastRequest,
  MoveToRoomsRequest,
  OpenBreakoutsRequest,
  RenameRoomRequest,
  RoomBoardRequest,
  topics,
  WhiteboardScene as WhiteboardSceneSchema,
  type WhiteboardScene,
} from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { sceneWithAiMarks } from "../../media/scenes.js";
import { mediaRoom } from "../../realtime/livekit.js";
import { moderated } from "./access.js";
import { breakoutNumbers, inRoom, moveToRooms, openBreakouts } from "./breakouts.js";
import type { LiveContext } from "./context.js";
import { broadcast, pushParticipants, pushStatus } from "./push.js";
import { IdParams, RoomParams } from "./schemas.js";

/** Breakout rooms: opening them, moving people, naming rooms, the timer and messages to all rooms. */
export function breakoutRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, hub, authed, onMediaServer } = c;

  /**
   * Opens breakout rooms. With `distribute`, the attendees present are spread across them at
   * random; otherwise everyone stays in the main room and moderators move people. Moderators
   * stay in the main room (they can visit a room by moving themselves).
   */
  app.post("/v1/live-sessions/:id/breakouts", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(OpenBreakoutsRequest, req.body);
    const user = req.user;
    const present = new Set((await hub.members(topics.session(user.tid, id))).map((m) => m.userId));
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx) => openBreakouts(tx, user, id, body, present));
    await pushParticipants(c, user.tid, id);
    await pushStatus(c, user.tid, id);
    return { ok: true };
  });

  /**
   * Moves people into rooms or back to the main room (room null). Moderators move attendees
   * and themselves (to visit a room); the host and admins move anyone. Whoever changes room
   * is disconnected from the old one on the media server.
   */
  app.put("/v1/live-sessions/:id/breakouts/assignments", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { moves } = parseBody(MoveToRoomsRequest, req.body);
    const user = req.user;
    const left = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx) =>
      moveToRooms(tx, user, id, moves),
    );
    for (const m of left)
      await onMediaServer("move", (r) => r.removeParticipant(mediaRoom(user.tid, id, m.from), m.userId));
    await pushParticipants(c, user.tid, id);
    return { moved: left.length };
  });

  app.patch("/v1/live-sessions/:id/breakouts/rooms/:room", authed, async (req) => {
    const { id, room } = RoomParams.parse(req.params);
    const { name } = parseBody(RenameRoomRequest, req.body);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      await moderated(tx, user, id);
      const res = await tx`update live_breakout_rooms set name = ${name} where session_id = ${id} and number = ${room}`;
      if (!res.count) throw notFound("room");
    });
    await pushStatus(c, user.tid, id);
    return { ok: true };
  });

  /** A moderator sets the time left anew (5 more minutes), or lets the rooms run until closed. */
  app.patch("/v1/live-sessions/:id/breakouts", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { minutes } = parseBody(BreakoutTimerRequest, req.body);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await moderated(tx, user, id);
      if (!s.breakoutsOpen) throw new HttpError(409, "breakouts_closed", "open breakout rooms first");
      await tx`update live_sessions set breakouts_end_at = ${minutes ? tx`now() + make_interval(mins => ${minutes})` : null} where id = ${id}`;
    });
    await pushStatus(c, user.tid, id);
    return { ok: true };
  });

  /** A message from a moderator to every breakout room (e.g. "5 minutes left"). */
  app.post("/v1/live-sessions/:id/breakouts/broadcast", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { text } = parseBody(BroadcastRequest, req.body);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await moderated(tx, user, id);
      if (!s.breakoutsOpen) throw new HttpError(409, "breakouts_closed", "open breakout rooms first");
    });
    await broadcast(c, user.tid, id, { kind: "breakout_message", text, from: user.name });
    return { ok: true };
  });
}

/** A breakout room's own whiteboard, and closing the rooms. */
export function roomBoardRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, config, authed } = c;

  /** Opens (creating it the first time) or closes the room's shared whiteboard on its stage. */
  app.post("/v1/live-sessions/:id/breakouts/rooms/:room/board", authed, async (req) => {
    const { id, room } = RoomParams.parse(req.params);
    const { open } = parseBody(RoomBoardRequest, req.body);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const { s, r } = await inRoom(tx, user, id, room);
      let whiteboardId = r.whiteboardId;
      if (open && !whiteboardId) {
        const title = `${s.title} – ${r.name ?? `#${room}`}`.slice(0, 200);
        const [w] = await tx<
          { id: string }[]
        >`insert into whiteboards (tenant_id, title, created_by) values (${user.tid}, ${title}, ${s.hostId}) returning id`;
        whiteboardId = w!.id;
      }
      await tx`update live_breakout_rooms set board_open = ${open}, whiteboard_id = ${whiteboardId} where session_id = ${id} and number = ${room}`;
    });
    await pushStatus(c, user.tid, id);
    return { ok: true };
  });

  app.get("/v1/live-sessions/:id/breakouts/rooms/:room/board", authed, async (req) => {
    const { id, room } = RoomParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const { r } = await inRoom(tx, user, id, room);
      if (!r.whiteboardId) throw notFound("whiteboard");
      const [w] = await tx<{ scene: WhiteboardScene }[]>`select scene from whiteboards where id = ${r.whiteboardId}`;
      return { whiteboardId: r.whiteboardId, scene: w?.scene ?? { elements: [], appState: {}, files: {} } };
    });
  });

  /** Everyone in the room saves the board as they draw (it stays with the trainers' boards afterwards). */
  app.put(
    "/v1/live-sessions/:id/breakouts/rooms/:room/board",
    { ...authed, bodyLimit: 25 * 1024 * 1024 },
    async (req) => {
      const { id, room } = RoomParams.parse(req.params);
      const { scene } = parseBody(z.object({ scene: WhiteboardSceneSchema }), req.body);
      const user = req.user;
      await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
        const { r } = await inRoom(tx, user, id, room);
        if (!r.whiteboardId) throw notFound("whiteboard");
        // Pictures a model made keep their mark, and new ones are read (ADR 0320).
        const kept = await sceneWithAiMarks(tx, config, r.whiteboardId, scene, false);
        await tx`update whiteboards set scene = ${tx.json(kept as never)}, updated_at = now() where id = ${r.whiteboardId}`;
      });
      return { ok: true };
    },
  );

  app.delete("/v1/live-sessions/:id/breakouts", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const breakouts = await breakoutNumbers(sql, user.tid, id);
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      await moderated(tx, user, id);
      await tx`update live_participants set breakout_room = null where session_id = ${id}`;
      await tx`update live_sessions set breakouts_open = false, breakouts_end_at = null where id = ${id}`;
      await tx`delete from live_breakout_rooms where session_id = ${id}`;
    });
    await pushParticipants(c, user.tid, id);
    await pushStatus(c, user.tid, id);
    // Disconnects everyone from the breakout rooms; their browsers rejoin the main room.
    await c.closeRooms(user.tid, id, breakouts, false);
    return { ok: true };
  });
}
