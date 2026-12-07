/** The people in a live session: who is in the room, joining it, and spreading them across breakout rooms. */
import type { Participant, ParticipantRole } from "@academy/contracts";
import type { Tx } from "../../../db/client.js";

/** The people in a session (not removed): host first, then presenters, then attendees by arrival. */
export async function participants(tx: Tx, sessionId: string): Promise<Participant[]> {
  return tx<Participant[]>`
    select p.user_id, u.name, p.role, p.on_stage, p.hand_raised, p.may_speak, p.breakout_room
    from live_participants p join users u on u.id = p.user_id
    where p.session_id = ${sessionId} and p.removed_at is null
    order by case p.role when 'host' then 0 when 'presenter' then 1 else 2 end, p.joined_at
  `;
}

/** Adds someone to a session; host and presenters start on the stage. Someone already in it stays as they are. */
export async function upsertParticipant(
  tx: Tx,
  tenantId: string,
  sessionId: string,
  userId: string,
  role: ParticipantRole,
): Promise<void> {
  await tx`
    insert into live_participants (tenant_id, session_id, user_id, role, on_stage)
    values (${tenantId}, ${sessionId}, ${userId}, ${role}, ${role !== "attendee"})
    on conflict (session_id, user_id) do nothing
  `;
}

/** Spreads people across rooms as evenly as possible, in a random order. */
export function assignRooms(userIds: string[], rooms: number, random: () => number = Math.random): Map<string, number> {
  const shuffled = [...userIds];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  return new Map(shuffled.map((id, i) => [id, (i % rooms) + 1]));
}
