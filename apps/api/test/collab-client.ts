import WebSocket from "ws";
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import { COLLAB_MSG_AWARENESS, COLLAB_MSG_SYNC } from "@academy/contracts";

/** Minimal Node collaboration client for tests and load tests (the web app has its own provider). */
export class TestCollabClient {
  readonly doc = new Y.Doc();
  readonly awareness = new awarenessProtocol.Awareness(this.doc);
  readonly ws: WebSocket;
  role: string | null = null;
  closed: { code: number; reason: string } | null = null;
  private synced = false;
  private readonly ready: Promise<void>;

  constructor(baseUrl: string, docId: string, token: string) {
    this.ws = new WebSocket(`${baseUrl.replace(/^http/, "ws")}/v1/collab/${docId}`);
    this.ws.binaryType = "nodebuffer";
    this.ready = new Promise((resolve, reject) => {
      this.ws.on("open", () => this.ws.send(JSON.stringify({ op: "auth", token })));
      this.ws.on("message", (data: Buffer, isBinary: boolean) => {
        if (!isBinary) {
          const frame = JSON.parse(data.toString()) as { op: string; role?: string };
          if (frame.op === "ready") {
            this.role = frame.role!;
            // Ask for what we're missing once the server is ready for us.
            const enc = encoding.createEncoder();
            encoding.writeVarUint(enc, COLLAB_MSG_SYNC);
            syncProtocol.writeSyncStep1(enc, this.doc);
            this.ws.send(encoding.toUint8Array(enc));
          }
          return;
        }
        const decoder = decoding.createDecoder(new Uint8Array(data));
        const type = decoding.readVarUint(decoder);
        if (type === COLLAB_MSG_SYNC) {
          const enc = encoding.createEncoder();
          encoding.writeVarUint(enc, COLLAB_MSG_SYNC);
          const syncType = syncProtocol.readSyncMessage(decoder, enc, this.doc, this);
          if (encoding.length(enc) > 1) this.ws.send(encoding.toUint8Array(enc));
          if (syncType === syncProtocol.messageYjsSyncStep2 && !this.synced) {
            this.synced = true;
            resolve();
          }
        } else if (type === COLLAB_MSG_AWARENESS) {
          awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), this);
        }
      });
      this.ws.on("close", (code, reason) => {
        this.closed = { code, reason: reason.toString() };
        reject(new Error(`closed ${code} ${reason.toString()}`));
      });
      this.ws.on("error", reject);
    });
    this.ready.catch(() => {});
    this.doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === this || this.ws.readyState !== WebSocket.OPEN) return;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, COLLAB_MSG_SYNC);
      syncProtocol.writeUpdate(enc, update);
      this.ws.send(encoding.toUint8Array(enc));
    });
    this.awareness.on(
      "update",
      ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
        if (origin === this || this.ws.readyState !== WebSocket.OPEN) return;
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, COLLAB_MSG_AWARENESS);
        encoding.writeVarUint8Array(
          enc,
          awarenessProtocol.encodeAwarenessUpdate(this.awareness, [...added, ...updated, ...removed]),
        );
        this.ws.send(encoding.toUint8Array(enc));
      },
    );
  }

  /** Resolves once the initial sync with the server is complete. */
  whenSynced(): Promise<void> {
    return this.ready;
  }

  get text(): Y.Text {
    return this.doc.getText("text");
  }

  whenClosed(): Promise<{ code: number; reason: string }> {
    if (this.closed) return Promise.resolve(this.closed);
    return new Promise((resolve) =>
      this.ws.once("close", (code, reason) => resolve({ code, reason: reason.toString() })),
    );
  }

  close(): void {
    this.awareness.destroy();
    this.ws.close();
  }
}
