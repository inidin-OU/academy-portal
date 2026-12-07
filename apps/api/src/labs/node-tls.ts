import { X509Certificate } from "node:crypto";
import { request as httpsRequest } from "node:https";
import { checkServerIdentity, type PeerCertificate } from "node:tls";
import type { ClientOptions } from "ws";

/**
 * The API's connections to a lab node's dispatch server (ADR 0213, private-network addendum). Over
 * the loopback or the tunnel they stay plain HTTP. In the private network the address is https and
 * the node's certificate is pinned (lab_nodes.dispatch_cert, from its join): the connection counts
 * only when the node shows exactly that certificate, for its address. An https node without a
 * pinned certificate is never connected to.
 */

interface PinnedNode {
  name: string;
  address: string | null;
  dispatchCert: string | null;
}

/** TLS options for a node: trust only its pinned certificate, and check that it is exactly that one. */
export function nodeTls(
  node: PinnedNode,
): { ca: string; checkServerIdentity: (host: string, cert: PeerCertificate) => Error | undefined } | null {
  if (!node.address?.startsWith("https://")) return null;
  if (!node.dispatchCert) throw new Error(`the lab node ${node.name} has no pinned certificate: not connected`);
  const pinned = new X509Certificate(node.dispatchCert).fingerprint256;
  return {
    ca: node.dispatchCert,
    checkServerIdentity: (host, cert) => {
      const wrong = checkServerIdentity(host, cert);
      if (wrong) return wrong;
      return cert.fingerprint256 === pinned
        ? undefined
        : new Error(`the lab node ${node.name} showed another certificate than the one pinned`);
    },
  };
}

/** What the API reads of a node's answer. */
export interface NodeResponse {
  ok: boolean;
  status: number;
  text(): Promise<string>;
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface NodeRequestInit {
  method: string;
  headers: Record<string, string>;
  body?: string | Uint8Array;
  signal?: AbortSignal;
}

/** A request to the node's dispatch server: fetch over plain HTTP, https with the pinned certificate otherwise. */
export async function nodeFetch(node: PinnedNode, path: string, init: NodeRequestInit): Promise<NodeResponse> {
  const url = `${node.address!.replace(/\/$/, "")}${path}`;
  const tls = nodeTls(node);
  if (!tls)
    return fetch(url, {
      method: init.method,
      headers: init.headers,
      body: init.body as RequestInit["body"],
      signal: init.signal,
    });
  const target = new URL(url);
  const body = typeof init.body === "string" ? Buffer.from(init.body) : init.body ? Buffer.from(init.body) : undefined;
  const bytes = await new Promise<{ status: number; data: Buffer }>((resolve, reject) => {
    const req = httpsRequest(
      {
        host: target.hostname,
        port: target.port,
        path: `${target.pathname}${target.search}`,
        method: init.method,
        headers: { ...init.headers, ...(body ? { "content-length": String(body.length) } : {}) },
        ca: tls.ca,
        checkServerIdentity: tls.checkServerIdentity,
        // TLS 1.3 only, as the door.
        minVersion: "TLSv1.3",
        signal: init.signal,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, data: Buffer.concat(chunks) }));
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end(body);
  });
  return {
    ok: bytes.status >= 200 && bytes.status < 300,
    status: bytes.status,
    text: async () => bytes.data.toString("utf8"),
    json: async () => JSON.parse(bytes.data.toString("utf8")) as unknown,
    arrayBuffer: async () =>
      bytes.data.buffer.slice(bytes.data.byteOffset, bytes.data.byteOffset + bytes.data.byteLength) as ArrayBuffer,
  };
}

/**
 * The WebSocket address of a node's path, and the TLS options its connection needs (none over plain
 * HTTP). ws hands them to tls.connect as they are, so checkServerIdentity is tls's (an Error or
 * undefined); ws's own type for it says boolean.
 */
export function nodeSocket(node: PinnedNode, path: string): { url: string; options: ClientOptions } {
  const tls = nodeTls(node);
  return {
    url: `${node.address!.replace(/^http/, "ws").replace(/\/$/, "")}${path}`,
    options: tls ? (tls as unknown as ClientOptions) : {},
  };
}
