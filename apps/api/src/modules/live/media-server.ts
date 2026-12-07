import type { MediaConfig, TrackSource } from "@academy/contracts";
import type { FastifyBaseLogger } from "fastify";
import type { Config } from "../../config.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { LiveKitRooms, mediaRoom, type LiveKitConfig, type MediaGrant } from "../../realtime/livekit.js";
import type { RtcTargets } from "../../realtime/rtc-targets.js";
import { grantFor } from "./media.js";
import * as repo from "./repo.js";
import { mediaFor } from "./turn.js";

/** A live session's room: `<tenant>_<session>`, a breakout room `_b<n>` after it (livekit.ts mediaRoom). */
const ROOM = /^([0-9a-f-]{36})_([0-9a-f-]{36})(?:_b\d+)?$/;

/**
 * The media server of each live session (ADR 0477): the console's RTC target its first media token was pinned to
 * (live_sessions.media_target) while that target is in use (active or draining), else the one new work uses. A
 * session whose target was switched off or removed is pinned anew at its next token. Every call here is best effort,
 * as LiveKitRooms' are: a room that isn't there is no error.
 */
export class SessionRooms {
  constructor(private readonly deps: { sql: Sql; config: Config; rtc: RtcTargets; log: FastifyBaseLogger }) {}

  /** Whether a media server can be used at all (one for new sessions, or one that still carries sessions). */
  get available(): boolean {
    return Boolean(this.deps.config.livekit) || this.deps.rtc.all().length > 0;
  }

  /** The target a session's rooms are on now. */
  private async target(room: string): Promise<LiveKitConfig | null> {
    const m = ROOM.exec(room);
    if (m) {
      const [r] = await withTenant(
        this.deps.sql,
        { tenantId: m[1]!, system: true },
        (tx) => tx<{ mediaTarget: string | null }[]>`select media_target from live_sessions where id = ${m[2]!}`,
      );
      const pinned = this.deps.rtc.pinned(r?.mediaTarget);
      if (pinned) return pinned;
    }
    return this.deps.config.livekit ?? null;
  }

  private async on(room: string, fn: (r: LiveKitRooms) => Promise<void>): Promise<void> {
    const t = await this.target(room);
    if (t) await fn(new LiveKitRooms(t));
  }

  /**
   * The target for a media token of this session, in the person's transaction: the pinned one while it is in use, else
   * the one new work uses, which the session is pinned to from now on.
   */
  async forToken(tx: Tx, sessionId: string): Promise<LiveKitConfig> {
    const [r] = await tx<
      { mediaTarget: string | null }[]
    >`select media_target from live_sessions where id = ${sessionId}`;
    const pinned = this.deps.rtc.pinned(r?.mediaTarget);
    if (pinned) return pinned;
    const next = this.deps.rtc.pick();
    if (next?.id) await tx`update live_sessions set media_target = ${next.id} where id = ${sessionId}`;
    const lk = next ?? this.deps.config.livekit;
    if (!lk)
      throw new HttpError(409, "no_media_server", "no media server takes new sessions; use the peer-to-peer transport");
    return lk;
  }

  setGrant(identity: string, grant: MediaGrant) {
    return this.on(grant.room, (r) => r.setGrant(identity, grant));
  }
  muteSources(room: string, identity: string, sources: TrackSource[]) {
    return this.on(room, (r) => r.muteSources(room, identity, sources));
  }
  removeParticipant(room: string, identity: string) {
    return this.on(room, (r) => r.removeParticipant(room, identity));
  }
  closeRoom(room: string) {
    return this.on(room, (r) => r.closeRoom(room));
  }

  /** How a room's audio and video travel for this person: the media server, else peer to peer through our TURN server only (ADR 0334). */
  media = (userId: string, s: repo.SessionRecord): MediaConfig => {
    const { config } = this.deps;
    const end = new Date(s.scheduledStart.getTime() + s.durationMinutes * 60_000);
    const opts = { iceServers: config.iceServers, turn: config.turn, maxPublishers: config.liveMaxPublishers };
    return mediaFor({ ...opts, livekit: this.available }, userId, end);
  };

  /** A call to the session's media server, when there is one; a failure is logged, never thrown. */
  onMediaServer = (what: string, fn: (r: SessionRooms) => Promise<unknown>) => {
    if (this.available) return fn(this).catch((err) => this.deps.log.error({ err }, `media server: ${what} failed`));
  };

  /** Applies current rights to people connected to the media server (after stage changes). */
  syncGrants = async (tenantId: string, sessionId: string, userIds: string[]) => {
    if (!this.available) return;
    const { s, people } = await withTenant(this.deps.sql, { tenantId, system: true }, async (tx) => ({
      s: await repo.getSession(tx, sessionId),
      people: await repo.participants(tx, sessionId),
    }));
    if (!s) return;
    for (const p of people.filter((p) => userIds.includes(p.userId))) {
      await this.onMediaServer("grant", (r) => r.setGrant(p.userId, grantFor(tenantId, s, p)));
    }
  };

  /** Closes the media rooms of a session: the breakout rooms, and the main room as well when it ends. */
  closeRooms = async (tenantId: string, sessionId: string, breakouts: number[], main: boolean) => {
    for (const n of breakouts)
      await this.onMediaServer("close room", (r) => r.closeRoom(mediaRoom(tenantId, sessionId, n)));
    if (main) await this.onMediaServer("close room", (r) => r.closeRoom(mediaRoom(tenantId, sessionId)));
  };
}
