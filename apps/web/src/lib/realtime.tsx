"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { ClientMessage, PresenceMember, ServerMessage } from "@academy/contracts";
import { WS_URL } from "./api";

type Handler = (msg: ServerMessage) => void;
export type ConnectionState = "connecting" | "open" | "closed";

/**
 * One multiplexed WebSocket per tab. Topics are reference-counted so several
 * components can share a subscription, and re-subscribed after reconnects.
 */
class RealtimeClient {
  private ws: WebSocket | null = null;
  private readonly topics = new Map<string, { handlers: Set<Handler>; presence: boolean }>();
  private readonly stateListeners = new Set<(s: ConnectionState) => void>();
  private retry = 0;
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  state: ConnectionState = "connecting";

  constructor(private readonly token: string) {
    this.connect();
  }

  private setState(s: ConnectionState) {
    this.state = s;
    for (const l of this.stateListeners) l(s);
  }

  private connect() {
    this.setState("connecting");
    const ws = new WebSocket(WS_URL);
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ op: "auth", token: this.token } satisfies ClientMessage));
    ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data)) as ServerMessage;
      if (msg.op === "ready") {
        this.retry = 0;
        this.setState("open");
        for (const [topic, t] of this.topics) this.send({ op: "subscribe", topic, presence: t.presence });
        return;
      }
      const topic = "topic" in msg ? msg.topic : undefined;
      if (topic) this.topics.get(topic)?.handlers.forEach((h) => h(msg));
    };
    ws.onclose = (ev) => {
      this.setState("closed");
      // 4401 = token rejected; reconnecting with the same token will not help.
      if (this.closed || ev.code === 4401) return;
      const delay = Math.min(30_000, 500 * 2 ** this.retry++) * (0.5 + Math.random() / 2);
      this.timer = setTimeout(() => this.connect(), delay);
    };
  }

  private send(msg: ClientMessage) {
    if (this.ws?.readyState === WebSocket.OPEN && this.state === "open") this.ws.send(JSON.stringify(msg));
  }

  subscribe(topic: string, handler: Handler, presence = false): () => void {
    let t = this.topics.get(topic);
    if (!t) {
      t = { handlers: new Set(), presence };
      this.topics.set(topic, t);
      this.send({ op: "subscribe", topic, presence });
    }
    t.handlers.add(handler);
    return () => {
      const cur = this.topics.get(topic);
      if (!cur) return;
      cur.handlers.delete(handler);
      if (cur.handlers.size === 0) {
        this.topics.delete(topic);
        this.send({ op: "unsubscribe", topic });
      }
    };
  }

  publish(topic: string, data: unknown) {
    this.send({ op: "publish", topic, data });
  }

  /**
   * "Is typing" in a conversation, relayed by the gateway to its other participants: with the
   * platform's team, or in the organisation's inbox (ADR 0424).
   */
  typing(conversationId: string, scope: "platform" | "inbox" = "platform") {
    this.send({ op: "typing", conversationId, ...(scope === "inbox" && { scope }) });
  }

  /** WebRTC signaling to one participant of a live session (relayed by the gateway). */
  signal(sessionId: string, to: string, data: unknown) {
    this.send({ op: "signal", sessionId, to, data });
  }

  onState(l: (s: ConnectionState) => void): () => void {
    this.stateListeners.add(l);
    return () => this.stateListeners.delete(l);
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.ws?.close();
  }
}

const RealtimeContext = createContext<RealtimeClient | null>(null);

export function RealtimeProvider({ token, children }: { token: string; children: ReactNode }) {
  const [client, setClient] = useState<RealtimeClient | null>(null);
  useEffect(() => {
    const c = new RealtimeClient(token);
    setClient(c);
    return () => c.close();
  }, [token]);
  return <RealtimeContext.Provider value={client}>{children}</RealtimeContext.Provider>;
}

export type { RealtimeClient };

/** The account a session token belongs to (its `acc` claim; an account session's subject), or null. */
export function accountOfToken(token: string): string | null {
  try {
    const payload = token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(payload)) as { acc?: string; sub?: string; kind?: string };
    return claims.acc ?? (claims.kind === "account" ? (claims.sub ?? null) : null);
  } catch {
    return null;
  }
}

export function useRealtimeClient(): RealtimeClient | null {
  return useContext(RealtimeContext);
}

export function useConnectionState(): ConnectionState {
  const client = useContext(RealtimeContext);
  const [state, setState] = useState<ConnectionState>(client?.state ?? "connecting");
  useEffect(() => {
    if (!client) return;
    setState(client.state);
    return client.onState(setState);
  }, [client]);
  return state;
}

/** Subscribes to `topic` for the component's lifetime; `onMessage` always sees the latest closure. */
export function useTopic(topic: string | null, onMessage: (data: unknown) => void, opts: { presence?: boolean } = {}) {
  const client = useContext(RealtimeContext);
  const handlerRef = useRef(onMessage);
  handlerRef.current = onMessage;
  const [members, setMembers] = useState<PresenceMember[]>([]);
  const presence = opts.presence ?? false;

  useEffect(() => {
    if (!client || !topic) return;
    return client.subscribe(
      topic,
      (msg) => {
        if (msg.op === "message") handlerRef.current(msg.data);
        else if (msg.op === "subscribed" && msg.presence) setMembers(msg.presence);
        else if (msg.op === "presence") {
          setMembers((cur) => {
            const rest = cur.filter((m) => m.userId !== msg.member.userId);
            return msg.event === "join" ? [...rest, msg.member] : rest;
          });
        }
      },
      presence,
    );
  }, [client, topic, presence]);

  return {
    members,
    publish: (data: unknown) => {
      if (topic) client?.publish(topic, data);
    },
  };
}
