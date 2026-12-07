import type { z } from "zod";
import type { MoveToRoomsRequest, OpenBreakoutsRequest } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, forbidden, notFound } from "../../errors.js";
import type { Claims } from "../../auth/plugin.js";
import { isModerator, moderated, requireLive, visible } from "./access.js";
import * as repo from "./repo.js";

/** The numbers of the breakout rooms people are in now. */
export const breakoutNumbers = async (sql: Sql, tenantId: string, sessionId: string) => [
  ...new Set(
    (await withTenant(sql, { tenantId, system: true }, (tx) => repo.participants(tx, sessionId)))
      .map((p) => p.breakoutRoom)
      .filter((n): n is number => n !== null),
  ),
];

/** The open rooms, for checks (empty while breakouts are closed). */
export const roomsOf = (s: repo.SessionRecord) => (s.breakoutsOpen ? s.breakoutRooms : []);

/** People in the room, and moderators, work on a room's board. */
export async function inRoom(tx: Tx, user: Claims, id: string, room: number) {
  const s = await visible(tx, user, id);
  requireLive(s);
  const r = roomsOf(s).find((x) => x.number === room);
  if (!r) throw notFound("room");
  const me = (await repo.participants(tx, id)).find((p) => p.userId === user.sub);
  const moderator = isModerator(s, user) || me?.role === "presenter";
  if (!moderator && me?.breakoutRoom !== room) throw forbidden();
  return { s, r };
}

/**
 * Opens the rooms; with `distribute`, the attendees present (`present`) are spread across them at
 * random, at least two per room.
 */
export async function openBreakouts(
  tx: Tx,
  user: Claims,
  id: string,
  { rooms, distribute, minutes }: z.infer<typeof OpenBreakoutsRequest>,
  present: Set<string>,
) {
  const s = await moderated(tx, user, id);
  requireLive(s);
  let count = rooms;
  await tx`update live_participants set breakout_room = null where session_id = ${id}`;
  if (distribute) {
    const candidates = (await repo.participants(tx, id))
      .filter((p) => present.has(p.userId) && p.role === "attendee")
      .map((p) => p.userId);
    if (candidates.length < 2)
      throw new HttpError(409, "too_few", "at least two attendees must be present for breakouts");
    count = Math.min(rooms, Math.floor(candidates.length / 2) || 1);
    for (const [userId, room] of repo.assignRooms(candidates, count)) {
      await tx`update live_participants set breakout_room = ${room} where session_id = ${id} and user_id = ${userId}`;
    }
  }
  await tx`delete from live_breakout_rooms where session_id = ${id}`;
  for (let n = 1; n <= count; n++)
    await tx`insert into live_breakout_rooms (tenant_id, session_id, number) values (${user.tid}, ${id}, ${n})`;
  await tx`
    update live_sessions set breakouts_open = true,
      breakouts_end_at = ${minutes ? tx`now() + make_interval(mins => ${minutes})` : null}
    where id = ${id}
  `;
}

/**
 * Moves people into rooms or back to the main room; returns who changed room and the room they
 * left.
 */
export async function moveToRooms(
  tx: Tx,
  user: Claims,
  id: string,
  moves: z.infer<typeof MoveToRoomsRequest>["moves"],
) {
  const s = await moderated(tx, user, id);
  requireLive(s);
  const rooms = new Set(roomsOf(s).map((r) => r.number));
  if (!rooms.size) throw new HttpError(409, "breakouts_closed", "open breakout rooms first");
  const people = new Map((await repo.participants(tx, id)).map((p) => [p.userId, p]));
  const changed: { userId: string; from: number | null }[] = [];
  for (const m of moves) {
    const p = people.get(m.userId);
    if (!p) throw notFound("participant");
    if (m.room !== null && !rooms.has(m.room)) throw new HttpError(400, "no_such_room", "that room doesn't exist");
    const self = m.userId === user.sub;
    if (!self && p.role !== "attendee" && !isModerator(s, user)) throw forbidden();
    if (p.breakoutRoom === m.room) continue;
    await tx`update live_participants set breakout_room = ${m.room}, hand_raised = false where session_id = ${id} and user_id = ${m.userId}`;
    changed.push({ userId: m.userId, from: p.breakoutRoom });
  }
  return changed;
}
