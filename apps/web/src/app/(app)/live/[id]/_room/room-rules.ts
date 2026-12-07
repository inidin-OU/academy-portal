// Pure rules of the live room: what I may send, whom the mesh links me with, which media-server room
// I am in, and when recording asks me or starts by itself.
import { mediaSources, type LiveSessionState, type Participant, type TrackSource } from "@academy/contracts";

/**
 * What I may send. Through the media server: by role and rights, enforced there. Peer to
 * peer: only presenters and people in breakout rooms, as before.
 */
export function allowedSources(
  state: LiveSessionState | null,
  me: Participant | undefined,
  { live, sfu, inBreakout }: { live: boolean; sfu: boolean; inBreakout: boolean },
): TrackSource[] {
  if (!state || !me || state.session.status === "ended") return [];
  // Before the start, presenters see themselves in the green room (nothing is sent yet).
  if (!live) return me.role !== "attendee" ? ["camera", "microphone"] : [];
  if (sfu) return mediaSources(me, state.session.breakoutsOpen);
  // Peer to peer: presenters and people in breakout rooms send camera, microphone and screen.
  return inBreakout || me.onStage ? ["camera", "microphone", "screen_share", "screen_share_audio"] : [];
}

/**
 * Who to connect with: on the main stage, everyone links to the people on stage;
 * in a breakout room, everyone in the room links to everyone else.
 */
export function linkedPeers(
  state: LiveSessionState | null,
  me: Participant | undefined,
  present: Set<string>,
  { live, inBreakout }: { live: boolean; inBreakout: boolean },
): string[] {
  if (!state || !live || !me) return [];
  return state.participants
    .filter((p) => p.userId !== me.userId && present.has(p.userId))
    .filter((p) =>
      inBreakout ? p.breakoutRoom === me.breakoutRoom : p.breakoutRoom === null && (p.onStage || me.onStage),
    )
    .map((p) => p.userId);
}

/**
 * Media server: one connection per room (the main room, or one's breakout room). Rights
 * change on the server while connected, so going on stage needs no new connection.
 */
export function mediaRoomKeyOf(
  me: Participant | undefined,
  { sfu, live, removed, entered, inBreakout }: Record<"sfu" | "live" | "removed" | "entered" | "inBreakout", boolean>,
): string | null {
  return sfu && live && me && !removed && entered ? (inBreakout ? `breakout-${me.breakoutRoom}` : "main") : null;
}

/** Recording runs or is about to: whoever it would take in and who hasn't chosen is asked (late joiners too). */
export function consentDue(state: LiveSessionState | null, entered: boolean, live: boolean): boolean {
  return Boolean(
    state &&
    entered &&
    live &&
    state.recordingConsent.asked &&
    state.recordingConsent.decision === null &&
    (state.session.recordingNow || state.session.recordingRan || state.session.recordingMode === "auto") &&
    !state.session.hasRecording,
  );
}

/** Planned as "automatically": recording starts once the host is in the live session. */
export function autoRecordDue(state: LiveSessionState | null): boolean {
  return (
    !!state &&
    state.session.status === "live" &&
    state.session.recordingMode === "auto" &&
    !state.session.hasRecording &&
    state.session.hostId === state.me.userId
  );
}
