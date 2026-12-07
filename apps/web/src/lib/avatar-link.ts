import { Room, RoomEvent, type Participant, type RemoteTrack } from "livekit-client";
import type { LiveAvatarSessionView } from "@academy/contracts";
import { levelOf, SPEECH_LEVEL, tapTrack, type MicTap } from "./audio-capture";
import { pcm16, RelaySocket, resample } from "./relay-client";

/**
 * A live avatar through our servers (ADR 0335), the live tutor's and the presenter's: the browser
 * talks to nobody else. It watches the avatar in our own LiveKit room (watch and listen only) and
 * sends its microphone to our relay node, which holds the conversation and gives the avatar its voice.
 */

/** The avatar's identity in its room (the API's AVATAR_IDENTITY). */
const AVATAR = "avatar";
/** After the button is let go: a moment of silence, so the end of the question is heard as its end. */
const TRAILING_MS = 1500;
/** While the avatar speaks, only clearly louder sound goes through: its own voice may come back through the speakers. */
const OVER_VOICE = 4;

export type AvatarEvent = { type: string; [k: string]: unknown };

export interface AvatarLinkHandlers {
  /** The avatar's picture and sound, as it arrives (null when it left). */
  onStream: (stream: MediaStream | null) => void;
  /** The relay's events: what was heard and said (as text, not kept), when the avatar starts and stops speaking. */
  onEvent: (event: AvatarEvent) => void;
  /** The session ended: the node closed it (its code), or the room went away. */
  onClosed: (code: number) => void;
}

export class AvatarLink {
  private readonly room = new Room({ adaptiveStream: true });
  private readonly socket: RelaySocket;
  private readonly tracks = new Map<string, MediaStreamTrack>();
  private mic: MediaStream | null = null;
  private tap: MicTap | null = null;
  private sending = false;
  private trailingUntil = 0;
  private avatarSpeaking = false;
  private closed = false;

  constructor(
    private readonly view: LiveAvatarSessionView,
    private readonly handlers: AvatarLinkHandlers,
  ) {
    this.socket = new RelaySocket(view.relay, {
      onEvent: (e) => {
        if (e.type === "avatar.speak_started") this.avatarSpeaking = true;
        if (e.type === "avatar.speak_ended" || e.type === "avatar.speak_interrupted") this.avatarSpeaking = false;
        handlers.onEvent(e);
      },
      onClose: (code) => this.end(code),
    });
    this.room
      .on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub, participant: Participant) => {
        if (participant.identity !== AVATAR) return;
        this.tracks.set(track.mediaStreamTrack.id, track.mediaStreamTrack);
        this.publish();
      })
      .on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack, _pub, participant: Participant) => {
        if (participant.identity !== AVATAR) return;
        this.tracks.delete(track.mediaStreamTrack.id);
        this.publish();
      })
      .on(RoomEvent.Disconnected, () => this.end(1000));
  }

  private publish() {
    this.handlers.onStream(this.tracks.size ? new MediaStream([...this.tracks.values()]) : null);
  }

  private end(code: number) {
    if (this.closed) return;
    this.close();
    this.handlers.onClosed(code);
  }

  /** Joins our room and our node; resolves when the avatar's session is ready. */
  async start(): Promise<void> {
    await this.room.connect(this.view.media.url, this.view.media.token, { autoSubscribe: true });
    await this.socket.ready;
  }

  /**
   * The microphone: asked for the first time it is needed, then sent to our node while `on` (push to
   * talk, or not muted). Let go, a moment of silence follows.
   */
  async listen(on: boolean): Promise<void> {
    if (on && !this.mic) {
      this.mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      let rate = 0;
      const rateOut = this.view.relay.sampleRate;
      this.tap = await tapTrack(this.mic.getAudioTracks()[0]!, (frame) => {
        if (!rate || this.closed) return;
        const trailing = !this.sending && Date.now() < this.trailingUntil;
        if (!this.sending && !trailing) return;
        const quiet = trailing || (this.avatarSpeaking && levelOf(frame) < SPEECH_LEVEL * OVER_VOICE);
        const out = resample(frame, rate, rateOut);
        this.socket.sendAudio(pcm16(quiet ? new Float32Array(out.length) : out));
      });
      if (!this.tap) throw new Error("no audio worklets");
      rate = this.tap.rate;
    }
    if (this.sending && !on) this.trailingUntil = Date.now() + TRAILING_MS;
    this.sending = on;
  }

  /** The avatar stops speaking at once. */
  interrupt() {
    this.socket.send({ type: "avatar.interrupt" });
  }

  /** The presenter says this slide's script (the node has the scripts; the browser names the slide). */
  say(frame: string) {
    this.socket.send({ type: "avatar.say", frame });
  }

  /** A question in writing: the avatar answers it. */
  ask(text: string) {
    this.interrupt();
    this.socket.send({
      type: "conversation.item.create",
      item: { type: "message", role: "user", content: [{ type: "input_text", text }] },
    });
    this.socket.send({ type: "response.create" });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.socket.close();
    void this.room.disconnect();
    this.tap?.close();
    for (const t of this.mic?.getTracks() ?? []) t.stop();
    this.handlers.onStream(null);
  }
}
