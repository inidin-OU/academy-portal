"use client";

import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import { COLLAB_MSG_AWARENESS, COLLAB_MSG_SYNC, type CollabServerFrame, type HubRole } from "@academy/contracts";
import { API_URL } from "./api-base";

export type CollabStatus = "connecting" | "synced" | "offline" | "denied";

/** Distinct, readable presence colours (categorical palette order). */
const COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#4a3aa7", "#e34948"];
export const colorFor = (id: string) =>
  COLORS[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length]!;

/**
 * Browser side of collaborative document sync (HLD §11.3) over
 * `/v1/collab/:docId`. Edits made while disconnected stay in the local
 * Y.Doc and merge on reconnect. Close code 4000 means "access changed":
 * reconnect at once and be authorised again; 4401/4404 mean no access.
 */
export class CollabProvider {
  readonly doc = new Y.Doc();
  readonly awareness = new awarenessProtocol.Awareness(this.doc);
  status: CollabStatus = "connecting";
  role: HubRole | null = null;
  private ws: WebSocket | null = null;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly docId: string,
    private readonly token: string,
    user: { id: string; name: string },
  ) {
    const color = colorFor(user.id);
    this.awareness.setLocalStateField("user", { id: user.id, name: user.name, color, colorLight: `${color}33` });
    this.doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === this) return;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, COLLAB_MSG_SYNC);
      syncProtocol.writeUpdate(enc, update);
      this.send(encoding.toUint8Array(enc));
    });
    this.awareness.on(
      "update",
      ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
        if (origin === this) return;
        this.sendAwareness([...added, ...updated, ...removed]);
      },
    );
    window.addEventListener("beforeunload", this.onUnload);
    window.addEventListener("offline", this.onOffline);
    window.addEventListener("online", this.onOnline);
    this.connect();
  }

  // The browser knows before the socket does: stop at once, resume as soon as the network is back.
  private onOffline = () => this.ws?.close(4999, "offline");
  private onOnline = () => {
    clearTimeout(this.timer);
    if (!this.ws) this.connect();
  };

  /** Re-renders on status or role changes. */
  subscribe(l: () => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private setStatus(s: CollabStatus) {
    this.status = s;
    this.listeners.forEach((l) => l());
  }

  private onUnload = () => awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], "unload");

  /** Frames produced before the server said "ready" (e.g. our reply to its sync step 1) wait here. */
  private outbox: Uint8Array[] = [];

  private send(data: Uint8Array) {
    if (this.ws?.readyState === WebSocket.OPEN && this.role) this.ws.send(data as Uint8Array<ArrayBuffer>);
    else if (this.ws) this.outbox.push(data);
  }

  private sendAwareness(clients: number[]) {
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, COLLAB_MSG_AWARENESS);
    encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(this.awareness, clients));
    this.send(encoding.toUint8Array(enc));
  }

  private connect() {
    if (this.destroyed) return;
    this.role = null;
    this.outbox = [];
    if (!navigator.onLine) return this.setStatus("offline");
    this.setStatus(this.status === "synced" ? "offline" : "connecting");
    const ws = new WebSocket(`${API_URL.replace(/^http/, "ws")}/v1/collab/${this.docId}`);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ op: "auth", token: this.token }));
    ws.onmessage = (ev) => {
      if (typeof ev.data === "string") {
        const frame = JSON.parse(ev.data) as CollabServerFrame;
        if (frame.op === "ready") {
          this.role = frame.role;
          this.retry = 0;
          for (const f of this.outbox.splice(0)) this.send(f);
          const enc = encoding.createEncoder();
          encoding.writeVarUint(enc, COLLAB_MSG_SYNC);
          syncProtocol.writeSyncStep1(enc, this.doc);
          this.send(encoding.toUint8Array(enc));
          this.sendAwareness([this.doc.clientID]);
          this.listeners.forEach((l) => l());
        }
        return;
      }
      const decoder = decoding.createDecoder(new Uint8Array(ev.data as ArrayBuffer));
      const type = decoding.readVarUint(decoder);
      if (type === COLLAB_MSG_SYNC) {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, COLLAB_MSG_SYNC);
        const syncType = syncProtocol.readSyncMessage(decoder, enc, this.doc, this);
        if (encoding.length(enc) > 1) this.send(encoding.toUint8Array(enc));
        if (syncType === syncProtocol.messageYjsSyncStep2) this.setStatus("synced");
      } else if (type === COLLAB_MSG_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), this);
      }
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      // Others' cursors are stale once we lose the connection.
      const others = [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID);
      awarenessProtocol.removeAwarenessStates(this.awareness, others, this);
      if (this.destroyed) return;
      if (ev.code === 4401 || ev.code === 4404) return this.setStatus("denied");
      this.setStatus(this.status === "synced" || ev.code === 4999 ? "offline" : "connecting");
      // Offline: the "online" event reconnects.
      if (!navigator.onLine) return;
      const delay = ev.code === 4000 ? 0 : Math.min(15_000, 500 * 2 ** this.retry++) * (0.5 + Math.random() / 2);
      this.timer = setTimeout(() => this.connect(), delay);
    };
  }

  destroy() {
    this.destroyed = true;
    clearTimeout(this.timer);
    window.removeEventListener("beforeunload", this.onUnload);
    window.removeEventListener("offline", this.onOffline);
    window.removeEventListener("online", this.onOnline);
    this.onUnload();
    this.ws?.close();
    this.awareness.destroy();
    this.doc.destroy();
  }
}
