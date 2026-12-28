// Lab nodes for the API: registration, heartbeats, the executions and environment-image builds they take.
import { labLanguages, type LabLanguage } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { hashNodeToken, newNodeToken } from "./dispatch-ticket.js";
import { IMAGES_IN_USE } from "./in-use.js";
import { holdsTable, nodeImagesTables } from "./node-images.js";
import { ENV_IMAGE_NAME, type BuildRequest, type SandboxRequest, type SandboxResult } from "./sandbox.js";

/**
 * Lab nodes and the executions they take (ADR 0182). A node belongs to the shared pool or to one
 * organisation's; it reports itself every few seconds and takes executions of its pool in the
 * languages it runs. Everything here is the platform's, outside any organisation's rows.
 */

/** A lab node's row as the API reads it: its address, state, tunnel and pinned dispatch certificates. */
export interface LabNodeRow {
  id: string;
  name: string;
  /** null: the shared pool. */
  tenantId: string | null;
  class: string;
  address: string | null;
  tokenHash: string;
  status: "active" | "draining" | "removed";
  version: string | null;
  languages: LabLanguage[];
  /** Environment images it has (ADR 0183). */
  images: string[];
  capacity: NodeCapacity | null;
  lastSeenAt: Date | null;
  /**
   * Remote nodes (ADR 0213): the node's address in the tunnel, or in the private network (ADR 0213
   * addendum), its WireGuard key (tunnel only), when it joined.
   */
  tunnelIp: string | null;
  wgPublicKey: string | null;
  /** In the private network: the certificate of its dispatch server, pinned (PEM, the public half). */
  dispatchCert: string | null;
  /** The one before it, trusted until dispatchCertPreviousUntil while the node switches over (ADR 0617). */
  dispatchCertPrevious?: string | null;
  dispatchCertPreviousUntil?: Date | null;
  joinedAt: Date | null;
  createdAt: Date;
  /** Its sandbox as it last reported it (ADR 0451); null before an agent that reports it. */
  sandbox: NodeSandbox | null;
  /**
   * The languages' images the console assigned to it (ADR 0487); null: every one,
   * as before. Undefined until the console made the column (db.ts platformColumns there).
   */
  assigned?: string[] | null;
}

/** What a node reports of its sandbox (ADR 0451): its runtime and its gVisor. */
export interface NodeSandbox {
  runtime: "process" | "container";
  gvisor: string | null;
  /** Where docker keeps its images and how full that disk is (ADR 0487). */
  storage?: { dir: string; totalMb: number; freeMb: number; usedMb?: number };
}

/** The base language of an environment image's Dockerfile (`FROM academy-lab/<language>:latest`, ADR 0183). */
export const ENV_BASE_SQL = "substring(dockerfile from '^FROM academy-lab/([a-z0-9-]+):latest')";

/** What a node reports of its machine and its work. */
export interface NodeCapacity {
  cpus: number;
  memTotalMb: number;
  memFreeMb: number;
  load1: number;
  /** Executions and terminals running on it now. */
  running: number;
  slots: number;
  hosts: boolean;
  sessions: number;
  /** For the statistics (ADR 0189). */
  diskTotalMb?: number;
  diskFreeMb?: number;
  uptimeSeconds?: number;
  /**
   * The protocol its agent speaks (ADR 0548), as its heartbeat said: kept with the capacity because lab_nodes may be
   * the console's table. None from before: version 1.
   */
  protocol?: number;
}

/** A node that reported within this time counts as up. */
export const NODE_FRESH_SECONDS = 30;
/** An execution's lease; the node renews it while the code runs. */
export const EXEC_LEASE_SECONDS = 60;
/** After this many nodes took an execution and lost it, it fails. */
const EXEC_MAX_ATTEMPTS = 3;

/** Adds a node, or gives an existing one a new token (and the other settings given). The token is shown only here. */
export async function registerNode(
  sql: Sql,
  input: {
    name: string;
    tenantId?: string | null;
    address?: string | null;
    class?: string;
    /** From its join (ADR 0487): undefined leaves the column alone (it may not be there); null keeps what a node of that name had. */
    assigned?: string[] | null;
  },
): Promise<{ node: LabNodeRow; token: string }> {
  const token = newNodeToken();
  const assign = input.assigned !== undefined;
  const [node] = await sql<LabNodeRow[]>`
    insert into lab_nodes (name, tenant_id, address, class, token_hash ${assign ? sql`, assigned` : sql``})
    values (${input.name}, ${input.tenantId ?? null}, ${input.address ?? null}, ${input.class ?? "standard"}, ${hashNodeToken(token)}
      ${assign ? sql`, ${input.assigned ?? null}::text[]` : sql``})
    on conflict (name) do update set tenant_id = excluded.tenant_id, address = excluded.address, class = excluded.class,
      token_hash = excluded.token_hash, status = 'active'
      ${assign ? sql`, assigned = coalesce(excluded.assigned, lab_nodes.assigned)` : sql``}
    returning *
  `;
  return { node: node!, token };
}

/**
 * Takes the node out of rotation (draining: no new work) or back in. A removed node leaves the tunnel
 * (ADR 0213), and its dispatch certificate is dropped: nothing connects to it any more (revoking).
 */
export async function setNodeStatus(
  sql: Sql,
  name: string,
  status: LabNodeRow["status"],
): Promise<LabNodeRow | undefined> {
  const [node] = await sql<LabNodeRow[]>`
    update lab_nodes set status = ${status},
      tunnel_ip = case when ${status} = 'removed' then null else tunnel_ip end,
      wg_public_key = case when ${status} = 'removed' then null else wg_public_key end,
      dispatch_cert = case when ${status} = 'removed' then null else dispatch_cert end,
      dispatch_cert_previous = case when ${status} = 'removed' then null else dispatch_cert_previous end
    where name = ${name} returning *
  `;
  return node;
}

export async function nodeByToken(sql: Sql, token: string): Promise<LabNodeRow | undefined> {
  const [node] = await sql<
    LabNodeRow[]
  >`select * from lab_nodes where token_hash = ${hashNodeToken(token)} and status <> 'removed'`;
  return node;
}

export async function recordHeartbeat(
  sql: Sql,
  node: LabNodeRow,
  beat: { version: string; languages: string[]; capacity: NodeCapacity; images: string[]; sandbox?: NodeSandbox },
): Promise<void> {
  const languages = beat.languages.filter((l): l is LabLanguage => (labLanguages as readonly string[]).includes(l));
  const images = beat.images.filter((i) => ENV_IMAGE_NAME.test(i));
  // What the console shows with the node; older agents send more (their images by digest, ADR 0488), not kept.
  const sandbox = beat.sandbox
    ? {
        runtime: beat.sandbox.runtime,
        gvisor: beat.sandbox.gvisor,
        ...(beat.sandbox.storage ? { storage: beat.sandbox.storage } : {}),
      }
    : null;
  await sql`
    update lab_nodes set version = ${beat.version}, languages = ${languages}, images = ${images}, capacity = ${sql.json(beat.capacity as never)}, last_seen_at = now()
      ${sandbox ? sql`, sandbox = ${sql.json(sandbox as never)}` : sql``}
    where id = ${node.id}
  `;
  // The minute's values for the statistics (ADR 0189): the last beat of a minute stands for it.
  const c = beat.capacity;
  await sql`
    insert into lab_node_minutes (node_id, minute, cpus, load1, mem_total_mb, mem_free_mb, disk_total_mb, disk_free_mb, sessions, running)
    -- zone: operation – a whole minute is the same everywhere
    values (${node.id}, date_trunc('minute', now()), ${c.cpus}, ${c.load1}, ${Math.round(c.memTotalMb)}, ${Math.round(c.memFreeMb)},
      ${c.diskTotalMb === undefined ? null : Math.round(c.diskTotalMb)}, ${c.diskFreeMb === undefined ? null : Math.round(c.diskFreeMb)}, ${c.sessions}, ${c.running})
    on conflict (node_id, minute) do update set cpus = excluded.cpus, load1 = excluded.load1, mem_total_mb = excluded.mem_total_mb,
      mem_free_mb = excluded.mem_free_mb, disk_total_mb = excluded.disk_total_mb, disk_free_mb = excluded.disk_free_mb,
      sessions = excluded.sessions, running = excluded.running
  `;
}

/**
 * Whether the admin console made the sandbox column on lab_nodes (ADR 0451), which it makes once the
 * table is in its schema `platform` (ADR 0449). The portal never makes it; without it the nodes run
 * as before, just without the sandbox report.
 */
export interface ProvisioningSchema {
  columns: boolean;
}
export async function provisioningSchema(sql: Sql): Promise<ProvisioningSchema> {
  const [row] = await sql<{ columns: boolean }[]>`
    select exists (select from pg_attribute where attrelid = to_regclass('lab_nodes') and attname = 'sandbox' and not attisdropped) as columns`;
  return { columns: !!row?.columns };
}

/** Whether a remote node of the shared pool is up (ADR 0215): then free learners' code has somewhere to run apart from the platform. */
export async function remoteNodeUp(sql: Sql): Promise<boolean> {
  const [row] = await sql<{ id: string }[]>`
    select id from lab_nodes where status = 'active' and tenant_id is null and tunnel_ip is not null
      and last_seen_at > now() - make_interval(secs => ${NODE_FRESH_SECONDS}) limit 1
  `;
  return !!row;
}

let externalCache: { at: number; up: boolean } | null = null;
/**
 * Whether free learners may run code now: true and false as set; auto (the default) once a remote
 * node of the shared pool is up, and then their code goes only there (ADR 0215). Read every 15 s.
 */
export async function externalLearnersNow(sql: Sql, mode: "true" | "false" | "auto"): Promise<boolean> {
  if (mode !== "auto") return mode === "true";
  if (!externalCache || Date.now() - externalCache.at > 15_000)
    externalCache = { at: Date.now(), up: await remoteNodeUp(sql) };
  return externalCache.up;
}

/** Forgets what externalLearnersNow read (tests). */
export const forgetExternalLearners = () => void (externalCache = null);

/** The pool an organisation's work goes to: its own when it has nodes, else the shared one (null). */
export async function poolOf(sql: Sql, owner: string | null | undefined): Promise<string | null> {
  if (!owner) return null;
  const [own] = await sql<
    { id: string }[]
  >`select id from lab_nodes where tenant_id = ${owner} and status <> 'removed' limit 1`;
  return own ? owner : null;
}

/** Languages that up nodes of a pool run, and those of the nodes that can open terminals. */
export async function poolLanguages(sql: Sql, pool: string | null): Promise<LabLanguage[]> {
  const rows = await sql<{ languages: LabLanguage[] }[]>`
    select languages from lab_nodes
    where status = 'active' and tenant_id is not distinct from ${pool} and last_seen_at > now() - make_interval(secs => ${NODE_FRESH_SECONDS})
  `;
  return labLanguages.filter((l) => rows.some((r) => r.languages.includes(l)));
}

/** An up node of the pool that runs the language and has a dispatch address, the least busy first. */
export async function terminalNode(
  sql: Sql,
  pool: string | null,
  language: LabLanguage,
  remoteOnly = false,
): Promise<LabNodeRow | undefined> {
  const [node] = await sql<LabNodeRow[]>`
    select * from lab_nodes
    where status = 'active' and tenant_id is not distinct from ${pool} and address is not null and ${language} = any(languages)
      and (not ${remoteOnly} or tunnel_ip is not null)
      and last_seen_at > now() - make_interval(secs => ${NODE_FRESH_SECONDS})
    order by coalesce((capacity->>'running')::int, 0), last_seen_at desc
    limit 1
  `;
  return node;
}

export interface ExecRow {
  id: string;
  tenantId: string | null;
  language: LabLanguage;
  request: SandboxRequest;
  status: "queued" | "running" | "done" | "failed";
  nodeId: string | null;
  attempts: number;
  result: SandboxResult | null;
  error: string | null;
}

export async function queueExec(sql: Sql, pool: string | null, req: SandboxRequest): Promise<string> {
  const { owner: _owner, remoteOnly, ...request } = req;
  const [row] = await sql<{ id: string }[]>`
    insert into lab_execs (tenant_id, language, request, remote_only) values (${pool}, ${req.language}, ${sql.json(request as never)}, ${remoteOnly ?? false}) returning id
  `;
  return row!.id;
}

/**
 * Gives the node the oldest execution of its pool in one of its languages: a queued one, or one
 * whose node stopped renewing its lease. One taken too often fails instead.
 */
export async function claimExec(sql: Sql, node: LabNodeRow): Promise<ExecRow | undefined> {
  if (node.status !== "active" || node.languages.length === 0) return undefined;
  await sql`
    update lab_execs set status = 'failed', error = 'no node could finish it', finished_at = now(), lease_until = null
    where status = 'running' and lease_until < now() and attempts >= ${EXEC_MAX_ATTEMPTS}
  `;
  const [exec] = await sql<ExecRow[]>`
    update lab_execs set status = 'running', node_id = ${node.id}, attempts = attempts + 1,
      lease_until = now() + make_interval(secs => ${EXEC_LEASE_SECONDS})
    where id = (
      select id from lab_execs
      where tenant_id is not distinct from ${node.tenantId} and language = any(${node.languages})
        and (request->>'image' is null or request->>'image' = any(${node.images}))
        -- Free learners' code only on a remote node (ADR 0215).
        and (not remote_only or ${node.tunnelIp !== null})
        and (status = 'queued' or (status = 'running' and lease_until < now() and attempts < ${EXEC_MAX_ATTEMPTS}))
      order by created_at
      limit 1
      for update skip locked
    )
    returning *
  `;
  return exec;
}

/** Only the node that holds an execution renews it or reports on it. */
export async function renewExec(sql: Sql, node: LabNodeRow, id: string): Promise<boolean> {
  const rows = await sql`
    update lab_execs set lease_until = now() + make_interval(secs => ${EXEC_LEASE_SECONDS})
    where id = ${id} and node_id = ${node.id} and status = 'running'
    returning id
  `;
  return rows.length > 0;
}

export async function finishExec(
  sql: Sql,
  node: LabNodeRow,
  id: string,
  outcome: { result: SandboxResult } | { error: string },
): Promise<boolean> {
  const done = "result" in outcome;
  const rows = await sql`
    update lab_execs set status = ${done ? "done" : "failed"}, result = ${done ? sql.json(outcome.result as never) : null},
      error = ${done ? null : outcome.error.slice(0, 2000)}, finished_at = now(), lease_until = null
    where id = ${id} and node_id = ${node.id} and status = 'running'
    returning id
  `;
  return rows.length > 0;
}

/** Executions whose waiting API process went away (a restart): nobody will read them any more. */
export async function sweepExecs(sql: Sql): Promise<void> {
  await sql`delete from lab_execs where created_at < now() - interval '1 hour'`;
}

/** A build lasts at most this long before another node may try it. */
const BUILD_LEASE_MINUTES = 30;

/**
 * The next environment image this node is to build for itself (ADR 0183, built on each node since ADR
 * 0493): the oldest one on a base the node runs that it hasn't built, nor failed to build, nor is
 * building within its lease. Its row in lab_node_environment_images says so; the image's own status
 * only goes from pending to building, for the pages.
 *
 * An image on versioned bases (ADR 0517) goes only to a node that holds (`holds`) and has every one of
 * them built; such a node takes only images in use, since it drops the others.
 */
export async function claimBuild(sql: Sql, node: LabNodeRow, holds = false): Promise<BuildRequest | undefined> {
  if (node.status !== "active" || node.languages.length === 0) return undefined;
  const present = holds ? await presentVersions(sql, node.id) : [];
  const [taken] = await sql<{ hash: string }[]>`
    with next as (
      select e.hash from lab_environment_images e
      where (
          (cardinality(e.bases) = 0
            and ${sql.unsafe(ENV_BASE_SQL.replace("dockerfile", "e.dockerfile"))} = any(${node.languages as string[]}::text[]))
          or (cardinality(e.bases) > 0 and e.bases <@ ${present}::uuid[]))
        and (${!holds}::boolean or e.hash in (${sql.unsafe(IMAGES_IN_USE)}))
        and not exists (
          select 1 from lab_node_environment_images n where n.node_id = ${node.id} and n.hash = e.hash
            and (n.status in ('ready', 'failed') or n.lease_until > now()))
      order by e.created_at
      limit 1
    )
    insert into lab_node_environment_images (node_id, hash, status, started_at, lease_until)
    select ${node.id}, hash, 'building', now(), now() + make_interval(mins => ${BUILD_LEASE_MINUTES}) from next
    on conflict (node_id, hash) do update set status = 'building', started_at = now(), lease_until = excluded.lease_until,
      finished_at = null, log = null
    returning hash`;
  if (!taken) return undefined;
  const [build] = await sql<BuildRequest[]>`
    update lab_environment_images set status = case when status = 'pending' then 'building' else status end,
      node_id = coalesce(node_id, ${node.id})
    where hash = ${taken.hash}
    returning hash, image, dockerfile, smoke`;
  return build;
}

/** The platform's lab image versions a node has built: the ones it runs and those it holds (ADR 0517). */
async function presentVersions(sql: Sql, nodeId: string): Promise<string[]> {
  if (!(await nodeImagesTables(sql))) return [];
  const rows = await sql<{ id: string }[]>`
    select active_version as id from lab_node_images where node_id = ${nodeId} and active_version is not null
    ${(await holdsTable(sql)) ? sql`union select version_id from lab_node_image_holds where node_id = ${nodeId} and build_ok` : sql``}`;
  return rows.map((r) => r.id);
}

/** The node's report on a build: the image is ready for runs, or failed with the end of its log. */
export async function finishBuild(
  sql: Sql,
  node: LabNodeRow,
  hash: string,
  outcome: { ok: boolean; log: string },
): Promise<boolean> {
  const lastLine =
    outcome.log
      .split("\n")
      .filter((l) => l.trim())
      .slice(-1)[0]
      ?.slice(0, 500) ?? "the build failed";
  const log = outcome.log.slice(-16_000);
  const rows = await sql`
    update lab_node_environment_images set status = ${outcome.ok ? "ready" : "failed"}, finished_at = now(), lease_until = null,
      log = ${log}
    where node_id = ${node.id} and hash = ${hash} and status = 'building'
    returning hash`;
  if (!rows.length) return false;
  // The image is ready once one node has it; failed only while none has.
  await sql`
    update lab_environment_images set
      status = case when ${outcome.ok} then 'ready'
        when exists (select 1 from lab_node_environment_images where hash = ${hash} and status = 'ready') then status
        else 'failed' end,
      error = case when ${outcome.ok} then null else ${lastLine} end,
      log = ${log}, built_at = case when ${outcome.ok} then now() else built_at end, lease_until = null
    where hash = ${hash}`;
  return true;
}

/** How long a build may be ready before a heartbeat that lacks its image counts (a beat sent mid-build). */
const MISSING_GRACE_MINUTES = 2;

/**
 * Forgets the builds a node reported ready whose image its heartbeat no longer lists (dropped by hand, by
 * docker, or by an agent that pruned them), so claimBuild hands them out again: a ready row is never built
 * twice otherwise, and the node would get no session of that environment (lab_sessions_full). Only for a node
 * that hosts sessions: its agent lists its environment images.
 */
export async function forgetMissingBuilds(sql: Sql, node: LabNodeRow, images: readonly string[]): Promise<number> {
  const gone = await sql`
    delete from lab_node_environment_images n using lab_environment_images e
    where n.node_id = ${node.id} and n.status = 'ready' and e.hash = n.hash
      and n.finished_at < now() - make_interval(mins => ${MISSING_GRACE_MINUTES})
      and not (e.image = any(${images as string[]}::text[]))
    returning n.hash`;
  return gone.length;
}
