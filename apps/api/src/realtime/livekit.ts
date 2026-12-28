// LiveKit: join tokens for live rooms and the room service's calls (rooms, participants, grants).
import { createHmac, randomUUID } from "node:crypto";
import type { TrackSource } from "@academy/contracts";
import { unreadBody } from "../logging/ignored.js";

/**
 * The parts of a self-hosted LiveKit media server (SFU) Academy needs, over plain
 * HTTP (no SDK dependency): access tokens that carry a participant's rights, and
 * the room service that changes those rights while people are connected.
 * Audio and video travel only between the browsers and this server.
 */

export interface LiveKitConfig {
  /** WebSocket URL browsers connect to, e.g. wss://rtc.academy.example.com. */
  url: string;
  /** HTTP base of the server API (the same host as `url` unless set otherwise). */
  apiUrl: string;
  apiKey: string;
  apiSecret: string;
}

export interface MediaGrant {
  room: string;
  /** Sources this participant may publish; empty: watch and listen only. */
  sources: TrackSource[];
  /** Data messages (whiteboard strokes, cursor) to everyone in the room. */
  data: boolean;
}

const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");

function sign(cfg: LiveKitConfig, claims: Record<string, unknown>, ttlSeconds: number): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(
    JSON.stringify({ iss: cfg.apiKey, nbf: now - 10, exp: now + ttlSeconds, jti: randomUUID(), ...claims }),
  );
  const signature = createHmac("sha256", cfg.apiSecret).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${signature}`;
}

/** A join token for one room. Rights can change later through `LiveKitRooms.setGrant`. */
export function joinToken(
  cfg: LiveKitConfig,
  who: { identity: string; name: string },
  grant: MediaGrant,
  ttlSeconds = 6 * 3600,
): string {
  return sign(
    cfg,
    {
      sub: who.identity,
      name: who.name,
      video: {
        room: grant.room,
        roomJoin: true,
        canSubscribe: true,
        canPublish: grant.sources.length > 0,
        canPublishSources: grant.sources,
        canPublishData: grant.data,
        canUpdateOwnMetadata: false,
      },
    },
    ttlSeconds,
  );
}

/**
 * The two tokens of a live avatar's room (ADR 0335), one room per session. The avatar (LiveAvatar's
 * server, joining with the token we hand it) may only publish its picture and voice into this room:
 * it can't subscribe, so it never receives anyone's media, and it sends no data. The person may only
 * watch and listen: their microphone goes to our relay node, not into the room.
 */
export function avatarRoomTokens(
  cfg: LiveKitConfig,
  room: string,
  viewer: { identity: string; name: string },
  ttlSeconds: number,
): { avatar: string; viewer: string } {
  const base = { room, roomJoin: true, canPublishData: false, canUpdateOwnMetadata: false };
  return {
    avatar: sign(
      cfg,
      {
        sub: AVATAR_IDENTITY,
        name: "AI avatar",
        video: { ...base, canSubscribe: false, canPublish: true, canPublishSources: ["camera", "microphone"] },
      },
      ttlSeconds,
    ),
    viewer: sign(
      cfg,
      {
        sub: viewer.identity,
        name: viewer.name,
        video: { ...base, canSubscribe: true, canPublish: false, canPublishSources: [] },
      },
      ttlSeconds,
    ),
  };
}

/** The avatar's identity in its room. */
export const AVATAR_IDENTITY = "avatar";

/** A live avatar's room: one per tutor or presenter session. */
export const avatarRoom = (tenantId: string, sessionId: string) => `avatar_${tenantId}_${sessionId}`;

export class LiveKitError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Twirp's enum names for track sources. */
const SOURCE_ENUM: Record<TrackSource, string> = {
  camera: "CAMERA",
  microphone: "MICROPHONE",
  screen_share: "SCREEN_SHARE",
  screen_share_audio: "SCREEN_SHARE_AUDIO",
};

interface TrackInfo {
  sid: string;
  source?: string | number;
  muted?: boolean;
}

/**
 * Room service calls. Every call is best effort from the caller's point of view: a
 * participant who is not connected right now simply gets the new rights with their
 * next token, which is always derived from the database.
 */
export class LiveKitRooms {
  constructor(private readonly cfg: LiveKitConfig) {}

  private async call<T>(method: string, room: string, body: Record<string, unknown>): Promise<T> {
    const token = sign(this.cfg, { video: { room, roomAdmin: true, roomList: true, roomCreate: true } }, 60);
    const res = await fetch(`${this.cfg.apiUrl}/twirp/livekit.RoomService/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ room, ...body }),
      signal: AbortSignal.timeout(5_000),
    });
    const json = (await res.json().catch(unreadBody("realtime.livekit", {}))) as { code?: string; msg?: string } & T;
    if (!res.ok) throw new LiveKitError(res.status, json.code ?? "unknown", json.msg ?? res.statusText);
    return json;
  }

  /** Changes what a connected participant may publish; tracks of sources taken away are muted. */
  async setGrant(identity: string, grant: MediaGrant): Promise<void> {
    await this.ignoreAbsent(async () => {
      // Returns the participant as it is now (ParticipantInfo). An empty source list would
      // mean "every source", so a participant without sources gets can_publish = false.
      const participant = await this.call<{ tracks?: TrackInfo[] }>("UpdateParticipant", grant.room, {
        identity,
        permission: {
          can_subscribe: true,
          can_publish: grant.sources.length > 0,
          can_publish_sources: grant.sources.map((s) => SOURCE_ENUM[s]),
          can_publish_data: grant.data,
        },
      });
      const allowed = new Set(grant.sources.map((s) => SOURCE_ENUM[s]));
      for (const track of participant.tracks ?? []) {
        if (!track.muted && !allowed.has(sourceName(track.source)))
          await this.muteTrack(grant.room, identity, track.sid);
      }
    });
  }

  /** Mutes what a participant publishes from these sources (they may unmute again if their rights allow it). */
  async muteSources(room: string, identity: string, sources: TrackSource[]): Promise<void> {
    await this.ignoreAbsent(async () => {
      const { tracks = [] } = await this.call<{ tracks?: TrackInfo[] }>("GetParticipant", room, { identity });
      const names = new Set(sources.map((s) => SOURCE_ENUM[s]));
      for (const track of tracks)
        if (!track.muted && names.has(sourceName(track.source))) await this.muteTrack(room, identity, track.sid);
    });
  }

  async removeParticipant(room: string, identity: string): Promise<void> {
    await this.ignoreAbsent(() => this.call("RemoveParticipant", room, { identity }));
  }

  /** The server's rooms and their participants now (the console's probe of the target, ADR 0477). */
  async load(): Promise<{ rooms: number; participants: number }> {
    const token = sign(this.cfg, { video: { roomList: true } }, 60);
    const res = await fetch(`${this.cfg.apiUrl}/twirp/livekit.RoomService/ListRooms`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: "{}",
      signal: AbortSignal.timeout(5_000),
    });
    const json = (await res.json().catch(unreadBody("realtime.livekit", {}))) as {
      rooms?: { num_participants?: number }[];
      msg?: string;
    };
    if (!res.ok) throw new LiveKitError(res.status, "list_rooms", json.msg ?? res.statusText);
    const rooms = json.rooms ?? [];
    return { rooms: rooms.length, participants: rooms.reduce((n, r) => n + (r.num_participants ?? 0), 0) };
  }

  /** Closes a room, disconnecting everyone in it. */
  async closeRoom(room: string): Promise<void> {
    await this.ignoreAbsent(() => this.call("DeleteRoom", room, {}));
  }

  private muteTrack(room: string, identity: string, trackSid: string) {
    return this.call("MutePublishedTrack", room, { identity, track_sid: trackSid, muted: true });
  }

  private async ignoreAbsent(fn: () => Promise<unknown>): Promise<void> {
    try {
      await fn();
    } catch (err) {
      if (err instanceof LiveKitError && (err.status === 404 || err.code === "not_found")) return;
      throw err;
    }
  }
}

/** Track sources come back as enum names or numbers depending on the server's JSON settings. */
function sourceName(source: string | number | undefined): string {
  if (typeof source === "string") return source;
  return ["UNKNOWN", "CAMERA", "MICROPHONE", "SCREEN_SHARE", "SCREEN_SHARE_AUDIO"][source ?? 0] ?? "UNKNOWN";
}

/** Room names: one per session, one per breakout room. */
export const mediaRoom = (tenantId: string, sessionId: string, breakout?: number | null) =>
  `${tenantId}_${sessionId}${breakout ? `_b${breakout}` : ""}`;
