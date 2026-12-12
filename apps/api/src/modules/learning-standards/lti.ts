/** LTI 1.3 platform: registered learning tools, the launch, the signed message, and scores back. */
import { randomBytes } from "node:crypto";
import { createLocalJWKSet, jwtVerify, SignJWT } from "jose";
import { z } from "zod";
import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { Redis } from "ioredis";
import {
  AttachLearningTool,
  RegisterLearningTool,
  UpdateLearningTool,
  can,
  type LearningTool,
} from "@academy/contracts";
import { requirePermission, type Claims } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { Config } from "../../config.js";
import { withTenant, type Sql } from "../../db/client.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import type { ToolKeys } from "../../lti/keys.js";
import { complete } from "../learning/routes.js";
import { author, changed, currentUser, externalContext, versionNow, roundStarted } from "./access.js";
import { LTI_TOKEN_ALGORITHMS } from "../../auth/jwt-algorithms.js";

const LTI = "https://purl.imsglobal.org/spec/lti/claim/";
const AGS = "https://purl.imsglobal.org/spec/lti-ags/";
const SCORE = AGS + "scope/score";
const Id = z.object({ id: z.uuid() });
const random = () => randomBytes(32).toString("base64url");
const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
type ToolRow = Omit<LearningTool, "loginUrl" | "redirectUris" | "publicKeys"> & {
  tenantId: string;
  loginUrl: string;
  redirectUris: string[];
  publicKeys: LearningTool["publicKeys"];
};
type Attempt = {
  id: string;
  tenantId: string;
  toolId: string;
  userId: string;
  subjectId: string;
  learningObjectId: string;
  courseVersionId: string;
  content: Record<string, unknown>;
  createdAt: Date;
  launchedAt: Date | null;
  completedAt: Date | null;
  scoreTimestamp: Date | null;
};
type Pending = { user: Claims; attemptId: string; toolId: string; proof?: string };
const Authentication = z.object({
  scope: z.literal("openid"),
  response_type: z.literal("id_token"),
  response_mode: z.literal("form_post"),
  prompt: z.literal("none"),
  client_id: z.uuid(),
  redirect_uri: z.url(),
  login_hint: z.string().min(30).max(100),
  nonce: z.string().min(1).max(256),
  state: z.string().min(1).max(2000),
});
const TokenRequest = z.object({
  grant_type: z.literal("client_credentials"),
  client_assertion_type: z.literal("urn:ietf:params:oauth:client-assertion-type:jwt-bearer"),
  client_assertion: z.string().min(50).max(16000),
  scope: z.literal(SCORE),
});
const Score = z
  .object({
    userId: z.uuid(),
    timestamp: z.iso.datetime({ offset: true }),
    scoreGiven: z.number().min(0).optional(),
    scoreMaximum: z.number().positive().optional(),
    activityProgress: z.enum(["Initialized", "Started", "InProgress", "Submitted", "Completed"]),
    gradingProgress: z.enum(["FullyGraded", "Pending", "PendingManual", "Failed", "NotReady"]),
    comment: z.string().max(2000).optional(),
  })
  .refine(
    (v) =>
      (v.scoreGiven === undefined) === (v.scoreMaximum === undefined) &&
      (v.scoreGiven === undefined || v.scoreGiven <= v.scoreMaximum!),
  );

/** Registers the LTI hooks, parsers and routes, in this order. */
export async function learningToolRoutes(
  app: FastifyInstance,
  deps: { sql: Sql; redis: Redis; config: Config; toolKeys: ToolKeys },
) {
  const shared = ltiContext(app, deps);
  registerLtiHooks(app);
  registerToolAdmin(app, shared);
  registerLaunch(app, shared);
  registerAuthorize(app, shared);
  registerToolToken(app, shared);
  registerScores(app, shared);
}

/** Addresses, guards and the shared checks of the LTI routes, built once per registration. */
function ltiContext(
  app: FastifyInstance,
  { sql, redis, config, toolKeys }: { sql: Sql; redis: Redis; config: Config; toolKeys: ToolKeys },
) {
  const base = config.cell.apiUrl + "/v1/learning-standards";
  const issuer = config.cell.apiUrl;
  const authed = { preHandler: [app.authenticate] };
  const owners = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  const teachers = { preHandler: [app.authenticate, requirePermission("teach")] };
  async function admin(user: Claims) {
    if (await app.adminPaused(user)) throw forbidden();
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      if (!can(await currentUser(tx, user), "manageOrg")) throw forbidden();
    });
  }
  const view = (r: ToolRow): LearningTool => ({
    id: r.id,
    name: r.name,
    loginUrl: r.loginUrl,
    redirectUris: r.redirectUris,
    publicKeys: r.publicKeys,
    enabled: r.enabled,
  });
  async function launchContext(p: Pending, lock = false) {
    return withTenant(sql, { tenantId: p.user.tid }, async (tx) => {
      await tx`select id from tenants where id=${p.user.tid} for share`;
      const u = await currentUser(tx, p.user);
      const [a] = await tx<
        Attempt[]
      >`select * from lti_resource_attempts where id=${p.attemptId} and user_id=${u.sub} ${lock ? tx`for update` : tx``}`;
      if (!a || a.toolId !== p.toolId) throw forbidden();
      const ctx = await externalContext(tx, u, a.learningObjectId);
      const [tool] = await tx<ToolRow[]>`select * from learning_tools where id=${a.toolId} and enabled`;
      if (!tool) throw forbidden();
      if (
        JSON.stringify(ctx.learningObject.content) !== JSON.stringify(a.content) ||
        (await versionNow(tx, ctx.courseId)) !== a.courseVersionId
      )
        throw changed();
      return { a, ctx, tool, u };
    });
  }
  return { sql, redis, config, toolKeys, base, issuer, authed, owners, teachers, admin, view, launchContext };
}

type LtiCtx = ReturnType<typeof ltiContext>;

/** Quiet logs for the launch steps, no caching or referrer, and the two body formats tools send. */
function registerLtiHooks(app: FastifyInstance) {
  app.addHook("onRoute", (route) => {
    if (route.url.endsWith("/start") || route.url.endsWith("/authorize")) route.logLevel = "silent";
  });
  app.addHook("onRequest", async (_req, reply) => {
    reply.header("cache-control", "no-store");
    reply.header("referrer-policy", "no-referrer");
  });
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_req, body, done) =>
    done(null, Object.fromEntries(new URLSearchParams(body as string))),
  );
  app.addContentTypeParser("application/vnd.ims.lis.v1.score+json", { parseAs: "string" }, (_req, body, done) => {
    try {
      done(null, JSON.parse(body as string));
    } catch (e) {
      done(e as Error);
    }
  });
}

/** Registering, changing and attaching learning tools. */
function registerToolAdmin(app: FastifyInstance, shared: LtiCtx) {
  const { sql, config, base, issuer, authed, owners, teachers, admin, view } = shared;
  app.get("/v1/learning-standards/tools", authed, async (req) => {
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const u = await author(tx, req.user);
      const rows = await tx<ToolRow[]>`select * from learning_tools order by name,id`;
      return {
        tools: rows.filter((r) => r.enabled || can(u, "manageOrg")).map(view),
        platform: {
          issuer,
          authorizationUrl: base + "/authorize",
          tokenUrl: base + "/token",
          jwksUrl: config.cell.apiUrl + "/.well-known/jwks.json",
        },
      };
    });
  });
  app.post("/v1/learning-standards/tools", owners, async (req, reply) => {
    const b = parseBody(RegisterLearningTool, req.body);
    await admin(req.user);
    const tool = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await tx`select id from tenants where id=${req.user.tid} for no key update`;
      if (!can(await currentUser(tx, req.user), "manageOrg")) throw forbidden();
      const [r] = await tx<ToolRow[]>`insert into learning_tools(tenant_id,name,login_url,redirect_uris,public_keys)
        values(${req.user.tid},${b.name},${b.loginUrl},${tx.array(b.redirectUris)},${tx.json(b.publicKeys)}) returning *`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "learning_tool.created",
        target: "learning_tool:" + r!.id,
      });
      return view(r!);
    });
    return reply.code(201).send({ tool });
  });
  app.patch("/v1/learning-standards/tools/:id", owners, async (req) => {
    const { id } = Id.parse(req.params),
      b = parseBody(UpdateLearningTool, req.body);
    await admin(req.user);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await tx`select id from tenants where id=${req.user.tid} for no key update`;
      if (!can(await currentUser(tx, req.user), "manageOrg")) throw forbidden();
      const [r] = await tx<ToolRow[]>`update learning_tools set enabled=coalesce(${b.enabled ?? null},enabled),
        public_keys=coalesce(${b.publicKeys ? tx.json(b.publicKeys) : null},public_keys) where id=${id} returning *`;
      if (!r) throw notFound("learning tool");
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "learning_tool.updated",
        target: "learning_tool:" + id,
        details: { enabled: r.enabled, keysChanged: !!b.publicKeys },
      });
      return { tool: view(r) };
    });
  });
  app.put("/v1/learning-objects/:id/external/lti", teachers, async (req) => {
    const { id } = Id.parse(req.params),
      b = parseBody(AttachLearningTool, req.body);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await tx`select id from tenants where id=${req.user.tid} for no key update`;
      const u = await author(tx, req.user),
        ctx = await externalContext(tx, u, id);
      const [tool] = await tx<ToolRow[]>`select * from learning_tools where id=${b.toolId} and enabled`;
      if (!tool || !tool.redirectUris.includes(b.targetUrl))
        throw new HttpError(400, "standard_target", "choose a registered target URL");
      const content = { kind: "lti", ...b };
      await tx`update learning_objects set content=${tx.json(content)} where id=${id}`;
      await appendEvent(tx, u.tid, "course.updated", { courseId: ctx.courseId }, `courses/${ctx.courseId}`);
      await audit(tx, {
        tenantId: u.tid,
        actorId: u.sub,
        action: "learning_tool.attached",
        target: "learning_object:" + id,
        details: { toolId: tool.id },
      });
      return { content };
    });
  });
}

/** A learner's launch: the attempt, and the start that hands over to the tool's login. */
function registerLaunch(app: FastifyInstance, shared: LtiCtx) {
  const { sql, redis, base, issuer, authed, launchContext } = shared;
  app.post("/v1/learning-objects/:id/external/lti/launch", authed, async (req) => {
    const { id } = Id.parse(req.params);
    const pending = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await tx`select id from tenants where id=${req.user.tid} for no key update`;
      const u = await currentUser(tx, req.user),
        ctx = await externalContext(tx, u, id),
        c = ctx.learningObject.content;
      if (c.kind !== "lti") throw notFound("LTI resource");
      const [tool] = await tx<ToolRow[]>`select * from learning_tools where id=${String(c.toolId)} and enabled`;
      if (!tool || !tool.redirectUris.includes(String(c.targetUrl))) throw notFound("learning tool");
      const v = await versionNow(tx, ctx.courseId);
      const [subject] = await tx<
        { id: string }[]
      >`insert into lti_subjects(tenant_id,tool_id,user_id) values(${u.tid},${tool.id},${u.sub})
        on conflict(tool_id,user_id) do update set user_id=excluded.user_id returning id`;
      const [a] = await tx<
        { id: string }[]
      >`insert into lti_resource_attempts(tenant_id,tool_id,user_id,subject_id,learning_object_id,course_version_id,content)
        values(${u.tid},${tool.id},${u.sub},${subject!.id},${id},${v},${tx.json(c as never)}) returning id`;
      return { user: u, toolId: tool.id, attemptId: a!.id } satisfies Pending;
    });
    const ticket = random();
    await redis.set("standards:start:" + ticket, JSON.stringify(pending), "EX", 120);
    return { url: base + "/start?ticket=" + ticket, attemptId: pending.attemptId };
  });
  app.get("/v1/learning-standards/start", async (req, reply) => {
    const { ticket } = z.object({ ticket: z.string().min(30).max(100) }).parse(req.query);
    const raw = await redis.getdel("standards:start:" + ticket);
    if (!raw) throw forbidden();
    const p = JSON.parse(raw) as Pending,
      { tool, a } = await launchContext(p);
    const hint = random(),
      proof = random();
    await redis.set("standards:login:" + hint, JSON.stringify({ ...p, proof }), "EX", 300);
    reply.header(
      "set-cookie",
      `__Host-academy_lti_${hint.slice(0, 20)}=${proof}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=300`,
    );
    const url = new URL(tool.loginUrl);
    for (const [k, v] of Object.entries({
      iss: issuer,
      login_hint: hint,
      target_link_uri: String(a.content.targetUrl),
      client_id: tool.id,
      lti_deployment_id: tool.id,
    }))
      url.searchParams.set(k, v);
    return reply.redirect(url.href, 302);
  });
}

/** The OpenID Connect authorisation step: the signed launch message, posted to the tool. */
function registerAuthorize(app: FastifyInstance, shared: LtiCtx) {
  const { sql, redis, config, toolKeys, base, issuer, launchContext } = shared;
  const authorize = async (req: FastifyRequest, reply: FastifyReply) => {
    const q = Authentication.parse(req.method === "POST" ? req.body : req.query);
    const raw = await redis.get("standards:login:" + q.login_hint);
    if (!raw) throw forbidden();
    const p = JSON.parse(raw) as Pending;
    const cookieName = "__Host-academy_lti_" + q.login_hint.slice(0, 20);
    const cookies = Object.fromEntries((req.headers.cookie ?? "").split(";").map((v) => v.trim().split("=")));
    if (!p.proof || cookies[cookieName] !== p.proof || p.toolId !== q.client_id) throw forbidden();
    const { tool, a, ctx, u } = await launchContext(p);
    if (!tool.redirectUris.includes(q.redirect_uri)) throw forbidden();
    if (!(await redis.set("standards:nonce:" + tool.id + ":" + q.nonce, "1", "EX", 600, "NX"))) throw forbidden();
    if ((await redis.getdel("standards:login:" + q.login_hint)) !== raw) throw forbidden();
    const { kid, key } = await toolKeys.signingKey();
    const jwt = await new SignJWT({
      nonce: q.nonce,
      [LTI + "message_type"]: "LtiResourceLinkRequest",
      [LTI + "version"]: "1.3.0",
      [LTI + "deployment_id"]: tool.id,
      [LTI + "target_link_uri"]: a.content.targetUrl,
      [LTI + "resource_link"]: { id: a.learningObjectId, title: ctx.learningObject.title },
      [LTI + "roles"]: [
        `http://purl.imsglobal.org/vocab/lis/v2/membership#${can(u, "teach") ? "Instructor" : "Learner"}`,
      ],
      [LTI + "context"]: { id: ctx.courseId, type: ["http://purl.imsglobal.org/vocab/lis/v2/course#CourseOffering"] },
      [LTI + "launch_presentation"]: {
        document_target: "window",
        return_url: config.webUrl + "/learn/" + ctx.courseId + "/" + a.learningObjectId,
      },
      [LTI + "tool_platform"]: { guid: issuer, name: "Academy" },
      [LTI + "custom"]: a.content.custom,
      [AGS + "claim/endpoint"]: { scope: [SCORE], lineitem: base + "/lineitems/" + a.id },
    })
      .setProtectedHeader({ alg: "RS256", kid, typ: "JWT" })
      .setIssuer(issuer)
      .setAudience(tool.id)
      .setSubject(a.subjectId)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(key);
    await withTenant(
      sql,
      { tenantId: u.tid },
      (tx) => tx`update lti_resource_attempts set launched_at=now() where id=${a.id}`,
    );
    const nonce = random();
    reply.header("set-cookie", `${cookieName}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0`);
    reply.header(
      "content-security-policy",
      `default-src 'none'; script-src 'nonce-${nonce}'; form-action ${new URL(q.redirect_uri).origin}; frame-ancestors 'none'; base-uri 'none'`,
    );
    return reply
      .type("text/html; charset=utf-8")
      .send(
        `<!doctype html><html><head><meta charset="utf-8"><title>LTI</title></head><body><form method="post" action="${escape(q.redirect_uri)}"><input type="hidden" name="id_token" value="${escape(jwt)}"><input type="hidden" name="state" value="${escape(q.state)}"><button type="submit">Continue</button></form><script nonce="${nonce}">document.forms[0].submit()</script></body></html>`,
      );
  };
  app.get("/v1/learning-standards/authorize", authorize);
  app.post("/v1/learning-standards/authorize", authorize);
}

/** The tool's access token for sending scores (client credentials with a signed assertion). */
function registerToolToken(app: FastifyInstance, shared: LtiCtx) {
  const { sql, redis, base } = shared;
  app.post("/v1/learning-standards/token", async (req) => {
    const b = parseBody(TokenRequest, req.body);
    // Decode only the routing identifier; no identity is trusted before signature verification.
    let client: string;
    try {
      client = z.uuid().parse(JSON.parse(Buffer.from(b.client_assertion.split(".")[1]!, "base64url").toString()).iss);
    } catch {
      throw forbidden();
    }
    const [tool] = await sql<ToolRow[]>`select * from learning_tools where id=${client} and enabled`;
    if (!tool) throw forbidden();
    let payload;
    try {
      ({ payload } = await jwtVerify(b.client_assertion, createLocalJWKSet(tool.publicKeys), {
        issuer: client,
        subject: client,
        audience: base + "/token",
        algorithms: LTI_TOKEN_ALGORITHMS,
        maxTokenAge: "5m",
        requiredClaims: ["jti", "exp", "iat"],
      }));
    } catch {
      throw forbidden();
    }
    if (
      typeof payload.jti !== "string" ||
      payload.jti.length > 256 ||
      !payload.exp ||
      !payload.iat ||
      payload.exp - payload.iat > 300
    )
      throw forbidden();
    if (!(await redis.set("standards:assertion:" + client + ":" + payload.jti, "1", "EX", 600, "NX")))
      throw forbidden();
    const token = random();
    await redis.set(
      "standards:access:" + token,
      JSON.stringify({ toolId: tool.id, tenantId: tool.tenantId }),
      "EX",
      3600,
    );
    return { access_token: token, token_type: "Bearer", expires_in: 3600, scope: SCORE };
  });
}

/** Scores from the tool: the attempt's result, and completion when it passes. */
function registerScores(app: FastifyInstance, shared: LtiCtx) {
  const { sql, redis } = shared;
  app.post("/v1/learning-standards/lineitems/:id/scores", async (req, reply) => {
    const { id } = Id.parse(req.params),
      b = parseBody(Score, req.body);
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.headers.authorization ?? "")?.[1];
    const raw = token ? await redis.get("standards:access:" + token) : null;
    if (!raw) throw forbidden();
    const { toolId, tenantId } = JSON.parse(raw) as { toolId: string; tenantId: string };
    await withTenant(sql, { tenantId }, async (tx) => {
      await tx`select id from tenants where id=${tenantId} for no key update`;
      const [tool] = await tx`select id from learning_tools where id=${toolId} and enabled`;
      const [a] = await tx<
        Attempt[]
      >`select * from lti_resource_attempts where id=${id} and tool_id=${toolId} and subject_id=${b.userId} for update`;
      if (!tool || !a || !a.launchedAt) throw notFound("line item");
      const timestamp = new Date(b.timestamp);
      if (timestamp.getTime() > Date.now() + 60000 || timestamp < a.launchedAt)
        throw new HttpError(400, "standard_timestamp", "score timestamp is outside the launch");
      if (a.scoreTimestamp && timestamp <= a.scoreTimestamp) return; // Retries cannot resurrect a completed training round.
      const u = await currentUser(tx, {
        tid: tenantId,
        sub: a.userId,
        roles: ["student", "mentee"],
        name: "",
        email: "",
      });
      const ctx = await externalContext(tx, u, a.learningObjectId);
      const [same] = await tx<
        { ok: boolean }[]
      >`select content=${tx.json(a.content as never)} as ok from learning_objects where id=${a.learningObjectId}`;
      if (!same?.ok || (await versionNow(tx, ctx.courseId)) !== a.courseVersionId) throw changed();
      // Compare in PostgreSQL: JS Date truncates microseconds and can make this attempt look newer than itself.
      const [newer] =
        await tx`select id from lti_resource_attempts where user_id=${a.userId} and learning_object_id=${a.learningObjectId}
        and created_at>(select created_at from lti_resource_attempts where id=${a.id}) limit 1`;
      const round = await roundStarted(tx, a.userId, ctx.courseId);
      if (newer || (round && round > a.createdAt)) throw changed();
      const score = b.scoreGiven === undefined ? null : b.scoreGiven / b.scoreMaximum!;
      const passed =
        b.activityProgress === "Completed" &&
        b.gradingProgress === "FullyGraded" &&
        score !== null &&
        score >= Number(a.content.passThreshold);
      await tx`update lti_resource_attempts set score=${score},activity_progress=${b.activityProgress},grading_progress=${b.gradingProgress},
        score_timestamp=${timestamp},completed_at=case when ${passed} then coalesce(completed_at,now()) else completed_at end where id=${id}`;
      if (passed && !a.completedAt) {
        await complete(tx, u, ctx);
        await audit(tx, {
          tenantId,
          actorId: null,
          action: "learning_tool.completed",
          target: "learning_object:" + a.learningObjectId,
          details: { attemptId: a.id, toolId, score },
        });
      }
    });
    return reply.code(204).send();
  });
}
