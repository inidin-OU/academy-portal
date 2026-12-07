/** How a live room's audio and video travel: the media setup, who may publish what, tokens and signaling. */
import type { Participant } from "./sessions";

/**
 * How a room's audio and video travel. `livekit`: through the organisation's own media
 * server (SFU), which also enforces who may publish what; the browser asks for a token
 * with `POST /v1/live-sessions/:id/media-token`. `mesh`: peer to peer, for setups without
 * a media server (small rooms only), relayed through our own TURN server only, so participants
 * never see each other's address (ADR 0334, LR3). `none`: no media server and no TURN server, so
 * the room carries no audio or video (chat, questions and boards still work).
 */
export type MediaConfig =
  | {
      transport: "livekit";
      /** How many people may be on stage at once. */
      maxPublishers: number;
    }
  | {
      transport: "mesh";
      /** Our own TURN server, with this person's short-lived credentials. */
      iceServers: { urls: string | string[]; username?: string; credential?: string }[];
      /** Relayed candidates only: no direct connection between participants. */
      iceTransportPolicy: "relay";
      /** Mesh sessions cap how many people may publish at once. */
      maxPublishers: number;
    }
  | {
      transport: "none";
      maxPublishers: number;
    };

/** The kinds of track someone can publish in a room. */
export const trackSources = ["camera", "microphone", "screen_share", "screen_share_audio"] as const;
/** One kind of published track. */
export type TrackSource = (typeof trackSources)[number];

/**
 * What someone may send in their current room. The API puts exactly this into media
 * tokens and enforces it on the media server; the room UI offers exactly these controls.
 * - In a breakout room everyone presents: camera, microphone, screen.
 * - In the main room hosts and presenters do; attendees always choose their camera
 *   themselves, and use their microphone only while they may speak.
 */
export function mediaSources(
  p: Pick<Participant, "role" | "maySpeak" | "breakoutRoom">,
  breakoutsOpen: boolean,
): TrackSource[] {
  if ((breakoutsOpen && p.breakoutRoom !== null) || p.role === "host" || p.role === "presenter")
    return [...trackSources];
  return p.maySpeak ? ["camera", "microphone"] : ["camera"];
}

/** Access to the media server for one room (the main room, or one's breakout room). */
export interface MediaToken {
  url: string;
  token: string;
  room: string;
  /** What the token lets this person publish right now (rights may change while connected). */
  sources: TrackSource[];
}

/**
 * WebRTC signaling payload relayed point-to-point by the gateway. Every
 * connection is created by the "impolite" peer and identified by `cid`; both
 * sides tag their messages with it, so messages for a replaced connection can
 * be recognised and dropped.
 */
export type SignalData = { cid?: string } & (
  | { type: "description"; description: { type: "offer" | "answer" | "pranswer" | "rollback"; sdp?: string } }
  | {
      type: "candidate";
      candidate: { candidate?: string; sdpMid?: string | null; sdpMLineIndex?: number | null } | null;
    }
  | { type: "hello" }
);
