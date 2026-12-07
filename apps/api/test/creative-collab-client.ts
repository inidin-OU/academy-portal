import { WebSocket } from "ws";
import * as Y from "yjs";
import type { CreativeTextFrame } from "@academy/contracts";
import { waitMs } from "./helpers.js";
// 30 s in CI (waitMs): on a loaded CI host, once no test file finished in any worker for 24 s, a file of 0.1 s
// took 10 s, and one of the 20 connections opened then ran out of a 10 s limit with nothing else wrong.
export const until = async (fn: () => boolean, ms = waitMs(10000)) => {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > ms) throw new Error("condition timed out");
    await new Promise((r) => setTimeout(r, 15));
  }
};
export class CreativeTextClient {
  readonly doc = new Y.Doc();
  readonly text = this.doc.getText("text");
  socket?: WebSocket;
  revision = 0;
  editable = false;
  states = 0;
  closed: number | null = null;
  closeReason = "";
  fallback: string | null = null;
  members: { id: string; name: string }[] = [];
  pending: Uint8Array[] = [];
  constructor(
    public base: string,
    readonly spaceId: string,
    readonly artifactId: string,
    readonly token: string,
  ) {
    this.doc.on("update", (u: Uint8Array, origin: unknown) => {
      if (origin !== this) this.pending.push(u);
    });
  }
  get value() {
    return this.fallback ?? this.text.toString();
  }
  async connect(ticket?: string) {
    if (!ticket) {
      const r = await fetch(
        this.base + "/v1/creative/spaces/" + this.spaceId + "/artifacts/" + this.artifactId + "/text/session",
        { method: "POST", headers: { authorization: "Bearer " + this.token }, signal: AbortSignal.timeout(30000) },
      );
      if (!r.ok) throw Error("ticket " + r.status + " " + (await r.text()));
      ticket = ((await r.json()) as { ticket: string }).ticket;
    }
    const previous = this.states;
    this.closed = null;
    const socket = new WebSocket(this.base.replace(/^http/, "ws") + "/v1/creative/text/socket");
    this.socket = socket;
    socket.on("open", () => socket.send(JSON.stringify({ op: "auth", ticket })));
    socket.on("message", (raw) => {
      const f = JSON.parse(raw.toString()) as CreativeTextFrame;
      if (f.op === "state") {
        this.revision = f.revision;
        this.editable = f.editable;
        this.states++;
        if (f.update !== null) {
          this.fallback = null;
          Y.applyUpdate(this.doc, Buffer.from(f.update, "base64"), this);
        } else if (f.text !== null) this.fallback = f.text;
        if (socket.readyState === WebSocket.OPEN)
          socket.send(
            JSON.stringify({ op: "seen", vector: Buffer.from(Y.encodeStateVector(this.doc)).toString("base64") }),
          );
      } else if (f.op === "presence") this.members = f.members;
    });
    socket.on("close", (code, reason) => {
      if (this.socket === socket) {
        this.closed = code;
        this.closeReason = reason.toString();
      }
    });
    socket.on("error", () => {});
    await until(() => this.states > previous || this.closed !== null);
    if (this.closed !== null) throw Error("socket closed " + this.closed + " " + this.closeReason);
  }
  async push(update?: Uint8Array) {
    const sending = update ?? Y.mergeUpdates(this.pending),
      count = this.pending.length;
    const r = await fetch(
      this.base + "/v1/creative/spaces/" + this.spaceId + "/artifacts/" + this.artifactId + "/text/updates",
      {
        method: "POST",
        signal: AbortSignal.timeout(30000),
        headers: { authorization: "Bearer " + this.token, "content-type": "application/json" },
        body: JSON.stringify({ requestId: crypto.randomUUID(), update: Buffer.from(sending).toString("base64") }),
      },
    );
    const body = (await r.json()) as { revision: number; error?: string };
    if (r.ok && !update) {
      this.pending.splice(0, count);
      this.revision = body.revision;
    }
    return { status: r.status, body };
  }
  pull() {
    this.socket?.send(
      JSON.stringify({ op: "pull", vector: Buffer.from(Y.encodeStateVector(this.doc)).toString("base64") }),
    );
  }
  async close() {
    const s = this.socket;
    if (!s || s.readyState === s.CLOSED) return;
    s.close();
    await until(() => s.readyState === s.CLOSED);
  }
  async destroy() {
    await this.close();
    this.doc.destroy();
  }
}
