import { mediaSources, type Participant } from "@academy/contracts";
import { mediaRoom, type MediaGrant } from "../../realtime/livekit.js";
import type { SessionRecord } from "./repo.js";

/**
 * What a participant may publish and where, derived from the database alone, so a new
 * token and a rights change while connected always agree (rules: `mediaSources`).
 * Data messages (whiteboard strokes) are for those who present in their room.
 */
export function grantFor(
  tenantId: string,
  session: Pick<SessionRecord, "id" | "breakoutsOpen">,
  p: Pick<Participant, "role" | "maySpeak" | "breakoutRoom">,
): MediaGrant {
  const breakout = session.breakoutsOpen ? p.breakoutRoom : null;
  const sources = mediaSources(p, session.breakoutsOpen);
  return { room: mediaRoom(tenantId, session.id, breakout), sources, data: sources.includes("screen_share") };
}
