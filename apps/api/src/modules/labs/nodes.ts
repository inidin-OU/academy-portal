/** The lab node routes: heartbeats, joining, claiming work and sending results, and image builds. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import {
  claimBuild,
  claimExec,
  finishBuild,
  finishExec,
  forgetMissingBuilds,
  nodeByToken,
  provisioningSchema,
  recordHeartbeat,
  renewExec,
  type LabNodeRow,
  type ProvisioningSchema,
} from "../../labs/nodes.js";
import {
  BuildClaim,
  BuildOutcome,
  DispatchCertRequest,
  ExecOutcome,
  HeartbeatRequest,
  JoinRequest,
  NODE_PROTOCOL,
  NODE_PROTOCOL_OLDEST,
  nodePaths,
  type HeartbeatResponse,
  type JoinResponse,
  type TrustResponse,
} from "../../labs/node-protocol.js";
import { environmentImagesInUse } from "../../labs/environments/bases.js";
import { keepImages } from "../../labs/node-images.js";
import { storeNodeHandshakes } from "../../ops/tls-handshakes.js";
import { imageBuildRoutes } from "./image-builds.js";
import { nodeFrom } from "./node-auth.js";
import {
  JoinError,
  joinNode,
  joinNodeInternal,
  labDoorOf,
  nodeDoorConfig,
  nodeTunnelConfig,
  type LabDoor,
  type LabTunnel,
} from "../../labs/joins.js";
import type { SandboxResult } from "../../labs/sandbox.js";
import type { Services } from "../../services.js";
import { personalAcademy } from "../../commons/academy.js";
import { LabModelLog } from "../../labs/model-log.js";
import type { ModelGatewayDeps } from "../../labs/model-gateway.js";
import { labModelRoutes } from "./model-routes.js";
import { doorCa, rotateDispatchCert } from "../../labs/node-trust.js";

const IdParams = z.object({ id: z.uuid() });
const HashParams = z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/) });
/** How long the node is ready to wait for work, in milliseconds (at most the server's own wait). */
const ClaimQuery = z.object({ wait: z.coerce.number().int().min(0).optional() });
/** A claim waits this long for work before it answers "nothing" (the node asks again). */
const CLAIM_WAIT_MS = 20_000;
const CLAIM_POLL_MS = 300;

/** What the lab node routes need: the database, and the ways nodes can join and reach the lab AI gateway. */
export interface LabNodeRouteOptions {
  sql: Sql;
  claimWaitMs?: number;
  /** Remote nodes (ADR 0213): the tunnel; no tunnel, no joining through it. Nodes install from their own repository (ADR 0497). */
  tunnel?: LabTunnel | null;
  /** The master key that seals each tunnel node's preshared key (ADR 0609); without it, no joining through the tunnel. */
  masterKey?: Buffer | null;
  /** Nodes in the private network (ADR 0213, private-network addendum): the door and the lab CA; none, no joining this way. */
  door?: LabDoor | null;
  /** Whether the console made the sandbox column (ADR 0451); by default asked of the database, tests give their own. */
  schemaOf?: () => Promise<ProvisioningSchema>;
  /** The lab AI gateway (ADR 0550); without it its two paths are not there. */
  model?: ModelGatewayDeps;
}

/** How long what the console has made for the sandbox report counts, before it is asked again (ADR 0451). */
const SCHEMA_CHECK_MS = 60_000;

/**
 * What a node keeps: to one that builds its images which of them (ADR 0493), and to one that holds the
 * environment images in use (ADR 0517); it drops the others once unused.
 */
async function keeping(sql: Sql, node: LabNodeRow, beat: { imageBuilds: boolean; holds: boolean }) {
  return {
    ...(beat.imageBuilds ? { keep: await keepImages(sql, node, beat.holds) } : {}),
    ...(beat.holds ? { environments: await environmentImagesInUse(sql) } : {}),
  };
}

/**
 * A heartbeat as it is kept. A node of a protocol version the portal doesn't run (ADR 0497, 0548) gets no work: it
 * reports no language, no image and no sessions here, its version says why in the console, and it is told to drain.
 * It needs git pull and ./install.sh in its checkout (or the portal its update first). The version goes with the
 * capacity, where a session with the model bridge looks for it (ADR 0548).
 */
function keptBeat(parsed: z.infer<typeof HeartbeatRequest>) {
  const other = parsed.protocol < NODE_PROTOCOL_OLDEST || parsed.protocol > NODE_PROTOCOL;
  const capacity = { ...parsed.capacity, protocol: parsed.protocol };
  if (!other) return { other, beat: { ...parsed, capacity } };
  const why = `protocol ${parsed.protocol}, the portal speaks ${NODE_PROTOCOL_OLDEST} to ${NODE_PROTOCOL}: update`;
  return {
    other,
    beat: {
      ...parsed,
      version: `${parsed.version} (${why})`.slice(0, 80),
      languages: [],
      images: [],
      capacity: { ...capacity, hosts: false },
    },
  };
}

/**
 * Whether the admin console made the sandbox column (ADR 0451), asked again once a minute: the console may
 * come after this API started. Without it the nodes run as before.
 */
function schemaWatch(sql: Sql, schemaOf?: () => Promise<ProvisioningSchema>): () => Promise<ProvisioningSchema> {
  let schema: { at: number; value: ProvisioningSchema } | null = null;
  return async () => {
    if (!schema || Date.now() - schema.at > SCHEMA_CHECK_MS) {
      const value = await (schemaOf ?? (() => provisioningSchema(sql)))().catch(() => ({ columns: false }));
      schema = { at: Date.now(), value };
    }
    return schema.value;
  };
}

/** What the parts of the node routes share: the options, the schema watch and the node lookup, built once. */
type NodeContext = {
  sql: Sql;
  claimWaitMs: number;
  tunnel: LabTunnel | null;
  masterKey: Buffer | null;
  door: LabDoor | null;
  currentSchema: () => Promise<ProvisioningSchema>;
  node: ReturnType<typeof nodeFrom>;
};

/**
 * The lab nodes' side of the API (ADR 0182): called by nodes with their own token, never by people.
 * Nodes report themselves, take executions of their pool, renew their leases and send results.
 */
export async function labNodeRoutes(
  app: FastifyInstance,
  {
    sql,
    claimWaitMs = CLAIM_WAIT_MS,
    tunnel = null,
    masterKey = null,
    door = null,
    schemaOf,
    model,
  }: LabNodeRouteOptions,
) {
  await imageBuildRoutes(app, { sql });
  // The lab AI gateway for sessions with the model bridge (ADR 0550).
  if (model) await labModelRoutes(app, model);
  const currentSchema = schemaWatch(sql, schemaOf);
  const node = nodeFrom(sql);

  const ctx: NodeContext = { sql, claimWaitMs, tunnel, masterKey, door, currentSchema, node };
  registerNodeMembership(app, ctx);
  registerNodeTrust(app, ctx);
  registerNodeWork(app, ctx);
}

/**
 * A node's certificates as they rotate (ADR 0617): the lab CAs it is to trust for the door, and its next dispatch
 * certificate. Both only with its own token, through the door.
 */
function registerNodeTrust(app: FastifyInstance, { sql, door, node }: NodeContext) {
  app.get(nodePaths.trust, async (req): Promise<z.infer<typeof TrustResponse>> => {
    await node(req);
    if (!door) throw new HttpError(404, "lab_door_off", "this platform has no door for lab nodes");
    return { ca: doorCa(door) };
  });

  app.post(nodePaths.dispatchCert, async (req, reply) => {
    const me = await node(req);
    const { cert } = parseBody(DispatchCertRequest, req.body);
    try {
      const done = await rotateDispatchCert(sql, me, cert);
      if (done === "pinned") req.log.info({ node: me.name }, "lab node: its next dispatch certificate is pinned");
    } catch (err) {
      throw new HttpError(400, "dispatch_cert_refused", (err as Error).message);
    }
    return reply.code(204).send();
  });
}

/** A node's heartbeat, and a new server joining. */
function registerNodeMembership(
  app: FastifyInstance,
  { sql, tunnel, masterKey, door, currentSchema, node }: NodeContext,
) {
  app.post(nodePaths.heartbeat, async (req): Promise<z.infer<typeof HeartbeatResponse>> => {
    const me = await node(req);
    const { other, beat } = keptBeat(parseBody(HeartbeatRequest, req.body));
    if (other)
      req.log.warn(
        { node: me.name, protocol: beat.capacity.protocol, wanted: NODE_PROTOCOL },
        "lab node of another protocol",
      );
    // Its sandbox only once the console made the column for it (ADR 0451).
    const { columns } = await currentSchema();
    await recordHeartbeat(sql, me, columns ? beat : { ...beat, sandbox: undefined });
    // A ready build whose image the node no longer has is built again (lab_sessions_full otherwise).
    if (!other && beat.capacity.hosts) {
      const forgotten = await forgetMissingBuilds(sql, me, beat.images);
      if (forgotten)
        req.log.warn({ node: me.name, builds: forgotten }, "environment images missing on the node: built again");
    }
    // Its handshakes' key exchange for the console's post-quantum overview (ADR 0628): never fails the beat.
    await storeNodeHandshakes(sql, me, beat.tls, req.log);
    return {
      status: me.status === "active" && !other ? "active" : "draining",
      node: me.name,
      ...(other ? {} : await keeping(sql, me, beat)),
    };
  });

  // A new server joins with its one-time token (ADR 0213): in the private network with its address and
  // its dispatch certificate (our nodes, the default), or through the tunnel with its WireGuard key.
  app.post(nodePaths.join, async (req): Promise<z.infer<typeof JoinResponse>> => {
    const token = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    if (!token.startsWith("lj_")) throw new HttpError(401, "unauthorized", "a join token is required");
    const body = parseBody(JoinRequest, req.body);
    try {
      if ("address" in body) {
        if (!door)
          throw new HttpError(
            503,
            "lab_door_off",
            "this platform has no door for lab nodes in the private network yet",
          );
        const joined = await joinNodeInternal(sql, token, body.address, body.dispatchCert);
        req.log.info({ node: joined.node.name, address: body.address }, "lab node joined in the private network");
        return {
          node: joined.node.name,
          token: joined.nodeToken,
          door: nodeDoorConfig({ ...door, ca: doorCa(door) }, body.address),
        };
      }
      if (!tunnel || !masterKey)
        throw new HttpError(503, "lab_tunnel_off", "this platform has no tunnel for remote lab nodes");
      // The tunnel's preshared key (ADR 0609) goes to the node only here, in this answer over TLS.
      const joined = await joinNode(sql, tunnel, token, body.wgPublicKey, masterKey);
      req.log.info({ node: joined.node.name, tunnelIp: joined.tunnelIp }, "lab node joined");
      const config = nodeTunnelConfig(tunnel, joined.tunnelIp, joined.presharedKey);
      return { node: joined.node.name, token: joined.nodeToken, tunnel: config };
    } catch (err) {
      if (!(err instanceof JoinError)) throw err;
      throw new HttpError(
        err.code === "join_invalid" ? 401 : err.code === "join_bad_request" ? 400 : 409,
        err.code,
        err.message,
      );
    }
  });
}

/** A node's work: claiming executions, renewing their leases, results, and environment image builds. */
function registerNodeWork(app: FastifyInstance, { sql, claimWaitMs, node }: NodeContext) {
  // Long polling: answers with an execution as soon as there is one, or 204 after a while.
  app.post(nodePaths.claim, async (req, reply) => {
    let me = await node(req);
    const { wait } = ClaimQuery.parse(req.query);
    const until = Date.now() + Math.min(wait ?? claimWaitMs, claimWaitMs);
    // The connection closed before we answered (the node stopped or timed out).
    let gone = false;
    reply.raw.once("close", () => (gone = !reply.raw.writableEnded));
    for (;;) {
      const exec = await claimExec(sql, me);
      if (exec) {
        // The node went away while we took it: give it back at once.
        if (gone)
          await sql`update lab_execs set status = 'queued', node_id = null, lease_until = null, attempts = attempts - 1 where id = ${exec.id}`;
        return { exec: { id: exec.id, attempt: exec.attempts, request: exec.request } };
      }
      if (gone || Date.now() > until) return reply.code(204).send();
      await new Promise((resolve) => setTimeout(resolve, CLAIM_POLL_MS));
      // Its status may have changed meanwhile (drained, its languages reported again).
      me = (await nodeByToken(sql, (req.headers.authorization ?? "").replace(/^Bearer /, ""))) ?? me;
    }
  });

  app.post(nodePaths.lease(":id"), async (req, reply) => {
    const me = await node(req);
    const { id } = IdParams.parse(req.params);
    if (!(await renewExec(sql, me, id))) throw notFound("execution");
    return reply.code(204).send();
  });

  app.post(nodePaths.result(":id"), { bodyLimit: 8 * 1024 * 1024 }, async (req, reply) => {
    const me = await node(req);
    const { id } = IdParams.parse(req.params);
    const outcome = parseBody(ExecOutcome, req.body);
    const ok = await finishExec(
      sql,
      me,
      id,
      "result" in outcome ? { result: outcome.result as SandboxResult } : outcome,
    );
    if (!ok) throw notFound("execution");
    return reply.code(204).send();
  });

  // Environment images (ADR 0183): a node that can build takes one waiting, builds it and runs its smoke test.
  app.post(nodePaths.claimBuild, async (req, reply) => {
    const build = await claimBuild(sql, await node(req), BuildClaim.parse(req.body ?? {}).holds);
    return build ? { build } : reply.code(204).send();
  });

  app.post(nodePaths.buildResult(":hash"), { bodyLimit: 256 * 1024 }, async (req, reply) => {
    const me = await node(req);
    const { hash } = HashParams.parse(req.params);
    if (!(await finishBuild(sql, me, hash, parseBody(BuildOutcome, req.body)))) throw notFound("build");
    return reply.code(204).send();
  });
}

/** The options of the API's own routes for lab nodes, from its settings (the API runs in apps/api). */
export function labNodeOptions(config: Config, services: Services, log: FastifyInstance["log"]): LabNodeRouteOptions {
  const { sql, redis, keyring, kms } = services;
  return {
    sql,
    tunnel: config.labs.tunnel,
    masterKey: config.kmsMasterKey,
    door: labDoorOf(config.labs.door, log),
    model: {
      sql,
      redis,
      ai: services.ai,
      log: new LabModelLog({ sql, keyring, kms }),
      academy: () => personalAcademy(sql, config.cell),
      warn: (err, message) => log.warn({ err }, message),
    },
  };
}
