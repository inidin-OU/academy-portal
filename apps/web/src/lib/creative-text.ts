import * as Y from "yjs";
import { Awareness } from "y-protocols/awareness";
import type { CreativeTextFrame, CreativeTextUpdate } from "@academy/contracts";
import { api, ApiRequestError } from "./api";

export interface CreativeTextState {
  status: "connecting" | "live" | "offline" | "blocked" | "invalid";
  ready: boolean;
  editable: boolean;
  pending: boolean;
  revision: number;
  title: string;
  fallback: string | null;
  members: { id: string; name: string }[];
}
const base64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 16384) s += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(s);
};
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
/** Private working text is kept in memory only. HTTP acknowledges committed updates; sockets deliver authorized deltas. */
export class CreativeTextProvider {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);
  /** Plain documents edit this; a document with a canvas edits the fragment "doc" instead and never creates it. */
  get text() {
    return this.doc.getText("text");
  }
  private state: CreativeTextState = {
    status: "connecting",
    ready: false,
    editable: false,
    pending: false,
    revision: 0,
    title: "",
    fallback: null,
    members: [],
  };
  private updates: Uint8Array[] = [];
  private batch?: { body: CreativeTextUpdate; count: number };
  private sending = false;
  private socket?: WebSocket;
  private destroyed = false;
  private generation = 0;
  private retry = 0;
  private connectTimer?: ReturnType<typeof setTimeout>;
  private flushTimer?: ReturnType<typeof setTimeout>;
  constructor(
    private token: string,
    readonly spaceId: string,
    readonly artifactId: string,
    private changed: (s: CreativeTextState) => void,
  ) {
    this.doc.on("update", this.onUpdate);
    window.addEventListener("online", this.online);
    void this.connect();
  }
  private emit() {
    if (!this.destroyed) this.changed({ ...this.state, pending: this.updates.length > 0 });
  }
  private onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this || this.destroyed) return;
    this.updates.push(update);
    this.emit();
    this.scheduleFlush(150);
  };
  private online = () => {
    if (!this.destroyed) {
      this.retry = 0;
      void this.connect();
    }
  };
  setToken(token: string) {
    if (this.token !== token) {
      this.token = token;
      this.retry = 0;
      void this.connect();
    }
  }
  private disconnect() {
    const socket = this.socket;
    this.socket = undefined;
    if (socket) {
      socket.onmessage = null;
      socket.onclose = null;
      socket.onerror = null;
      // Closing while still connecting makes the browser log an error (React mounts twice in development): close once open.
      if (socket.readyState === WebSocket.CONNECTING) socket.onopen = () => socket.close();
      else {
        socket.onopen = null;
        socket.close();
      }
    }
  }
  private later() {
    if (this.destroyed || this.state.status === "blocked" || this.state.status === "invalid") return;
    clearTimeout(this.connectTimer);
    this.connectTimer = setTimeout(() => void this.connect(), Math.min(30000, 500 * 2 ** Math.min(6, this.retry++)));
  }
  private async connect() {
    const generation = ++this.generation;
    clearTimeout(this.connectTimer);
    this.disconnect();
    this.state.status = this.state.ready ? "offline" : "connecting";
    this.state.members = [];
    this.emit();
    try {
      const ticket = await api
        .creative(this.token)
        .textSession(this.spaceId, this.artifactId, AbortSignal.timeout(30000));
      if (this.destroyed || generation !== this.generation) return;
      const socket = new WebSocket(ticket.socketUrl);
      this.socket = socket;
      socket.onopen = () => socket.send(JSON.stringify({ op: "auth", ticket: ticket.ticket }));
      socket.onmessage = (event) => {
        if (this.destroyed || this.socket !== socket) return;
        try {
          const frame = JSON.parse(String(event.data)) as CreativeTextFrame;
          if (frame.op === "state") {
            if (frame.update !== null) {
              Y.applyUpdate(this.doc, bytes(frame.update), this);
              this.state.fallback = null;
            } else this.state.fallback = frame.text;
            Object.assign(this.state, {
              status: "live",
              ready: true,
              editable: frame.editable,
              revision: Math.max(this.state.revision, frame.revision),
              title: frame.title,
            });
            this.retry = 0;
            this.seen(false);
            this.scheduleFlush(0);
          } else if (frame.op === "presence") this.state.members = frame.members;
          else if (frame.op === "error" && frame.code === "forbidden") {
            this.state.status = "blocked";
            this.state.editable = false;
          }
          this.emit();
        } catch {
          this.state.status = "invalid";
          this.state.editable = false;
          this.disconnect();
          this.emit();
        }
      };
      socket.onclose = (event) => {
        if (this.destroyed || this.socket !== socket) return;
        this.socket = undefined;
        this.state.members = [];
        if ([4401, 4403].includes(event.code)) {
          this.state.status = "blocked";
          this.state.editable = false;
        } else if (this.state.status !== "blocked") {
          this.state.status = "offline";
          this.later();
        }
        this.emit();
      };
      socket.onerror = () => {}; // close owns reconnect; a pending update is never discarded.
    } catch (e) {
      if (this.destroyed || generation !== this.generation) return;
      if (e instanceof ApiRequestError && [401, 403, 404].includes(e.status)) {
        this.state.status = "blocked";
        this.state.editable = false;
      } else {
        this.state.status = "offline";
        this.later();
      }
      this.emit();
    }
  }
  private seen(force: boolean) {
    if (this.socket?.readyState === WebSocket.OPEN)
      this.socket.send(JSON.stringify({ op: force ? "pull" : "seen", vector: base64(Y.encodeStateVector(this.doc)) }));
  }
  private scheduleFlush(delay: number) {
    clearTimeout(this.flushTimer);
    if (this.destroyed) return;
    this.flushTimer = setTimeout(() => void this.flush(), delay);
  }
  private async flush() {
    if (
      this.destroyed ||
      this.sending ||
      !this.updates.length ||
      !this.state.ready ||
      !this.state.editable ||
      ["blocked", "invalid"].includes(this.state.status)
    )
      return;
    this.batch ??= {
      body: { requestId: crypto.randomUUID(), update: base64(Y.mergeUpdates(this.updates)) },
      count: this.updates.length,
    };
    const batch = this.batch;
    this.sending = true;
    try {
      const ack = await api
        .creative(this.token)
        .updateText(this.spaceId, this.artifactId, batch.body, AbortSignal.timeout(30000));
      if (this.destroyed) return;
      this.updates.splice(0, batch.count);
      this.batch = undefined;
      this.state.revision = Math.max(this.state.revision, ack.revision);
      this.seen(true);
      this.emit();
    } catch (e) {
      if (this.destroyed) return;
      if (e instanceof ApiRequestError && [401, 403, 404].includes(e.status)) {
        this.state.status = "blocked";
        this.state.editable = false;
      } else if (e instanceof ApiRequestError && [400, 413, 422].includes(e.status)) {
        this.state.status = "invalid";
        this.state.editable = false;
      } else this.state.status = "offline";
      this.emit();
    } finally {
      this.sending = false;
      if (this.updates.length && !this.destroyed) this.scheduleFlush(this.state.status === "live" ? 150 : 2000);
    }
  }
  get value() {
    return this.state.fallback ?? this.text.toString();
  }
  destroy() {
    this.destroyed = true;
    this.generation++;
    clearTimeout(this.connectTimer);
    clearTimeout(this.flushTimer);
    this.disconnect();
    window.removeEventListener("online", this.online);
    this.doc.off("update", this.onUpdate);
    this.awareness.destroy();
    this.doc.destroy();
  }
}
