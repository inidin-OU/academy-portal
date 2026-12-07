import { createHmac } from "node:crypto";
import type { MediaConfig } from "@academy/contracts";

export interface TurnServer {
  /** turn: and turns: addresses of our own TURN server (coturn). */
  urls: string[];
  /** coturn's static-auth-secret. */
  secret: string;
}

export type IceServer = { urls: string | string[]; username?: string; credential?: string };

const HOUR = 3600;

/**
 * Short-lived credentials for our TURN server, as coturn checks them with `use-auth-secret` (the
 * "TURN REST API"): the user name is `<expiry>:<user id>`, the password the base64 HMAC-SHA1 of it
 * with the shared secret. coturn refuses them after the expiry, also for refreshing an allocation.
 */
export function turnCredentials(turn: TurnServer, userId: string, expiresAt: number): IceServer {
  const username = `${expiresAt}:${userId}`;
  return { urls: turn.urls, username, credential: createHmac("sha1", turn.secret).update(username).digest("base64") };
}

/**
 * Until when a person's TURN credentials for a room visit hold: an hour past the session's planned
 * end, at least two hours from now, at most a day; rounded up to the full hour, so the room page
 * gets the same credentials when it asks again within the hour (and keeps its connections).
 */
export function turnExpiry(sessionEnd: Date, now = Date.now()): number {
  const nowS = Math.floor(now / 1000);
  const wanted = Math.min(Math.max(Math.floor(sessionEnd.getTime() / 1000) + HOUR, nowS + 2 * HOUR), nowS + 24 * HOUR);
  return Math.ceil(wanted / HOUR) * HOUR;
}

/**
 * How a room's audio and video travel (ADR 0334). With the media server: through it. Without:
 * peer to peer, but relayed through our own TURN server only (`iceTransportPolicy: "relay"`), so the
 * participants never see each other's address and no outside STUN server is asked. Without a TURN
 * server either, the room carries no audio or video.
 */
export function mediaFor(
  opts: { livekit: boolean; iceServers: IceServer[]; turn: TurnServer | null; maxPublishers: number },
  userId: string,
  sessionEnd: Date,
  now = Date.now(),
): MediaConfig {
  if (opts.livekit) return { transport: "livekit", maxPublishers: opts.maxPublishers };
  const servers = [
    ...opts.iceServers,
    ...(opts.turn ? [turnCredentials(opts.turn, userId, turnExpiry(sessionEnd, now))] : []),
  ];
  if (!servers.length) return { transport: "none", maxPublishers: opts.maxPublishers };
  return { transport: "mesh", iceServers: servers, iceTransportPolicy: "relay", maxPublishers: opts.maxPublishers };
}
