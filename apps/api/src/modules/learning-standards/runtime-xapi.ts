/**
 * The package LRS: the cmi5 fetch ticket, xAPI about and the statement routes a launched package reports to, with
 * the credential and scope checks that every xAPI request passes.
 */
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { withTenant, type Tx } from "../../db/client.js";
import { HttpError, forbidden, notFound } from "../../errors.js";
import { CMI5_CATEGORY } from "../../interop/cmi5.js";
import { changed, currentUser, externalContext, versionNow, roundStarted } from "./access.js";
import type { Unit } from "./packages.js";
import { checkCmi5Context, checkDefinedVerb } from "./runtime-cmi5-checks.js";
import {
  VERB,
  activity,
  actorOf,
  actorNamesOf,
  invalid,
  Statement,
  type Credential,
  type Package,
  type Registration,
  type RuntimeDeps,
  type Session,
  type StatementInput,
} from "./runtime-shared.js";

/** The session of a request's LRS token; refused when the token is unknown or the xAPI version is not 1.0.3. */
export async function credentials({ redis }: RuntimeDeps, req: FastifyRequest): Promise<Credential> {
  const token = /^Basic ([A-Za-z0-9+/=]+)$/.exec(req.headers.authorization ?? "")?.[1];
  const raw = token ? await redis.get("standards:lrs:" + token) : null;
  if (!raw) throw new HttpError(401, "standard_auth", "invalid or expired learning session");
  if (req.headers["x-experience-api-version"] !== "1.0.3")
    throw new HttpError(400, "standard_version", "use xAPI 1.0.3");
  return JSON.parse(raw) as Credential;
}
/** Locks and loads what a credential reports for; refused when the session, lesson or course version changed. */
export async function scope({ config }: RuntimeDeps, tx: Tx, c: Credential) {
  await tx`select id from tenants where id=${c.tenantId} for no key update`;
  const [s] = await tx<Session[]>`select * from package_sessions where id=${c.sessionId} for update`;
  if (!s || s.abandonedAt) throw forbidden();
  const [r] = await tx<
    Registration[]
  >`select * from package_registrations where id=${s.registrationId} and user_id=${c.user.sub} for update`;
  if (!r) throw forbidden();
  const [p] = await tx<Package[]>`select id,learning_object_id,manifest from learning_packages where id=${r.packageId}`;
  if (!p) throw forbidden();
  const user = await currentUser(tx, c.user),
    ctx = await externalContext(tx, user, p.learningObjectId);
  if (ctx.learningObject.content.packageId !== p.id || (await versionNow(tx, ctx.courseId)) !== r.courseVersionId)
    throw changed();
  const round = await roundStarted(tx, r.userId, ctx.courseId);
  if (round && round > r.createdAt) throw changed();
  const u = p.manifest.units.find((u) => u.id === s.unitId)!;
  return {
    s,
    r,
    p,
    u,
    user,
    ctx,
    actor: actorOf(config, c.tenantId, user.sub, p.id),
    actorNames: actorNamesOf(config, c.tenantId, user.sub, p.id),
  };
}

/** Where one statement of a batch goes: the transaction, the credential and the session's scope. */
type StatementTarget = {
  tx: Tx;
  c: Credential;
  query: { statementId?: string };
  s: Session;
  r: Registration;
  p: Package;
  u: Unit;
  actor: ReturnType<typeof actorOf>;
  /** The names that count as this actor (actorNamesOf). */
  actorNames: string[];
};
/** What a statement says about the session: kind, verb, own unit, whether it counts as a result, and its time. */
type StatementFacts = {
  cmi: boolean;
  defined: boolean | undefined;
  name: string;
  own: boolean;
  isResult: boolean | undefined;
  time: Date;
};

/**
 * Refuses a statement of another actor or of another registration. It runs before a stored statement is accepted
 * again, so only its own learner may send a statement once more; a terminated session is refused after that.
 */
function checkOwnStatement({ r, actor, actorNames }: StatementTarget, parsed: StatementInput) {
  if (parsed.actor.account.homePage !== actor.account.homePage || !actorNames.includes(parsed.actor.account.name))
    throw forbidden();
  if (parsed.context?.registration !== r.id) throw forbidden();
}
/** The facts of a statement; refused when its timestamp falls outside the session's sequence. */
function factsOf({ s, p, u }: StatementTarget, parsed: StatementInput): StatementFacts {
  const cmi = p.manifest.kind === "cmi5",
    defined = parsed.context?.contextActivities?.category?.some((x) => x.id === CMI5_CATEGORY);
  const name = parsed.verb.id.startsWith(VERB) ? parsed.verb.id.slice(VERB.length) : "";
  const own = parsed.object.id === activity(p, u),
    isResult = own && (!cmi || defined);
  // Without a timestamp the LRS sets it (xAPI 1.0.3): now, but never before the session's last statement, so it
  // follows one that came with a timestamp a little ahead of this server's clock.
  const time = parsed.timestamp
    ? new Date(parsed.timestamp)
    : new Date(Math.max(Date.now(), s.lastTimestamp?.getTime() ?? 0));
  if (time.getTime() > Date.now() + 60000 || time < s.createdAt || (s.lastTimestamp && time < s.lastTimestamp))
    throw invalid("statement timestamp is outside the session sequence");
  return { cmi, defined, name, own, isResult, time };
}
/** What a result statement changes in memory: the session's start and end, and the unit's progress. */
function applyResult({ s, r, u }: StatementTarget, parsed: StatementInput, { cmi, name, time }: StatementFacts) {
  if (name === "initialized") s.initializedAt = time;
  if (name === "terminated") s.terminatedAt = time;
  const pr = r.progress[u.id] ?? {};
  if (name === "completed" && parsed.result?.completion === true && (cmi || parsed.result?.success !== false))
    pr.completed = true;
  if (name === "passed" && parsed.result?.success === true) pr.passed = true;
  r.progress[u.id] = pr;
}
/** Checks and stores one statement of a batch, or accepts a repeat of a stored one; its ID. */
async function acceptStatement(at: StatementTarget, value: unknown): Promise<string> {
  const { tx, c, query, s, r, u } = at;
  const parsed = Statement.parse(value),
    id = parsed.id ?? query.statementId ?? randomUUID();
  if (query.statementId && query.statementId !== id) throw invalid("statement ID mismatch");
  checkOwnStatement(at, parsed);
  const statement = { ...parsed, id };
  const [old] = await tx<
    { same: boolean }[]
  >`select statement=${tx.json(statement as never)} as same from package_statements where id=${id}`;
  if (old) {
    if (!old.same) throw new HttpError(409, "standard_statement_conflict", "statement ID already has different data");
    return id;
  }
  if (s.terminatedAt) throw forbidden();
  const facts = factsOf(at, parsed);
  if (facts.cmi) {
    checkCmi5Context(parsed, s, u, facts);
    if (facts.defined) {
      checkDefinedVerb(parsed, s, r, u, facts);
      s.verbs.push(facts.name);
    }
  }
  if (parsed.attachments) throw invalid("attachments are not supported by the package LRS");
  const inserted =
    await tx`insert into package_statements(id,tenant_id,session_id,statement) values(${id},${c.tenantId},${s.id},${tx.json(statement as never)}) on conflict do nothing returning id`;
  if (!inserted.length) throw new HttpError(409, "standard_statement_conflict", "statement ID is already in use");
  if (facts.isResult) applyResult(at, parsed, facts);
  s.lastTimestamp = facts.time;
  return id;
}
/** Stores a batch of statements in one transaction, then writes back the session and progress and checks completion. */
async function writeStatements(deps: RuntimeDeps, req: FastifyRequest) {
  const c = await credentials(deps, req);
  const query = z.object({ statementId: z.uuid().optional() }).parse(req.query);
  const input = Array.isArray(req.body) ? req.body : [req.body];
  // A statementId names one statement: PUT needs it with exactly one, and a POST that sends one (xAPI 1.0.3 has it
  // on PUT only, some AUs send it on POST too) may not give it to a whole batch.
  if (input.length < 1 || input.length > 100 || (query.statementId && input.length !== 1))
    throw invalid("invalid statement batch");
  if (req.method === "PUT" && !query.statementId) throw invalid("invalid statement batch");
  return withTenant(deps.sql, { tenantId: c.tenantId }, async (tx) => {
    const { s, r, p, u, user, ctx, actor, actorNames } = await scope(deps, tx, c),
      ids: string[] = [];
    for (const value of input) ids.push(await acceptStatement({ tx, c, query, s, r, p, u, actor, actorNames }, value));
    await tx`update package_sessions set initialized_at=${s.initializedAt},terminated_at=${s.terminatedAt},verbs=${tx.array(s.verbs)},last_timestamp=${s.lastTimestamp} where id=${s.id}`;
    await tx`update package_registrations set progress=${tx.json(r.progress)} where id=${r.id}`;
    await deps.checkCompletion({ tx, tenantId: c.tenantId, r, p, user, ctx, session: s });
    return ids;
  });
}

/** Registers the fetch ticket, xAPI about and the statement routes, in this order. */
export function registerStatementRoutes(app: FastifyInstance, deps: RuntimeDeps) {
  const { sql, redis, endpoint } = deps;
  app.post("/v1/learning-standards/fetch/:ticket", async (req) => {
    const { ticket } = z.object({ ticket: z.string().min(30).max(100) }).parse(req.params);
    const token = await redis.getdel("standards:fetch:" + ticket);
    if (!token) return { "error-code": "1", "error-text": "Already used or expired" };
    return { "auth-token": token };
  });
  // Open without a token (xAPI 1.0.3, 2.8: "An LRS SHOULD allow unauthenticated access"): it tells only the version.
  app.get("/v1/learning-standards/xapi/about", async () => ({ version: ["1.0.3"] }));
  app.post("/v1/learning-standards/xapi/statements", async (req) => writeStatements(deps, req));
  app.put("/v1/learning-standards/xapi/statements", async (req, reply) => {
    await writeStatements(deps, req);
    return reply.code(204).send();
  });
  app.get("/v1/learning-standards/xapi/statements", async (req, reply) => {
    const c = await credentials(deps, req),
      q = z
        .object({
          statementId: z.uuid().optional(),
          limit: z.coerce.number().int().min(1).max(100).default(100),
          offset: z.coerce.number().int().min(0).default(0),
        })
        .parse(req.query);
    return withTenant(sql, { tenantId: c.tenantId }, async (tx) => {
      const { r } = await scope(deps, tx, c);
      const rows = await tx<
        { statement: Record<string, unknown>; stored: Date }[]
      >`select ps.statement,ps.stored from package_statements ps join package_sessions s on s.id=ps.session_id where s.registration_id=${r.id} ${q.statementId ? tx`and ps.id=${q.statementId}` : tx``} order by ps.stored,ps.id limit ${q.limit + 1} offset ${q.offset}`;
      reply.header("x-experience-api-consistent-through", new Date().toISOString());
      if (q.statementId) {
        if (!rows[0]) throw notFound("statement");
        return { ...rows[0].statement, stored: rows[0].stored.toISOString() };
      }
      return {
        statements: rows.slice(0, q.limit).map((x) => ({ ...x.statement, stored: x.stored.toISOString() })),
        more: rows.length > q.limit ? endpoint + "statements?limit=" + q.limit + "&offset=" + (q.offset + q.limit) : "",
      };
    });
  });
}
