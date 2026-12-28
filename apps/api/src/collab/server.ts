// The collaborative editing server: Yjs documents shared over WebSockets, kept in step across nodes through Redis.
import { randomUUID } from "node:crypto";
import type { Redis } from "ioredis";
import type { WebSocket } from "ws";
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import { COLLAB_MSG_AWARENESS, COLLAB_MSG_SYNC, LAB_COLLAB_FILES, LabFiles, type HubRole } from "@academy/contracts";
import { asSystem, withTenant, type Sql } from "../db/client.js";
import { appendEvent } from "../events/outbox.js";
import { debugIgnored, warnIgnored } from "../logging/ignored.js";

interface Logger {
  error(obj: unknown, msg?: string): void;
}

/** Cross-node message types (Redis pub/sub). */
const NODE_UPDATE = 0;
const NODE_AWARENESS = 1;
/** "I just loaded this doc; send me what I'm missing" (a state vector). */
const NODE_SYNC_REQUEST = 2;
/** Close every connection to the document (deleted, or access changed). */
const NODE_CLOSE = 3;

/** Close code asking clients to reconnect, which re-runs authorisation. */
export const COLLAB_REAUTHORIZE = 4000;

/** Updates are written in small batches. */
const FLUSH_MS = 150;
/** Fold the update log into the snapshot after this many rows. */
const COMPACT_EVERY = 200;
/** A failed write comes again by itself, waiting twice as long each time, up to this. */
const RETRY_MAX_MS = 10_000;
/** A document dropped at shutdown tries its last writes this often before it gives them up. */
const SHUTDOWN_TRIES = 5;
/** Keep an idle document in memory for a while: reconnects are common. */
const UNLOAD_AFTER_MS = 30_000;
/** `doc.changed` (search/indexing, activity) at most this often per document. */
const CHANGE_EVENT_EVERY_MS = 60_000;

/** Updates applied from another node: neither re-published nor persisted again. */
const REMOTE = Symbol("remote");
/** Updates loaded from the database. */
const STORAGE = Symbol("storage");

interface Conn {
  socket: WebSocket;
  role: HubRole;
  /** Awareness client ids this connection announced, removed when it closes. */
  clients: Set<number>;
}

interface LiveDoc {
  id: string;
  tenantId: string;
  /** Null for a document of a mentoring workspace. */
  hubId: string | null;
  kind: string;
  title: string;
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  conns: Map<WebSocket, Conn>;
  pending: Uint8Array[];
  flushTimer?: ReturnType<typeof setTimeout>;
  flushing: Promise<void>;
  /** Writes that failed in a row: the next retry waits longer. */
  failures: number;
  unloadTimer?: ReturnType<typeof setTimeout>;
  lastChangeEvent: number;
}

export interface DocMeta {
  id: string;
  tenantId: string;
  hubId: string;
  kind: string;
  title: string;
}

const channel = (docId: string) => `collab:${docId}`;

/**
 * Collaborative document server (HLD §11.3): a relay and persistence node,
 * not a transformation authority. Each node keeps live documents in memory,
 * fans updates out to its own connections and, through Redis pub/sub, to
 * other nodes; updates are appended to PostgreSQL and periodically compacted
 * into a snapshot. Viewers receive updates, but their writes are dropped.
 */
export class CollabServer {
  readonly nodeId = randomUUID();
  private readonly docs = new Map<string, Promise<LiveDoc>>();

  constructor(private readonly deps: { sql: Sql; pub: Redis; sub: Redis; log: Logger }) {
    deps.sub.on("messageBuffer", (ch: Buffer, msg: Buffer) => {
      const name = ch.toString();
      if (!name.startsWith("collab:")) return;
      const live = this.docs.get(name.slice("collab:".length));
      if (live)
        void live
          .then((d) => this.onNodeMessage(d, msg))
          .catch(
            warnIgnored(
              "collab.node-message",
              "another node's update couldn't be applied: the document's clients resync on their next change",
            ),
          );
    });
  }

  /** Number of documents currently held in memory (for tests and metrics). */
  get liveDocuments(): number {
    return this.docs.size;
  }

  /** Attaches an authorised connection to a document and runs the sync protocol on it. */
  async attach(socket: WebSocket, meta: DocMeta, role: HubRole): Promise<void> {
    const live = await this.load(meta);
    clearTimeout(live.unloadTimer);
    const conn: Conn = { socket, role, clients: new Set() };
    live.conns.set(socket, conn);

    socket.on("message", (data: Buffer, isBinary: boolean) => {
      if (!isBinary) return;
      try {
        this.onClientMessage(live, conn, new Uint8Array(data));
      } catch (err) {
        this.deps.log.error({ err, doc: live.id }, "bad collab message");
        socket.close(1007, "invalid message");
      }
    });
    socket.on("close", () => this.detach(live, conn));

    // Start the sync handshake: the client answers with whatever we are missing.
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, COLLAB_MSG_SYNC);
    syncProtocol.writeSyncStep1(encoder, live.doc);
    this.send(conn, encoding.toUint8Array(encoder));
    const states = live.awareness.getStates();
    if (states.size > 0) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, COLLAB_MSG_AWARENESS);
      encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(live.awareness, [...states.keys()]));
      this.send(conn, encoding.toUint8Array(enc));
    }
  }

  /**
   * Disconnects everyone from these documents on every node: with
   * `COLLAB_REAUTHORIZE` clients reconnect and are authorised afresh (after a
   * membership change); 4404 tells them the document is gone.
   */
  revoke(docIds: string[], code = COLLAB_REAUTHORIZE): void {
    const payload = new Uint8Array([code >> 8, code & 0xff]);
    for (const id of docIds) {
      void this.closeLocal(id, code);
      this.publishToNodes(id, NODE_CLOSE, payload);
    }
  }

  private async closeLocal(docId: string, code: number): Promise<void> {
    const live = await this.docs
      .get(docId)
      ?.catch(debugIgnored("collab.close-unopened", "a document that failed to open has nothing to close"));
    if (!live) return;
    for (const c of live.conns.values())
      c.socket.close(code, code === COLLAB_REAUTHORIZE ? "access changed" : "document closed");
  }

  /** Writes out pending updates and drops every document (shutdown). */
  async shutdown(): Promise<void> {
    // A copy: the map changes while the loop waits.
    for (const p of Array.from(this.docs.values())) {
      const live = await p.catch(
        debugIgnored("collab.shutdown-unopened", "a document that failed to open has nothing to write at shutdown"),
      );
      if (!live) continue;
      for (const c of live.conns.values()) c.socket.close(1001, "server shutting down");
      await this.unload(live, true);
    }
  }

  private send(conn: Conn, message: Uint8Array): void {
    if (conn.socket.readyState === conn.socket.OPEN) conn.socket.send(message);
  }

  private load(meta: DocMeta): Promise<LiveDoc> {
    let p = this.docs.get(meta.id);
    if (!p) {
      p = this.open(meta).catch((err) => {
        this.docs.delete(meta.id);
        throw err;
      });
      this.docs.set(meta.id, p);
    }
    return p;
  }

  private async open(meta: DocMeta): Promise<LiveDoc> {
    const doc = new Y.Doc({ gc: true });
    const awareness = new awarenessProtocol.Awareness(doc);
    awareness.setLocalState(null); // The server has no presence of its own.
    const live: LiveDoc = {
      ...meta,
      doc,
      awareness,
      conns: new Map(),
      pending: [],
      flushing: Promise.resolve(),
      failures: 0,
      lastChangeEvent: 0,
    };

    // Subscribe before reading storage, so nothing published meanwhile is missed.
    await this.deps.sub.subscribe(channel(meta.id));
    const rows = await withTenant(this.deps.sql, { tenantId: meta.tenantId }, async (tx) => {
      await asSystem(tx);
      const [d] = await tx<{ snapshot: Buffer | null }[]>`select snapshot from collab_docs where id = ${meta.id}`;
      const updates = await tx<
        { data: Buffer }[]
      >`select data from collab_updates where doc_id = ${meta.id} order by id`;
      return [d?.snapshot, ...updates.map((u) => u.data)].filter((b): b is Buffer => !!b);
    });
    if (rows.length) Y.applyUpdate(doc, Y.mergeUpdates(rows.map((b) => new Uint8Array(b))), STORAGE);

    doc.on("update", (update: Uint8Array, origin: unknown) => this.onDocUpdate(live, update, origin));
    awareness.on(
      "update",
      ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
        const changed = [...added, ...updated, ...removed];
        const conn = origin && typeof origin === "object" && "clients" in origin ? (origin as Conn) : undefined;
        if (conn) {
          for (const id of added) conn.clients.add(id);
          for (const id of removed) conn.clients.delete(id);
        }
        const update = awarenessProtocol.encodeAwarenessUpdate(awareness, changed);
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, COLLAB_MSG_AWARENESS);
        encoding.writeVarUint8Array(enc, update);
        const message = encoding.toUint8Array(enc);
        for (const c of live.conns.values()) if (c !== conn) this.send(c, message);
        if (origin !== REMOTE) this.publishToNodes(live.id, NODE_AWARENESS, update);
      },
    );

    // Other nodes may hold updates they have not written yet: ask them.
    this.publishToNodes(meta.id, NODE_SYNC_REQUEST, Y.encodeStateVector(doc));
    return live;
  }

  private onClientMessage(live: LiveDoc, conn: Conn, data: Uint8Array): void {
    const decoder = decoding.createDecoder(data);
    const type = decoding.readVarUint(decoder);
    if (type === COLLAB_MSG_SYNC) {
      const syncType = decoding.readVarUint(decoder);
      if (syncType === syncProtocol.messageYjsSyncStep1) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, COLLAB_MSG_SYNC);
        syncProtocol.readSyncStep1(decoder, encoder, live.doc);
        this.send(conn, encoding.toUint8Array(encoder));
      } else if (syncType === syncProtocol.messageYjsSyncStep2 || syncType === syncProtocol.messageYjsUpdate) {
        // Read-only members receive updates but cannot make them.
        if (conn.role === "viewer") return;
        syncProtocol.readSyncStep2(decoder, live.doc, conn);
      }
    } else if (type === COLLAB_MSG_AWARENESS) {
      awarenessProtocol.applyAwarenessUpdate(live.awareness, decoding.readVarUint8Array(decoder), conn);
    }
  }

  private onDocUpdate(live: LiveDoc, update: Uint8Array, origin: unknown): void {
    if (origin === STORAGE) return;
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, COLLAB_MSG_SYNC);
    syncProtocol.writeUpdate(enc, update);
    const message = encoding.toUint8Array(enc);
    for (const c of live.conns.values()) if (c !== origin) this.send(c, message);
    if (origin === REMOTE) return;
    // This node received the edit, so this node publishes and stores it.
    this.publishToNodes(live.id, NODE_UPDATE, update);
    live.pending.push(update);
    this.scheduleFlush(live, FLUSH_MS);
  }

  /** One write at a time per document; an edit doesn't hurry a retry that is waiting. */
  private scheduleFlush(live: LiveDoc, delay: number): void {
    live.flushTimer ??= setTimeout(() => {
      live.flushTimer = undefined;
      live.flushing = live.flushing.then(() => this.flush(live));
    }, delay);
  }

  private retryDelay(live: LiveDoc): number {
    return Math.min(FLUSH_MS * 2 ** live.failures, RETRY_MAX_MS);
  }

  private publishToNodes(docId: string, type: number, payload: Uint8Array): void {
    const enc = encoding.createEncoder();
    encoding.writeVarString(enc, this.nodeId);
    encoding.writeVarUint(enc, type);
    encoding.writeVarUint8Array(enc, payload);
    this.deps.pub
      .publish(channel(docId), Buffer.from(encoding.toUint8Array(enc)))
      .catch((err) => this.deps.log.error({ err }, "collab publish failed"));
  }

  private onNodeMessage(live: LiveDoc, msg: Buffer): void {
    const decoder = decoding.createDecoder(new Uint8Array(msg));
    if (decoding.readVarString(decoder) === this.nodeId) return;
    const type = decoding.readVarUint(decoder);
    const payload = decoding.readVarUint8Array(decoder);
    if (type === NODE_UPDATE) Y.applyUpdate(live.doc, payload, REMOTE);
    else if (type === NODE_AWARENESS) awarenessProtocol.applyAwarenessUpdate(live.awareness, payload, REMOTE);
    else if (type === NODE_SYNC_REQUEST) {
      const diff = Y.encodeStateAsUpdate(live.doc, payload);
      // An empty diff is 2 bytes; only answer when there is something to send.
      if (diff.length > 2) this.publishToNodes(live.id, NODE_UPDATE, diff);
    } else if (type === NODE_CLOSE) {
      void this.closeLocal(live.id, (payload[0]! << 8) | payload[1]!);
    }
  }

  /**
   * Writes the waiting edits. A failed write keeps them and comes again by itself (they would
   * otherwise wait for the next edit); a failed compaction leaves the stored batch as it is, so
   * nothing is written twice, and the next compaction folds it in.
   */
  private async flush(live: LiveDoc): Promise<void> {
    const batch = live.pending.splice(0);
    if (!batch.length) return;
    const lastChange = live.lastChangeEvent;
    const emitChange = Date.now() - lastChange > CHANGE_EVENT_EVERY_MS;
    if (emitChange) live.lastChangeEvent = Date.now();
    let total: number;
    try {
      total = await this.persist(live, batch, emitChange);
    } catch (err) {
      live.pending.unshift(...batch);
      live.lastChangeEvent = lastChange;
      live.failures++;
      const retryInMs = this.retryDelay(live);
      this.deps.log.error(
        { err, doc: live.id, updates: live.pending.length, retryInMs },
        "persisting collab updates failed",
      );
      this.scheduleFlush(live, retryInMs);
      return;
    }
    live.failures = 0;
    if (total >= COMPACT_EVERY) {
      await this.compact(live).catch((err) =>
        this.deps.log.error({ err, doc: live.id }, "compacting collab updates failed"),
      );
    }
  }

  /** Stores one batch; returns the length of the document's update log. */
  private persist(live: LiveDoc, batch: Uint8Array[], emitChange: boolean): Promise<number> {
    return withTenant(this.deps.sql, { tenantId: live.tenantId }, async (tx) => {
      await asSystem(tx);
      await tx`
        insert into collab_updates ${tx(
          batch.map((u) => ({ tenantId: live.tenantId, docId: live.id, data: Buffer.from(u) })),
          "tenantId",
          "docId",
          "data",
        )}
      `;
      await tx`update collab_docs set updated_at = now() where id = ${live.id}`;
      // A shared lab project's files follow its document, for runs, versions and hand-ins (ADR 0107).
      if (live.kind === "lab") {
        const files = LabFiles.safeParse(
          Object.fromEntries(
            [...live.doc.getMap<Y.Text>(LAB_COLLAB_FILES).entries()].map(([name, text]) => [name, text.toString()]),
          ),
        );
        if (files.success) {
          await tx`
            update lab_projects set files = ${tx.json(files.data)}, revision = revision + 1, updated_at = now()
            where id = (select lab_project_id from collab_docs where id = ${live.id})
          `;
        }
      }
      // Mentoring documents stay out of the activity feed.
      if (emitChange && live.hubId) {
        await tx`update hubs set updated_at = now() where id = ${live.hubId}`;
        await appendEvent(
          tx,
          live.tenantId,
          "doc.changed",
          { docId: live.id, hubId: live.hubId, kind: live.kind, title: live.title },
          `collab-docs/${live.id}`,
        );
      }
      const [c] = await tx<{ n: number }[]>`select count(*)::int as n from collab_updates where doc_id = ${live.id}`;
      return c!.n;
    });
  }

  /**
   * Folds the update log into the snapshot. Works purely from storage (not
   * from this node's memory), so updates another node stored but this node
   * has not seen yet are never dropped.
   */
  async compact(live: Pick<LiveDoc, "id" | "tenantId">): Promise<void> {
    await withTenant(this.deps.sql, { tenantId: live.tenantId }, async (tx) => {
      await asSystem(tx);
      const [d] = await tx<
        { snapshot: Buffer | null }[]
      >`select snapshot from collab_docs where id = ${live.id} for update`;
      const updates = await tx<
        { id: string; data: Buffer }[]
      >`select id, data from collab_updates where doc_id = ${live.id} order by id`;
      if (!updates.length) return;
      const parts = [d?.snapshot, ...updates.map((u) => u.data)]
        .filter((b): b is Buffer => !!b)
        .map((b) => new Uint8Array(b));
      const doc = new Y.Doc();
      Y.applyUpdate(doc, Y.mergeUpdates(parts));
      const snapshot = Buffer.from(Y.encodeStateAsUpdate(doc));
      doc.destroy();
      await tx`update collab_docs set snapshot = ${snapshot} where id = ${live.id}`;
      await tx`delete from collab_updates where doc_id = ${live.id} and id <= ${updates[updates.length - 1]!.id}`;
    });
  }

  private detach(live: LiveDoc, conn: Conn): void {
    live.conns.delete(conn.socket);
    if (conn.clients.size) awarenessProtocol.removeAwarenessStates(live.awareness, [...conn.clients], null);
    if (live.conns.size === 0) this.scheduleUnload(live);
  }

  private scheduleUnload(live: LiveDoc): void {
    clearTimeout(live.unloadTimer);
    live.unloadTimer = setTimeout(() => {
      if (live.conns.size === 0) void this.unload(live);
    }, UNLOAD_AFTER_MS);
  }

  /**
   * Drops a document once its edits are stored. An idle one whose write failed stays in memory,
   * its retry running, and is tried again later; at shutdown the last writes are tried a few
   * times, and what still can't be stored is named in the log.
   */
  private async unload(live: LiveDoc, shutdown = false): Promise<void> {
    clearTimeout(live.unloadTimer);
    for (let attempt = 1; ; attempt++) {
      clearTimeout(live.flushTimer);
      live.flushTimer = undefined;
      live.flushing = live.flushing.then(() => this.flush(live));
      await live.flushing;
      if (!live.pending.length) break;
      if (!shutdown) {
        if (live.conns.size === 0) this.scheduleUnload(live);
        return;
      }
      if (attempt >= SHUTDOWN_TRIES) {
        clearTimeout(live.flushTimer);
        live.flushTimer = undefined;
        this.deps.log.error({ doc: live.id, updates: live.pending.length }, "collab updates lost at shutdown");
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, this.retryDelay(live)));
    }
    // Someone reconnected while we were writing: keep the document.
    if (live.conns.size > 0) return;
    this.docs.delete(live.id);
    await this.deps.sub
      .unsubscribe(channel(live.id))
      .catch(
        debugIgnored(
          "collab.unsubscribe",
          "unsubscribing fails once Redis is gone; the channel ends with the connection",
        ),
      );
    live.awareness.destroy();
    live.doc.destroy();
  }
}
