// The peer-to-peer WebRTC mesh of small live rooms (MeshTransport, below) and its connection settings.
import type { SignalData } from "@academy/contracts";

interface Peer {
  pc: RTCPeerConnection;
  /** Connection id, chosen by the impolite side and echoed by the polite side. */
  cid: string;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
}

/** What a mesh needs: who we are, the ICE servers, how signals go out and where remote media goes. */
export interface MeshOptions {
  selfId: string;
  iceServers: RTCIceServer[];
  send: (to: string, data: SignalData) => void;
  onRemoteStream: (userId: string, stream: MediaStream | null) => void;
  /** A peer's shared screen (its own video track), or null when it stops. */
  onRemoteScreen?: (userId: string, stream: MediaStream | null) => void;
}

/**
 * The connection settings of every peer connection (ADR 0334, LR3): relayed candidates only, through
 * our own TURN server, so participants never see each other's address. Anything that isn't a TURN
 * address (a STUN server, say) is left out: no outside server is ever asked.
 */
export function meshRtcConfiguration(iceServers: readonly RTCIceServer[]): RTCConfiguration {
  const turnOnly = iceServers
    .map((s) => ({ ...s, urls: [s.urls].flat().filter((u) => /^turns?:/i.test(u)) }))
    .filter((s) => s.urls.length > 0);
  return { iceServers: turnOnly, iceTransportPolicy: "relay" };
}

/**
 * The transceivers of every connection, in the order the impolite side creates them (the
 * polite side gets them in the same order from the first offer): microphone, camera, screen.
 */
const SLOTS = [
  { kind: "audio", group: "person" },
  { kind: "video", group: "person" },
  { kind: "video", group: "screen" },
] as const;

/**
 * Peer-to-peer WebRTC mesh for small live rooms: one RTCPeerConnection per
 * remote participant, with signaling over the realtime gateway. An SFU
 * transport replaces this for large sessions; the room UI only depends on
 * `setPeers`, `setLocalStream` and the remote-stream callback.
 *
 * Connection ownership is one-sided, so the two ends can never disagree about
 * which connection they are negotiating. Of each pair, the peer with the
 * larger user id is "impolite":
 * - The impolite side creates every connection (new random `cid`) and sends
 *   the first offer. It rebuilds the connection whenever the polite side says
 *   `hello`, which the polite side does once it is ready to listen, so nothing
 *   sent before that is lost.
 * - The polite side never creates a connection on its own: it adopts each new
 *   `cid` it is offered, replacing any older connection.
 * - Both sides tag every message with the `cid` and drop messages for any
 *   other connection.
 * Later renegotiation (publishing or unpublishing media) may start from
 * either side and follows the "perfect negotiation" pattern.
 */
export class MeshTransport {
  private readonly peers = new Map<string, Peer>();
  private allowed = new Set<string>();
  private local: MediaStream | null = null;
  private screen: MediaStream | null = null;
  private closed = false;
  /** Recent signaling events, for diagnostics. */
  readonly log: string[] = [];

  constructor(private readonly opts: MeshOptions) {}

  /** Participants to be connected with. Connections to anyone else are closed. */
  setPeers(userIds: string[]): void {
    const before = this.allowed;
    this.allowed = new Set(userIds.filter((id) => id !== this.opts.selfId));
    // A copy: drop deletes from the map.
    for (const id of Array.from(this.peers.keys())) if (!this.allowed.has(id)) this.drop(id);
    for (const id of this.allowed) {
      if (before.has(id)) continue;
      if (this.isPolite(id)) this.send(id, { type: "hello" });
      else this.connect(id);
    }
  }

  /** Publishes (or stops publishing) local media to every peer. */
  setLocalStream(stream: MediaStream | null): void {
    this.local = stream;
    for (const peer of this.peers.values()) this.syncTracks(peer);
  }

  /** Shares (or stops sharing) a screen, window or tab with every peer. */
  setScreen(stream: MediaStream | null): void {
    this.screen = stream;
    for (const peer of this.peers.values()) this.syncTracks(peer);
  }

  async handleSignal(from: string, data: SignalData): Promise<void> {
    this.trace(`← ${from.slice(0, 4)} ${label(data)} ${this.allowed.has(from) ? "" : "(not allowed)"}`);
    if (this.closed || !this.allowed.has(from)) return;
    const polite = this.isPolite(from);

    if (data.type === "hello") {
      if (!polite) this.connect(from);
      return;
    }

    let peer = this.peers.get(from);
    if (
      polite &&
      data.type === "description" &&
      data.description.type === "offer" &&
      data.cid &&
      data.cid !== peer?.cid
    ) {
      peer = this.connect(from, data.cid);
    }
    if (!peer || data.cid !== peer.cid) return; // for a replaced connection, or before any offer

    const { pc } = peer;
    try {
      if (data.type === "description")
        await this.takeDescription(from, peer, data.description as RTCSessionDescriptionInit);
      else if (data.type === "candidate") {
        try {
          await pc.addIceCandidate(data.candidate ?? undefined);
        } catch (err) {
          if (!peer.ignoreOffer) throw err;
        }
      }
    } catch (err) {
      this.trace(`! ${String(err).slice(0, 160)}`);
    }
  }

  /** Perfect negotiation: takes the other side's offer or answer, unless it collides with ours and we are impolite. */
  private async takeDescription(from: string, peer: Peer, description: RTCSessionDescriptionInit): Promise<void> {
    const { pc } = peer;
    const collision = description.type === "offer" && (peer.makingOffer || pc.signalingState !== "stable");
    peer.ignoreOffer = !peer.polite && collision;
    if (peer.ignoreOffer) return;
    await pc.setRemoteDescription(description);
    // The polite side gets its transceivers from the first offer; attach local media now.
    this.syncTracks(peer);
    if (description.type === "offer") {
      await pc.setLocalDescription();
      this.send(from, { type: "description", description: pc.localDescription!.toJSON() }, peer);
    }
  }

  close(): void {
    this.closed = true;
    // A copy: drop deletes from the map.
    for (const id of Array.from(this.peers.keys())) this.drop(id);
  }

  /** Connection states per peer, for diagnostics. */
  debug(): Record<string, { connection: RTCPeerConnectionState; signaling: RTCSignalingState; polite: boolean }> {
    return Object.fromEntries(
      [...this.peers].map(([id, p]) => [
        id,
        { connection: p.pc.connectionState, signaling: p.pc.signalingState, polite: p.polite },
      ]),
    );
  }

  private isPolite(peerId: string): boolean {
    return this.opts.selfId < peerId;
  }

  /** (Re)creates the connection to a peer. The impolite side picks a new cid; the polite side adopts the offered one. */
  private connect(id: string, cid: string = crypto.randomUUID()): Peer {
    if (this.peers.has(id)) this.drop(id);
    const polite = this.isPolite(id);
    const pc = new RTCPeerConnection(meshRtcConfiguration(this.opts.iceServers));
    const peer: Peer = { pc, cid, polite, makingOffer: false, ignoreOffer: false };
    this.peers.set(id, peer);
    this.trace(`connect ${id.slice(0, 4)} cid=${cid.slice(0, 4)}`);

    pc.onicecandidate = (e) => this.send(id, { type: "candidate", candidate: e.candidate?.toJSON() ?? null }, peer);
    pc.onnegotiationneeded = () => void this.offer(id, peer);
    const remote = new MediaStream();
    const screen = new MediaStream();
    pc.ontrack = (e) => {
      // Which slot the track arrived on tells camera from screen.
      const slot = SLOTS[pc.getTransceivers().indexOf(e.transceiver)];
      if (slot?.group === "screen") {
        screen.getTracks().forEach((t) => screen.removeTrack(t));
        screen.addTrack(e.track);
        const report = () => this.opts.onRemoteScreen?.(id, e.track.muted ? null : new MediaStream([e.track]));
        e.track.onunmute = report;
        e.track.onmute = report;
        report();
        return;
      }
      remote.addTrack(e.track);
      e.track.onunmute = () => this.opts.onRemoteStream(id, remote);
      this.opts.onRemoteStream(id, remote);
    };
    pc.onconnectionstatechange = () => {
      this.trace(`state ${id.slice(0, 4)} ${pc.connectionState}`);
      if (pc.connectionState === "failed") pc.restartIce();
    };
    if (!polite) {
      // Creating the transceivers fires negotiationneeded, which sends the first offer.
      for (const slot of SLOTS) pc.addTransceiver(slot.kind, { direction: "recvonly" });
      this.syncTracks(peer);
    }
    return peer;
  }

  private async offer(id: string, peer: Peer): Promise<void> {
    if (this.peers.get(id) !== peer) return;
    try {
      peer.makingOffer = true;
      await peer.pc.setLocalDescription();
      this.send(id, { type: "description", description: peer.pc.localDescription!.toJSON() }, peer);
    } catch (err) {
      this.trace(`! offer ${String(err).slice(0, 160)}`);
    } finally {
      peer.makingOffer = false;
    }
  }

  /**
   * Points each transceiver's sender at the local track for its slot (or at nothing),
   * switching its direction; the change triggers renegotiation.
   */
  private syncTracks(peer: Peer): void {
    const transceivers = peer.pc.getTransceivers().filter((t) => t.currentDirection !== "stopped");
    SLOTS.forEach((slot, i) => {
      const transceiver = transceivers[i];
      if (!transceiver) return; // polite side before the first offer
      const source = slot.group === "screen" ? this.screen : this.local;
      const track = source?.getTracks().find((t) => t.kind === slot.kind && t.readyState === "live") ?? null;
      if (transceiver.sender.track !== track) void transceiver.sender.replaceTrack(track);
      const direction = track ? "sendrecv" : "recvonly";
      if (transceiver.direction !== direction) transceiver.direction = direction;
    });
  }

  private send(to: string, data: SignalData, peer?: Peer): void {
    const tagged = (peer ? { ...data, cid: peer.cid } : data) as SignalData;
    this.trace(`→ ${to.slice(0, 4)} ${label(tagged)}`);
    this.opts.send(to, tagged);
  }

  private drop(id: string): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.trace(`drop ${id.slice(0, 4)} cid=${peer.cid.slice(0, 4)}`);
    peer.pc.close();
    this.peers.delete(id);
    this.opts.onRemoteStream(id, null);
    this.opts.onRemoteScreen?.(id, null);
  }

  private trace(msg: string): void {
    this.log.push(`${(performance.now() / 1000).toFixed(2)} ${msg}`);
    if (this.log.length > 300) this.log.shift();
  }
}

const label = (d: SignalData) =>
  `${d.type}${d.type === "description" ? `:${d.description.type}` : ""}${d.cid ? ` cid=${d.cid.slice(0, 4)}` : ""}`;
