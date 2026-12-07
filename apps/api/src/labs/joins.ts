/** Registration and authentication of joining lab nodes on the private network or through the lab tunnel. */
import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Sql, Tx } from "../db/client.js";
import { hashNodeToken } from "./dispatch-ticket.js";
import { registerNode, type LabNodeRow } from "./nodes.js";

/**
 * The door from the API's settings (LAB_DOOR_URL, LAB_DOOR_CA_FILE): the lab CA's certificate read
 * once at the start. One that can't be read or isn't a CA: no door, said once in the log.
 */
export function labDoorOf(
  door: { url: string; caFile: string } | null,
  log: { error(obj: unknown, msg?: string): void },
): LabDoor | null {
  if (!door) return null;
  try {
    const ca = readFileSync(door.caFile, "utf8");
    if (/PRIVATE KEY/.test(ca) || !new X509Certificate(ca).ca) throw new Error("not a CA certificate (alone)");
    return { url: door.url, ca };
  } catch (err) {
    log.error({ err, caFile: door.caFile }, "the lab door's CA can't be read: no lab node joins through the door");
    return null;
  }
}

/**
 * Remote lab nodes join the platform (ADR 0213). The operations team makes a join for a name and a
 * pool and gets a one-time token; the new server's installer sends it with the WireGuard public
 * key it made, and gets back its node token and its place in the tunnel to the main server (the
 * hub). The hub's peers are the joined nodes, read by the hub's sync on the main server.
 */

export interface LabTunnel {
  /** Where nodes reach the hub, host:port. */
  endpoint: string;
  /** The hub's WireGuard public key. */
  hubKey: string;
  /** The tunnel's /24 network; the hub has its first address. */
  network: string;
  /** The port nodes reach the API on, at the hub's address. */
  apiPort: number;
}

export interface LabNodeJoinRow {
  id: string;
  name: string;
  tenantId: string | null;
  class: string;
  expiresAt: Date;
  usedAt: Date | null;
  nodeId: string | null;
  createdAt: Date;
  /**
   * The languages' images the console chose for the new node (ADR 0487): undefined before the
   * console made the column, null for every one, else those only.
   */
  assigned?: string[] | null;
}

/** A join's chosen images through to_jsonb: the console makes the column, so it may not be there yet. */
const ASSIGNED_SQL =
  "(to_jsonb(lab_node_joins) ? 'assigned') as has_assigned, to_jsonb(lab_node_joins)->'assigned' as assigned_json";
/** The row as the join reads it: `assigned` undefined when the column isn't there. */
function withAssigned(
  row: (LabNodeJoinRow & { hasAssigned?: boolean; assignedJson?: unknown }) | undefined,
): LabNodeJoinRow | undefined {
  if (!row) return undefined;
  const { hasAssigned, assignedJson, ...join } = row;
  if (!hasAssigned) return join;
  const list = Array.isArray(assignedJson) ? assignedJson.filter((k): k is string => typeof k === "string") : null;
  return { ...join, assigned: list };
}

/** A WireGuard public key: base64 of 32 bytes. */
export const WG_KEY = /^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/;
/** The port of a remote node's dispatch server, on its tunnel address. */
export const NODE_DISPATCH_PORT = 7071;

const prefixOf = (network: string) => network.replace(/\.0\/24$/, "");
/** The hub's address in the tunnel. */
export const hubAddress = (network: string) => `${prefixOf(network)}.1`;

/**
 * Lab nodes in the private network (ADR 0213, private-network addendum: the
 * nodes sit in the platform's private network; TLS as for the database and Redis, no tunnel): the door on this
 * server's private address (deploy/update.sh lab_door) and the lab CA's certificate the door's
 * certificate is signed with. A node gets both when it joins.
 */
export interface LabDoor {
  /** https://<private address>:<port>: the nodes' API paths. */
  url: string;
  /** The lab CA's certificate (PEM): the only one a node trusts for the door. */
  ca: string;
}

/** A private IPv4 address (RFC 1918): where our nodes sit. */
export function isPrivateIpv4(address: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number) as [number, number, number, number];
  if ([a, b, c, d].some((n) => n > 255) || d === 0 || d === 255) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/**
 * The certificate a node made for its dispatch server (its key never leaves the node), checked
 * before it is pinned: one certificate, for exactly the node's address (an IP SAN), not a CA, an EC
 * key of P-256 or larger, Ed25519, or RSA of 2048 bits or more, valid now and for at least a day
 * more. Returns it as PEM, as the API pins it.
 */
export function checkDispatchCert(pem: string, address: string, now = new Date()): string {
  const blocks = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [];
  if (blocks.length !== 1 || /PRIVATE KEY/.test(pem))
    throw new JoinError("join_bad_request", "the dispatch certificate must be one certificate, without a key");
  let cert: X509Certificate;
  try {
    cert = new X509Certificate(blocks[0]!);
  } catch {
    throw new JoinError("join_bad_request", "the dispatch certificate can't be read");
  }
  if (cert.ca) throw new JoinError("join_bad_request", "the dispatch certificate must not be a CA");
  if (cert.checkIP(address) === undefined)
    throw new JoinError("join_bad_request", `the dispatch certificate isn't for ${address}`);
  const key = cert.publicKey;
  const strong =
    (key.asymmetricKeyType === "ec" &&
      ["prime256v1", "secp384r1", "secp521r1"].includes(String(key.asymmetricKeyDetails?.namedCurve))) ||
    (key.asymmetricKeyType === "rsa" && (key.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048) ||
    key.asymmetricKeyType === "ed25519";
  if (!strong) throw new JoinError("join_bad_request", "the dispatch certificate's key is too weak");
  if (
    new Date(cert.validFrom).getTime() > now.getTime() + 5 * 60_000 ||
    new Date(cert.validTo).getTime() < now.getTime() + 86_400_000
  ) {
    throw new JoinError("join_bad_request", "the dispatch certificate isn't valid now and for at least a day more");
  }
  return `${cert.toString().trim()}\n`;
}

export class JoinError extends Error {
  constructor(
    readonly code: "join_invalid" | "join_bad_request" | "join_name_taken" | "join_address_taken" | "tunnel_full",
    message: string,
  ) {
    super(message);
  }
}

/** Take the organisation before its join and the node it will reference, in the order used by erasure. */
async function lockOpenJoin(tx: Tx, token: string) {
  const hash = hashNodeToken(token);
  await tx`select t.id from tenants t join lab_node_joins j on j.tenant_id = t.id
    where j.token_hash = ${hash} and j.used_at is null and j.expires_at > now() for key share of t`;
  const [found] = await tx<(LabNodeJoinRow & { hasAssigned?: boolean; assignedJson?: unknown })[]>`
      select id, name, tenant_id, class, expires_at, used_at, node_id, created_at, ${tx.unsafe(ASSIGNED_SQL)} from lab_node_joins
      where token_hash = ${hash} and used_at is null and expires_at > now()
      for update
    `;
  return withAssigned(found);
}

/**
 * A server joins with its token: the node is registered (a node of that name that was removed
 * comes back), it gets the lowest free address of the tunnel, and the token is used up.
 */
export async function joinNode(
  sql: Sql,
  tunnel: LabTunnel,
  token: string,
  wgPublicKey: string,
): Promise<{ node: LabNodeRow; nodeToken: string; tunnelIp: string }> {
  if (!WG_KEY.test(wgPublicKey)) throw new JoinError("join_invalid", "not a WireGuard public key");
  return sql.begin(async (tx) => {
    const join = await lockOpenJoin(tx, token);
    if (!join) throw new JoinError("join_invalid", "the join token is unknown, used or expired");
    const [taken] = await tx<
      { id: string }[]
    >`select id from lab_nodes where name = ${join.name} and status <> 'removed'`;
    if (taken) throw new JoinError("join_name_taken", `there is a lab node ${join.name} already`);
    // Only one join hands out an address at a time.
    await tx`select pg_advisory_xact_lock(hashtext('lab_node_tunnel_ips'))`;
    const used = new Set(
      (
        await tx<
          { ip: string }[]
        >`select host(tunnel_ip) as ip from lab_nodes where tunnel_ip is not null and name <> ${join.name}`
      ).map((r) => r.ip),
    );
    const prefix = prefixOf(tunnel.network);
    let tunnelIp: string | undefined;
    for (let host = 2; host < 255 && !tunnelIp; host++)
      if (!used.has(`${prefix}.${host}`)) tunnelIp = `${prefix}.${host}`;
    if (!tunnelIp) throw new JoinError("tunnel_full", "the tunnel has no free address");
    const { node, token: nodeToken } = await registerNode(tx as unknown as Sql, {
      name: join.name,
      tenantId: join.tenantId,
      class: join.class,
      address: `http://${tunnelIp}:${NODE_DISPATCH_PORT}`,
      assigned: join.assigned,
    });
    const [joined] = await tx<LabNodeRow[]>`
      update lab_nodes set tunnel_ip = ${tunnelIp}, wg_public_key = ${wgPublicKey}, joined_at = now() where id = ${node.id} returning *
    `;
    await tx`update lab_node_joins set used_at = now(), node_id = ${node.id} where id = ${join.id}`;
    return { node: joined!, nodeToken, tunnelIp };
  });
}

/**
 * A server in the private network joins with its token, its private address and its dispatch
 * certificate (checked by checkDispatchCert first): the node is registered at
 * https://<address>:7071 (a node of that name that was removed comes back), the certificate is
 * pinned, and the token is used up. Renewing a node's certificate: a new join after removing it
 * (removing drops the old certificate). No two nodes share an address.
 */
export async function joinNodeInternal(
  sql: Sql,
  token: string,
  address: string,
  dispatchCert: string,
): Promise<{ node: LabNodeRow; nodeToken: string }> {
  if (!isPrivateIpv4(address))
    throw new JoinError("join_bad_request", "the node's address must be a private IPv4 address");
  const cert = checkDispatchCert(dispatchCert, address);
  return sql.begin(async (tx) => {
    const join = await lockOpenJoin(tx, token);
    if (!join) throw new JoinError("join_invalid", "the join token is unknown, used or expired");
    const [taken] = await tx<
      { id: string }[]
    >`select id from lab_nodes where name = ${join.name} and status <> 'removed'`;
    if (taken) throw new JoinError("join_name_taken", `there is a lab node ${join.name} already`);
    await tx`select pg_advisory_xact_lock(hashtext('lab_node_tunnel_ips'))`;
    const [other] = await tx<
      { name: string }[]
    >`select name from lab_nodes where tunnel_ip = ${address}::inet and name <> ${join.name} and status <> 'removed'`;
    if (other) throw new JoinError("join_address_taken", `the lab node ${other.name} has the address ${address}`);
    const { node, token: nodeToken } = await registerNode(tx as unknown as Sql, {
      name: join.name,
      tenantId: join.tenantId,
      class: join.class,
      address: `https://${address}:${NODE_DISPATCH_PORT}`,
      assigned: join.assigned,
    });
    // A removed node of another name may still hold the address in the unique column.
    await tx`update lab_nodes set tunnel_ip = null where tunnel_ip = ${address}::inet and id <> ${node.id}`;
    const [joined] = await tx<LabNodeRow[]>`
      update lab_nodes set tunnel_ip = ${address}::inet, wg_public_key = null, dispatch_cert = ${cert}, joined_at = now()
      where id = ${node.id} returning *
    `;
    await tx`update lab_node_joins set used_at = now(), node_id = ${node.id} where id = ${join.id}`;
    return { node: joined!, nodeToken };
  });
}

/** What a node's installer writes from a join through the door: its agent's settings and the CA. */
export function nodeDoorConfig(door: LabDoor, address: string): { apiUrl: string; ca: string; listen: string } {
  return { apiUrl: door.url, ca: door.ca, listen: `${address}:${NODE_DISPATCH_PORT}` };
}

/** The hub's peers: every joined node that isn't removed. */
export async function tunnelPeers(sql: Sql): Promise<{ name: string; publicKey: string; ip: string }[]> {
  return sql<{ name: string; publicKey: string; ip: string }[]>`
    select name, wg_public_key as public_key, host(tunnel_ip) as ip from lab_nodes
    where wg_public_key is not null and tunnel_ip is not null and status <> 'removed' order by tunnel_ip
  `;
}

/** The peers as WireGuard configuration, for `wg syncconf` on the hub. */
export function peersConfig(peers: { name: string; publicKey: string; ip: string }[]): string {
  return peers.map((p) => `# ${p.name}\n[Peer]\nPublicKey = ${p.publicKey}\nAllowedIPs = ${p.ip}/32\n`).join("\n");
}

/** What a node's installer writes from the join's answer: its tunnel and its agent's settings. */
export function nodeTunnelConfig(
  tunnel: LabTunnel,
  tunnelIp: string,
): {
  address: string;
  hubKey: string;
  endpoint: string;
  hubAddress: string;
  apiUrl: string;
  listen: string;
} {
  const hub = hubAddress(tunnel.network);
  return {
    address: `${tunnelIp}/32`,
    hubKey: tunnel.hubKey,
    endpoint: tunnel.endpoint,
    hubAddress: hub,
    apiUrl: `http://${hub}:${tunnel.apiPort}`,
    listen: `${tunnelIp}:${NODE_DISPATCH_PORT}`,
  };
}
