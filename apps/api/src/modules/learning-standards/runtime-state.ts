/**
 * The xAPI state resource of the package LRS: the cmi5 launch data and the documents a package keeps per
 * registration and unit. It is its own Fastify scope, so its raw body parser stays on this one route.
 */
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { type Tx, withTenant } from "../../db/client.js";
import { HttpError, forbidden } from "../../errors.js";
import type { Unit } from "./packages.js";
import { template } from "./runtime-lms.js";
import { activity, invalid, type Registration, type RuntimeDeps } from "./runtime-shared.js";
import { credentials, scope } from "./runtime-xapi.js";

/** What the scope of a state request holds. */
type StateScope = Awaited<ReturnType<typeof scope>>;
/** The query of a state request. */
type StateQuery = { activityId: string; agent: string; registration: string; stateId?: string };
/** A stored state document. */
type StateRow = { body: Buffer; contentType: string; etag: string; updatedAt: Date };

/** Refuses a request whose agent cannot be read, or whose activity, registration or agent is not the session's. */
function guardAgent({ r, p, u, actor, actorNames }: StateScope, q: StateQuery) {
  let agent;
  try {
    agent = JSON.parse(q.agent);
  } catch {
    throw invalid("invalid agent");
  }
  // JSON that is not an object (null, a list, a number) is no agent at all: a malformed argument (xAPI 1.0.3, 3.2).
  if (typeof agent !== "object" || agent === null || Array.isArray(agent)) throw invalid("invalid agent");
  if (
    q.activityId !== activity(p, u) ||
    q.registration !== r.id ||
    agent?.account?.homePage !== actor.account.homePage ||
    !actorNames.includes(agent?.account?.name)
  )
    throw forbidden();
}
/** The cmi5 LMS.LaunchData document; it can only be read. */
function launchData(req: FastifyRequest, { s, r, u }: StateScope) {
  if (req.method !== "GET") throw forbidden();
  return {
    launchMode: "Normal",
    moveOn: u.moveOn,
    contextTemplate: template(s, r, u),
    ...(u.masteryScore !== undefined ? { masteryScore: u.masteryScore } : {}),
    ...(u.launchParameters ? { launchParameters: u.launchParameters } : {}),
    ...(u.entitlementKey ? { entitlementKey: { courseStructure: u.entitlementKey } } : {}),
  };
}
/** The IDs of the session's unit's state documents, the launch data first. */
async function listStates(tx: Tx, r: Registration, u: Unit) {
  const rows = await tx<
    { stateId: string }[]
  >`select state_id from package_states where registration_id=${r.id} and unit_id=${u.id} order by state_id`;
  return ["LMS.LaunchData", ...rows.map((x) => x.stateId)];
}
/**
 * Deletes all of the session's unit's state documents in this registration: a DELETE without stateId (xAPI 1.0.3,
 * 2.3). LMS.LaunchData is not stored, so it stays; a terminated session changes nothing.
 */
async function deleteStates(tx: Tx, reply: FastifyReply, { s, r, u }: StateScope) {
  if (s.terminatedAt) throw forbidden();
  await tx`delete from package_states where registration_id=${r.id} and unit_id=${u.id}`;
  return reply.code(204).send();
}
/** Answers a read of one state document: 404 when there is none. */
function sendState(reply: FastifyReply, row: StateRow | undefined) {
  if (!row) return reply.code(404).send();
  return reply
    .header("etag", row.etag)
    .header("last-modified", row.updatedAt.toUTCString())
    .type(row.contentType)
    .send(row.body);
}
/** A POST onto a JSON document: both bodies must be JSON objects, the new keys win. */
function mergeJson(row: StateRow, body: Buffer, contentType: string) {
  if (!contentType.startsWith("application/json") || !row.contentType.startsWith("application/json"))
    throw invalid("only JSON objects can be merged");
  let prior, next;
  try {
    prior = JSON.parse(row.body.toString());
    next = JSON.parse(body.toString());
  } catch {
    throw invalid("invalid JSON state");
  }
  if (
    !prior ||
    !next ||
    Array.isArray(prior) ||
    Array.isArray(next) ||
    typeof prior !== "object" ||
    typeof next !== "object"
  )
    throw invalid("state merge requires objects");
  return Buffer.from(JSON.stringify({ ...prior, ...next }));
}
/** The body and content type a PUT or POST stores, merged onto the stored document for a POST. */
function stateBody(req: FastifyRequest, row: StateRow | undefined) {
  let body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const contentType = String(req.headers["content-type"] ?? "application/octet-stream");
  if (contentType.length > 200) throw invalid("invalid content type");
  if (req.method === "POST" && row) body = mergeJson(row, body, contentType);
  return { body, contentType };
}
/** Refuses a document over 1 MB, and a registration over 10 MB or 200 documents. */
async function checkLimits(tx: Tx, r: Registration, row: StateRow | undefined, body: Buffer) {
  if (body.length > 1024 * 1024) throw invalid("state too large");
  const [usage] = await tx<
    { bytes: string; count: string }[]
  >`select coalesce(sum(octet_length(body)),0)::text as bytes,count(*)::text as count from package_states where registration_id=${r.id}`;
  if (
    Number(usage!.bytes) - (row?.body.length ?? 0) + body.length > 10 * 1024 * 1024 ||
    (!row && Number(usage!.count) >= 200)
  )
    throw invalid("registration state limit reached");
}

/** Registers the state scope with its raw body parser and the one route for GET, PUT, POST and DELETE. */
export async function registerStateRoutes(app: FastifyInstance, deps: RuntimeDeps) {
  await app.register(async (state) => {
    state.removeAllContentTypeParsers();
    state.addContentTypeParser("*", { parseAs: "buffer", bodyLimit: 1024 * 1024 }, (_req, body, done) =>
      done(null, body),
    );
    state.route({
      method: ["GET", "PUT", "POST", "DELETE"],
      url: "/v1/learning-standards/xapi/activities/state",
      handler: async (req, reply) => {
        const c = await credentials(deps, req),
          q = z
            .object({
              activityId: z.string(),
              agent: z.string().max(3000),
              registration: z.uuid(),
              stateId: z.string().min(1).max(200).optional(),
            })
            .parse(req.query);
        return withTenant(deps.sql, { tenantId: c.tenantId }, async (tx) => {
          const at = await scope(deps, tx, c),
            { s, r, u } = at;
          guardAgent(at, q);
          if (q.stateId === "LMS.LaunchData") return launchData(req, at);
          if (req.method === "GET" && !q.stateId) return listStates(tx, r, u);
          if (req.method === "DELETE" && !q.stateId) return deleteStates(tx, reply, at);
          if (!q.stateId) throw invalid("stateId required");
          const [row] = await tx<
            StateRow[]
          >`select * from package_states where registration_id=${r.id} and unit_id=${u.id} and state_id=${q.stateId}`;
          if (req.method === "GET") return sendState(reply, row);
          if (s.terminatedAt) throw forbidden();
          if (
            (req.headers["if-match"] && req.headers["if-match"] !== row?.etag) ||
            (req.headers["if-none-match"] === "*" && row)
          )
            throw new HttpError(412, "standard_state_conflict", "state precondition failed");
          if (req.method === "DELETE") {
            await tx`delete from package_states where registration_id=${r.id} and unit_id=${u.id} and state_id=${q.stateId}`;
            return reply.code(204).send();
          }
          const { body, contentType } = stateBody(req, row);
          await checkLimits(tx, r, row, body);
          const etag = '"' + createHash("sha1").update(body).digest("hex") + '"';
          await tx`insert into package_states(tenant_id,registration_id,unit_id,state_id,body,content_type,etag) values(${c.tenantId},${r.id},${u.id},${q.stateId},${body},${contentType},${etag}) on conflict(registration_id,unit_id,state_id) do update set body=excluded.body,content_type=excluded.content_type,etag=excluded.etag,updated_at=now()`;
          return reply.header("etag", etag).code(204).send();
        });
      },
    });
  });
}
