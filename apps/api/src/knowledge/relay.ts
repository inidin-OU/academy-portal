// The knowledge connectors' relay: calls to an organisation's connector and its answers, across API nodes.
import { randomUUID } from "node:crypto";
import type { Redis } from "ioredis";
import {
  CHANNEL_TIMEOUT_MS,
  connectorErrors,
  type ConnectorErrorCode,
  type PortalMessage,
  type RequestMethod,
} from "@academy/contracts";
import { HttpError } from "../errors.js";
import { connectorMessageForPeople } from "./connector-message.js";
import { warnIgnored } from "../logging/ignored.js";

/**
 * A channel answer that says no; carries the connector's error code. Its message reaches the person
 * (Test, Browse, live search), so it is cleaned of secrets, query strings and e-mail addresses first.
 */
export class ConnectorCallError extends HttpError {
  constructor(
    readonly connectorCode: ConnectorErrorCode,
    message: string,
  ) {
    super(422, connectorCode, connectorMessageForPeople(message));
  }
}

type Envelope =
  | { type: "req"; connectorId: string; id: string; method: RequestMethod; params: unknown; replyTo: string }
  | { type: "res"; id: string; ok: true; result: unknown }
  | { type: "res"; id: string; ok: false; code: ConnectorErrorCode; message: string }
  | { type: "notify"; connectorId: string; message: PortalMessage }
  | { type: "close"; connectorId: string; code: number; reason: string };

interface Local {
  send(msg: PortalMessage): void;
  close(code: number, reason: string): void;
}

const PRESENCE_TTL_S = 90;
const presenceKey = (connectorId: string) => `kc:online:${connectorId}`;
const nodeChannel = (nodeId: string) => `kc:node:${nodeId}`;

/**
 * Reaches connectors over their channels, from any API node (like RealtimeHub for topics). A
 * connector's channel lives on one node, which it records in Redis; a request from another node
 * goes there over pub/sub and its answer comes back the same way.
 */
export class ConnectorRelay {
  readonly nodeId = randomUUID();
  private readonly local = new Map<string, Local>();
  /** Requests this node waits for. */
  private readonly waiting = new Map<
    string,
    { resolve(v: unknown): void; reject(e: Error): void; timer: NodeJS.Timeout }
  >();
  /** Requests this node forwarded to a local connector for another node. */
  private readonly forwarded = new Map<string, string>();
  private ready: Promise<unknown>;

  constructor(
    private readonly pub: Redis,
    private readonly sub: Redis,
  ) {
    this.sub.on("message", (channel: string, raw: string) => {
      if (channel === nodeChannel(this.nodeId)) this.onEnvelope(JSON.parse(raw) as Envelope);
    });
    this.ready = this.sub.subscribe(nodeChannel(this.nodeId));
  }

  /** A connector's channel opened on this node. Returns the function to call when it closes. */
  async attach(connectorId: string, conn: Local): Promise<() => Promise<void>> {
    await this.ready;
    const previous = await this.pub.get(presenceKey(connectorId));
    // One channel per connector: a second instance takes over and the first one is closed.
    if (previous && previous !== this.nodeId)
      await this.publish(previous, { type: "close", connectorId, code: 4000, reason: "replaced by another channel" });
    this.local.get(connectorId)?.close(4000, "replaced by another channel");
    this.local.set(connectorId, conn);
    await this.pub.set(presenceKey(connectorId), this.nodeId, "EX", PRESENCE_TTL_S);
    return async () => {
      if (this.local.get(connectorId) !== conn) return;
      this.local.delete(connectorId);
      // Only clear presence that is still ours.
      if ((await this.pub.get(presenceKey(connectorId))) === this.nodeId) await this.pub.del(presenceKey(connectorId));
    };
  }

  /** Keeps presence alive (on each ping). */
  async touch(connectorId: string): Promise<void> {
    if (this.local.has(connectorId)) await this.pub.set(presenceKey(connectorId), this.nodeId, "EX", PRESENCE_TTL_S);
  }

  async online(ids: string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const nodes = await this.pub.mget(...ids.map(presenceKey));
    return new Set(ids.filter((_, i) => nodes[i]));
  }

  /** Asks a connector and waits for its answer: 503 when it has no channel, 504 when it doesn't answer. */
  async call<T>(
    connectorId: string,
    method: RequestMethod,
    params: unknown,
    timeoutMs = CHANNEL_TIMEOUT_MS,
  ): Promise<T> {
    await this.ready;
    const node = await this.pub.get(presenceKey(connectorId));
    if (!node) throw new HttpError(503, "connector_offline", "the connector is not connected");
    const id = randomUUID();
    const answer = new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new HttpError(504, "connector_timeout", "the connector did not answer in time"));
      }, timeoutMs);
      this.waiting.set(id, { resolve, reject, timer });
    });
    if (node === this.nodeId) this.deliver(connectorId, id, method, params, this.nodeId);
    else await this.publish(node, { type: "req", connectorId, id, method, params, replyTo: this.nodeId });
    return (await answer) as T;
  }

  /** Tells a connector something; nothing happens when it has no channel (it reads its config when it connects). */
  async notify(connectorId: string, message: PortalMessage): Promise<void> {
    const node = await this.pub.get(presenceKey(connectorId));
    if (!node) return;
    if (node === this.nodeId) this.local.get(connectorId)?.send(message);
    else await this.publish(node, { type: "notify", connectorId, message });
  }

  /** Closes a connector's channel wherever it is (revoked, deleted). */
  async disconnect(connectorId: string, code: number, reason: string): Promise<void> {
    const node = await this.pub.get(presenceKey(connectorId));
    if (node === this.nodeId || !node) this.local.get(connectorId)?.close(code, reason);
    else await this.publish(node, { type: "close", connectorId, code, reason });
  }

  /** An answer arrived over a local channel. */
  answer(
    id: string,
    outcome: { ok: true; result: unknown } | { ok: false; code: ConnectorErrorCode; message: string },
  ): void {
    const replyTo = this.forwarded.get(id);
    if (replyTo) {
      this.forwarded.delete(id);
      // Redis gone: the asking node's request times out instead of this process failing (ADR 0519).
      this.publish(replyTo, { type: "res", id, ...outcome }).catch(
        warnIgnored(
          "knowledge.relay-reply",
          "a connector's answer couldn't go back: the asking node's request times out (ADR 0519)",
        ),
      );
      return;
    }
    this.settle({ type: "res", id, ...outcome });
  }

  private deliver(connectorId: string, id: string, method: RequestMethod, params: unknown, replyTo: string) {
    const conn = this.local.get(connectorId);
    if (!conn) {
      const res: Envelope = { type: "res", id, ok: false, code: "internal", message: "the connector is not connected" };
      if (replyTo === this.nodeId) this.settle(res);
      else
        this.publish(replyTo, res).catch(
          warnIgnored(
            "knowledge.relay-reply",
            "a connector's answer couldn't go back: the asking node's request times out (ADR 0519)",
          ),
        );
      return;
    }
    if (replyTo !== this.nodeId) {
      this.forwarded.set(id, replyTo);
      setTimeout(() => this.forwarded.delete(id), CHANNEL_TIMEOUT_MS * 3).unref();
    }
    conn.send({ op: "request", id, method, params });
  }

  private settle(res: Extract<Envelope, { type: "res" }>) {
    const w = this.waiting.get(res.id);
    if (!w) return;
    this.waiting.delete(res.id);
    clearTimeout(w.timer);
    if (res.ok) w.resolve(res.result);
    else w.reject(new ConnectorCallError(connectorErrors.includes(res.code) ? res.code : "internal", res.message));
  }

  private onEnvelope(e: Envelope) {
    if (e.type === "req") this.deliver(e.connectorId, e.id, e.method, e.params, e.replyTo);
    else if (e.type === "res") this.settle(e);
    else if (e.type === "notify") this.local.get(e.connectorId)?.send(e.message);
    else this.local.get(e.connectorId)?.close(e.code, e.reason);
  }

  private async publish(node: string, e: Envelope) {
    await this.pub.publish(nodeChannel(node), JSON.stringify(e));
  }

  close(): void {
    for (const w of this.waiting.values()) clearTimeout(w.timer);
    this.waiting.clear();
    for (const conn of this.local.values()) conn.close(1001, "server shutting down");
    this.local.clear();
  }
}
