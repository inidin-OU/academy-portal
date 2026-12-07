import { Room, RoomEvent, Track, type LocalTrackPublication, type Participant, type RemoteTrack } from "livekit-client";
import type { MediaToken } from "@academy/contracts";

export type MediaConnection = "connecting" | "connected" | "reconnecting" | "disconnected";

export interface LiveKitOptions {
  /** A person's camera and microphone. */
  onRemoteStream: (userId: string, stream: MediaStream | null) => void;
  /** A person's shared screen (with its sound, if shared). */
  onRemoteScreen?: (userId: string, stream: MediaStream | null) => void;
  onConnection?: (state: MediaConnection) => void;
  /** A moderator muted my camera or microphone on the server (I switch it off for good). */
  onLocalMuted?: (kind: "audio" | "video") => void;
  /** A data message (e.g. whiteboard strokes) from someone in the room. */
  onData?: (topic: string, from: string, text: string) => void;
  /** Someone came into the room (e.g. to send them the whole whiteboard). */
  onPeerJoined?: (userId: string) => void;
}

/** Data topics the room listens to. */
export const DATA_TOPICS = ["board"] as const;

/** What is sent, in two groups: the person (camera, microphone) and their screen. */
const GROUPS = {
  person: { audio: Track.Source.Microphone, video: Track.Source.Camera },
  screen: { audio: Track.Source.ScreenShareAudio, video: Track.Source.ScreenShare },
} as const;
type Group = keyof typeof GROUPS;
const groupOf = (source: Track.Source): Group | null =>
  source === Track.Source.Camera || source === Track.Source.Microphone
    ? "person"
    : source === Track.Source.ScreenShare || source === Track.Source.ScreenShareAudio
      ? "screen"
      : null;

/**
 * Live room media through the organisation's own LiveKit server (SFU). Everyone sends
 * their media once, to the server, which forwards it to the others and enforces what
 * each person may publish (rights come with the token and can change while connected).
 * The room UI uses the same calls as the peer-to-peer mesh (`setLocalStream` and the
 * remote-stream callback), plus screen sharing, which needs the media server.
 */
export class LiveKitTransport {
  private readonly room = new Room({ adaptiveStream: true, dynacast: true });
  /** Combined audio and video per remote participant and group, keyed "group:userId". */
  private readonly streams = new Map<string, MediaStream>();
  private readonly local: Record<Group, MediaStream | null> = { person: null, screen: null };
  private syncing: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(private readonly opts: LiveKitOptions) {
    const room = this.room;
    room
      .on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub, participant: Participant) =>
        this.addRemote(participant.identity, track),
      )
      .on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack, _pub, participant: Participant) =>
        this.removeRemote(participant.identity, track),
      )
      .on(RoomEvent.ParticipantDisconnected, (participant: Participant) => this.dropRemote(participant.identity))
      .on(RoomEvent.ParticipantConnected, (participant: Participant) => this.opts.onPeerJoined?.(participant.identity))
      // Rights changed (on or off stage): publish what is allowed now.
      .on(RoomEvent.ParticipantPermissionsChanged, (_prev, participant: Participant) => {
        if (participant === room.localParticipant) this.sync();
      })
      // We never mute our own tracks (off stops the device), so a local mute came from a moderator.
      .on(RoomEvent.TrackMuted, (pub, participant: Participant) => {
        if (participant === room.localParticipant && groupOf(pub.source) === "person")
          this.opts.onLocalMuted?.(pub.kind === "audio" ? "audio" : "video");
      })
      .on(RoomEvent.Reconnecting, () => this.opts.onConnection?.("reconnecting"))
      .on(RoomEvent.Reconnected, () => this.opts.onConnection?.("connected"))
      .on(RoomEvent.Disconnected, () => {
        this.dropAll();
        if (!this.closed) this.opts.onConnection?.("disconnected");
      });
    // Data streams: messages of any size, split and put together again by the SDK.
    for (const topic of DATA_TOPICS) {
      room.registerTextStreamHandler(topic, async (reader, from) => {
        const text = await reader.readAll();
        this.opts.onData?.(topic, from.identity, text);
      });
    }
  }

  /** Whether data messages can go out through the media server right now. */
  get connected(): boolean {
    return !this.closed && this.room.state === "connected" && !!this.room.localParticipant.permissions?.canPublishData;
  }

  /** Sends a data message to everyone in the room (or to some). Needs the right to send data. */
  async sendData(topic: (typeof DATA_TOPICS)[number], text: string, to?: string[]): Promise<void> {
    if (this.closed || this.room.state !== "connected" || !this.room.localParticipant.permissions?.canPublishData)
      return;
    await this.room.localParticipant.sendText(text, { topic, ...(to ? { destinationIdentities: to } : {}) });
  }

  async connect(access: MediaToken): Promise<void> {
    this.opts.onConnection?.("connecting");
    await this.room.connect(access.url, access.token, { autoSubscribe: true });
    if (this.closed) return void this.room.disconnect();
    this.opts.onConnection?.("connected");
    // Browsers may block playback until the page was interacted with; a later click resumes it.
    void this.room.startAudio().catch(() => {});
    this.sync();
  }

  /** Publishes (or stops publishing) the local camera and microphone. */
  setLocalStream(stream: MediaStream | null): void {
    this.local.person = stream;
    this.sync();
  }

  /** Shares (or stops sharing) a screen, window or tab, with its sound if it has one. */
  setScreen(stream: MediaStream | null): void {
    this.local.screen = stream;
    this.sync();
  }

  close(): void {
    this.closed = true;
    void this.room.disconnect();
  }

  /** Serialised so quick changes (stage, devices) cannot publish the same source twice. */
  private sync(): void {
    this.syncing = this.syncing.then(() => this.syncTracks()).catch((err) => console.warn("media publish failed", err));
  }

  private async syncTracks(): Promise<void> {
    const me = this.room.localParticipant;
    if (this.closed || this.room.state !== "connected") return;
    const allowed = new Set(me.permissions?.canPublish ? me.permissions.canPublishSources : []);
    for (const [group, kind] of (["person", "screen"] as const).flatMap((g) =>
      (["audio", "video"] as const).map((k) => [g, k] as const),
    )) {
      const source = GROUPS[group][kind];
      const track = this.local[group]?.getTracks().find((t) => t.kind === kind && t.readyState === "live") ?? null;
      const pub: LocalTrackPublication | undefined = me.getTrackPublication(source);
      // The permission list uses the protocol's numeric sources; an empty list allows all.
      const mayPublish =
        Boolean(me.permissions?.canPublish) &&
        (allowed.size === 0 || [...allowed].some((s) => sourceMatches(s, source)));
      if (!track || !mayPublish) {
        if (pub?.track) await me.unpublishTrack(pub.track, false);
        continue;
      }
      if (pub?.track) {
        if (pub.track.mediaStreamTrack !== track) await pub.track.replaceTrack(track, true);
      } else {
        // Screens: sharp text matters more than smooth motion.
        await me.publishTrack(track, {
          source,
          name: source,
          ...(group === "screen" && kind === "video" ? { videoCodec: "vp9", simulcast: false } : {}),
        });
      }
    }
  }

  private addRemote(userId: string, track: RemoteTrack): void {
    const group = groupOf(track.source);
    if (!group) return;
    const key = `${group}:${userId}`;
    const previous = this.streams.get(key);
    // A new MediaStream object, so React sees the change and video elements pick up the track.
    const stream = new MediaStream([
      ...(previous?.getTracks() ?? []).filter((t) => t.kind !== track.kind),
      track.mediaStreamTrack,
    ]);
    this.streams.set(key, stream);
    this.emit(group, userId, stream);
  }

  private removeRemote(userId: string, track: RemoteTrack): void {
    const group = groupOf(track.source);
    if (!group) return;
    const key = `${group}:${userId}`;
    const previous = this.streams.get(key);
    if (!previous) return;
    const rest = previous.getTracks().filter((t) => t !== track.mediaStreamTrack);
    if (rest.length === 0) {
      this.streams.delete(key);
      return this.emit(group, userId, null);
    }
    const stream = new MediaStream(rest);
    this.streams.set(key, stream);
    this.emit(group, userId, stream);
  }

  private dropRemote(userId: string): void {
    for (const group of ["person", "screen"] as const)
      if (this.streams.delete(`${group}:${userId}`)) this.emit(group, userId, null);
  }

  private dropAll(): void {
    // A copy: dropRemote deletes from the map.
    for (const key of Array.from(this.streams.keys())) this.dropRemote(key.slice(key.indexOf(":") + 1));
  }

  private emit(group: Group, userId: string, stream: MediaStream | null): void {
    if (group === "person") this.opts.onRemoteStream(userId, stream);
    else this.opts.onRemoteScreen?.(userId, stream);
  }
}

/** Track sources in permissions are protocol enums (numbers); the SDK's are strings. */
function sourceMatches(permitted: unknown, source: Track.Source): boolean {
  const names: Record<number, Track.Source> = {
    1: Track.Source.Camera,
    2: Track.Source.Microphone,
    3: Track.Source.ScreenShare,
    4: Track.Source.ScreenShareAudio,
  };
  return typeof permitted === "number" ? names[permitted] === source : String(permitted).toLowerCase() === source;
}
