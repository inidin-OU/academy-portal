// How pictures, sound and whiteboard strokes travel in the live room: peer to peer (mesh) or through
// the media server (LiveKit), whom I link with, the streams I receive, and the board channel.
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  topics,
  type AuthResponse,
  type BoardUpdate,
  type LiveSessionState,
  type Participant,
  type PresenceMember,
  type SignalData,
} from "@academy/contracts";
import { ApiRequestError, api } from "@/lib/api";
import { MeshTransport } from "@/lib/mesh";
import { LiveKitTransport, type MediaConnection } from "@/lib/livekit";
import type { LocalMedia } from "@/lib/use-local-media";
import { useTopic, type useRealtimeClient } from "@/lib/realtime";
import type { BoardChannel } from "@/components/whiteboard/live-board";
import { linkedPeers, mediaRoomKeyOf } from "./room-rules";
import type { RoomActions } from "./use-live-session";

type Streams = Map<string, MediaStream>;
type OnStream = (userId: string, stream: MediaStream | null) => void;
type Ref<T> = { current: T };
type IceServers = Extract<LiveSessionState["media"], { transport: "mesh" }>["iceServers"];
type BoardListener = { onUpdate: (u: BoardUpdate, from: string) => void; onJoined: (userId: string) => void };

/** Streams by user id, and the callback the transports report them through (null: gone). */
function useStreamMap(): [Streams, Dispatch<SetStateAction<Streams>>, OnStream] {
  const [streams, setStreams] = useState<Streams>(new Map());
  const onStream = useCallback(
    (userId: string, stream: MediaStream | null) =>
      setStreams((m) => {
        const next = new Map(m);
        if (stream) next.set(userId, stream);
        else next.delete(userId);
        return next;
      }),
    [],
  );
  return [streams, setStreams, onStream];
}

/**
 * Whiteboard strokes travel as data messages through the media server, or, without one (or
 * while it reconnects), through the API and the session channel; boards listen here,
 * whichever connection (main room, breakout room) is current.
 */
function useBoardChannel(actions: RoomActions | null, sfuRef: Ref<LiveKitTransport | null>) {
  const listeners = useRef(new Set<BoardListener>());
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const channel = useMemo<BoardChannel>(
    () => ({
      send: (update, to) => {
        if (sfuRef.current?.connected)
          void sfuRef.current.sendData("board", JSON.stringify(update), to).catch(() => {});
        else void actionsRef.current?.relayBoard(update, to?.[0]).catch(() => {});
      },
      subscribe: (onUpdate, onJoined) => {
        const listener = { onUpdate, onJoined };
        listeners.current.add(listener);
        return () => void listeners.current.delete(listener);
      },
    }),
    // sfuRef never changes: the channel is made once.
    [sfuRef],
  );
  const onData = useCallback((topic: string, from: string, text: string) => {
    if (topic !== "board") return;
    let update: BoardUpdate;
    try {
      update = JSON.parse(text) as BoardUpdate;
    } catch {
      return;
    }
    for (const l of listeners.current) l.onUpdate(update, from);
  }, []);
  const onPeerJoined = useCallback((userId: string) => {
    for (const l of listeners.current) l.onJoined(userId);
  }, []);
  /** Strokes (or the whole board) that came another way: to every board listening. */
  const deliver = (update: BoardUpdate, from: string) => {
    for (const l of listeners.current) l.onUpdate(update, from);
  };
  return { listeners, channel, onData, onPeerJoined, deliver };
}

/** My private inbox topic (once I joined): the mesh's signals, and the whole board as I come in. */
function useInbox(
  topic: string | null,
  id: string,
  meshRef: Ref<MeshTransport | null>,
  deliverBoard: (update: BoardUpdate, from: string) => void,
) {
  // Signals arrive on the private inbox topic.
  useTopic(topic, (data) => {
    const d = data as { kind?: string; sessionId?: string; from?: string; data?: SignalData; update?: BoardUpdate };
    if (d.kind === "signal" && d.sessionId === id && d.from && d.data)
      void meshRef.current?.handleSignal(d.from, d.data);
    // The whole whiteboard, sent to me as I came in.
    if (d.kind === "board" && d.sessionId === id && d.from && d.update) deliverBoard(d.update, d.from);
  });
}

/** Peer to peer (no media server configured): one mesh per room visit. */
function useMesh({
  client,
  selfId,
  iceServers,
  id,
  entered,
  onRemoteStream,
  onRemoteScreen,
  meshRef,
  localRef,
  myScreenRef,
}: {
  client: ReturnType<typeof useRealtimeClient>;
  selfId: string | undefined;
  iceServers: IceServers | undefined;
  id: string;
  entered: boolean;
  onRemoteStream: OnStream;
  onRemoteScreen: OnStream;
  meshRef: Ref<MeshTransport | null>;
  localRef: Ref<MediaStream | null>;
  myScreenRef: Ref<MediaStream | null>;
}) {
  useEffect(() => {
    if (!client || !selfId || !iceServers || !entered) return;
    const mesh = new MeshTransport({
      selfId,
      iceServers: iceServers as RTCIceServer[],
      send: (to, data) => client.signal(id, to, data),
      onRemoteStream,
      onRemoteScreen,
    });
    meshRef.current = mesh;
    if (localRef.current) mesh.setLocalStream(localRef.current);
    if (myScreenRef.current) mesh.setScreen(myScreenRef.current);
    return () => {
      mesh.close();
      meshRef.current = null;
    };
    // The refs never change; they are listed only because they come from the caller.
  }, [client, selfId, iceServers, id, onRemoteStream, onRemoteScreen, entered, meshRef, localRef, myScreenRef]);
}

/** Media server: one connection per room key, reconnecting with a fresh token after a drop. */
function useLiveKit({
  auth,
  id,
  mediaRoomKey,
  media,
  onRemoteStream,
  onRemoteScreen,
  onData,
  onPeerJoined,
  setRemote,
  setScreens,
  setRemoved,
  sfuRef,
  localRef,
  myScreenRef,
}: {
  auth: AuthResponse | null;
  id: string;
  mediaRoomKey: string | null;
  media: LocalMedia;
  onRemoteStream: OnStream;
  onRemoteScreen: OnStream;
  onData: (topic: string, from: string, text: string) => void;
  onPeerJoined: (userId: string) => void;
  setRemote: (streams: Streams) => void;
  setScreens: (streams: Streams) => void;
  setRemoved: (removed: boolean) => void;
  sfuRef: Ref<LiveKitTransport | null>;
  localRef: Ref<MediaStream | null>;
  myScreenRef: Ref<MediaStream | null>;
}) {
  const [mediaConnection, setMediaConnection] = useState<MediaConnection | null>(null);
  // Bumped to reconnect to the media server after an unexpected disconnect.
  const [mediaAttempt, setMediaAttempt] = useState(0);
  useEffect(() => {
    if (!auth || !mediaRoomKey) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const transport = new LiveKitTransport({
      onRemoteStream,
      onRemoteScreen,
      onData,
      onPeerJoined,
      onConnection: (c) => {
        if (cancelled) return;
        setMediaConnection(c);
        // Dropped (server restart, network change): try again with a fresh token.
        if (c === "disconnected") retry = setTimeout(() => setMediaAttempt((n) => n + 1), 3000);
      },
      // Muted by a moderator on the media server: show it as switched off.
      onLocalMuted: (kind) => (kind === "audio" ? media.setMicOn(false) : media.setCamOn(false)),
    });
    sfuRef.current = transport;
    if (localRef.current) transport.setLocalStream(localRef.current);
    if (myScreenRef.current) transport.setScreen(myScreenRef.current);
    api
      .live(auth.token, id)
      .mediaToken()
      .then((access) => (cancelled ? undefined : transport.connect(access)))
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof ApiRequestError && e.code === "removed") return setRemoved(true);
        setMediaConnection("disconnected");
        retry = setTimeout(() => setMediaAttempt((n) => n + 1), 5000);
      });
    return () => {
      cancelled = true;
      clearTimeout(retry);
      transport.close();
      if (sfuRef.current === transport) sfuRef.current = null;
      setRemote(new Map());
      setScreens(new Map());
      setMediaConnection(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reconnects only when room, attempt or token change; auth is read just for its token, and media's setters only wrap stable state setters
  }, [mediaRoomKey, mediaAttempt, id, auth?.token, onRemoteStream, onRemoteScreen, onData, onPeerJoined]);
  return mediaConnection;
}

export function useMediaTransport({
  auth,
  client,
  id,
  state,
  me,
  live,
  sfu,
  inBreakout,
  entered,
  removed,
  members,
  media,
  actions,
  setRemoved,
}: {
  auth: AuthResponse | null;
  client: ReturnType<typeof useRealtimeClient>;
  id: string;
  state: LiveSessionState | null;
  me: Participant | undefined;
  live: boolean;
  sfu: boolean;
  inBreakout: boolean;
  entered: boolean;
  removed: boolean;
  /** Who is in the room right now (the session channel's presence). */
  members: PresenceMember[];
  media: LocalMedia;
  actions: RoomActions | null;
  setRemoved: (removed: boolean) => void;
}) {
  const [remote, setRemote, onRemoteStream] = useStreamMap();
  // Shared screens of others, and my own while I share.
  const [screens, setScreens, onRemoteScreen] = useStreamMap();
  const [myScreen, setMyScreen] = useState<MediaStream | null>(null);
  const myScreenRef = useRef<MediaStream | null>(null);
  const meshRef = useRef<MeshTransport | null>(null);
  const sfuRef = useRef<LiveKitTransport | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const board = useBoardChannel(actions, sfuRef);
  const { onData, onPeerJoined } = board;

  useInbox(auth && state ? topics.user(auth.user.tenantId, auth.user.id) : null, id, meshRef, board.deliver);

  const iceServers = state?.media.transport === "mesh" ? state.media.iceServers : undefined;
  const selfId = state?.me.userId;
  useMesh({ client, selfId, iceServers, id, entered, onRemoteStream, onRemoteScreen, meshRef, localRef, myScreenRef });

  const present = useMemo(() => new Set(members.map((m) => m.userId)), [members]);
  // Without a media server, whoever comes in is told about through presence; boards then send
  // them what is drawn so far (through the relay).
  const seenRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const before = seenRef.current;
    seenRef.current = present;
    if (!before || sfu || !entered) return;
    for (const userId of present) if (!before.has(userId) && userId !== selfId) onPeerJoined(userId);
  }, [present, sfu, entered, selfId, onPeerJoined]);
  const peers = useMemo(
    () => linkedPeers(state, me, present, { live, inBreakout }),
    [state, live, me, present, inBreakout],
  );
  const mediaRoomKey = mediaRoomKeyOf(me, { sfu, live, removed, entered, inBreakout });
  const mediaConnection = useLiveKit({
    auth,
    id,
    mediaRoomKey,
    media,
    onRemoteStream,
    onRemoteScreen,
    onData,
    onPeerJoined,
    setRemote,
    setScreens,
    setRemoved,
    sfuRef,
    localRef,
    myScreenRef,
  });

  const peerKey = peers.join(",");
  // Also when the mesh is (re)built, which happens after the people are known (one enters
  // from the lobby); this effect runs after the one that builds it.
  useEffect(() => {
    meshRef.current?.setPeers(peerKey ? peerKey.split(",") : []);
  }, [peerKey, client, selfId, iceServers, entered]);

  // Whatever I send right now goes to the transport in use.
  useEffect(() => {
    localRef.current = media.stream;
    meshRef.current?.setLocalStream(media.stream);
    sfuRef.current?.setLocalStream(media.stream);
  }, [media.stream]);

  return {
    remote,
    screens,
    myScreen,
    setMyScreen,
    myScreenRef,
    meshRef,
    sfuRef,
    present,
    peers,
    mediaConnection,
    boardChannel: board.channel,
    deliverBoard: board.deliver,
  };
}

export type MediaTransport = ReturnType<typeof useMediaTransport>;
