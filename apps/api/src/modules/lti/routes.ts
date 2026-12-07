/**
 * Academy as an LTI 1.3 tool: the registration routes for administrators, the OIDC login, the launch that checks the
 * LMS's id_token and signs the person in, and the deep-linking answer. Registered in parts on one app.
 */
import { randomBytes } from "node:crypto";
import type { LinkDeps } from "../lms-guests/links.js";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { SignJWT } from "jose";
import { z } from "zod";
import {
  DeepLinkResponseRequest,
  RegisterLtiPlatformRequest,
  type DeepLinkResponse,
  type LtiPlatform,
  type LtiToolConfig,
} from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission, type Claims } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { Config } from "../../config.js";
import { apiAddress } from "../../config-host-move.js";
import type { ToolKeys } from "../../lti/keys.js";
import * as catalog from "../catalog/repo.js";
import { LTI, type LtiContext, type PlatformRow } from "./shared.js";
import { registerLaunch } from "./launch.js";

const STATE_TTL = 600;

const IdParams = z.object({ id: z.uuid() });
const LoginParams = z.object({
  iss: z.string().min(1),
  login_hint: z.string().min(1),
  target_link_uri: z.string().min(1),
  lti_message_hint: z.string().optional(),
  client_id: z.string().optional(),
  lti_deployment_id: z.string().optional(),
});

const toPlatform = (p: PlatformRow, apiUrl?: string): LtiPlatform => ({
  ...(apiUrl ? { loginUrl: `${apiUrl}/v1/lti/r/${p.id}/login` } : {}),
  id: p.id,
  name: p.name,
  issuer: p.issuer,
  clientId: p.clientId,
  deploymentIds: p.deploymentIds,
  authLoginUrl: p.authLoginUrl,
  authTokenUrl: p.authTokenUrl,
  jwksUrl: p.jwksUrl,
  createdAt: p.createdAt.toISOString(),
});

/**
 * Academy as an LTI 1.3 tool (HLD §16): OIDC third-party login, launch
 * validation with just-in-time accounts, deep linking (an instructor picks a
 * course from inside the LMS) and, through the `lti-grades` consumer, grade
 * passback (AGS). Registrations are looked up across tenants by issuer,
 * which is why lookups before a tenant is known run as the table owner.
 */
export async function ltiRoutes(
  app: FastifyInstance,
  {
    sql,
    redis,
    links,
    config,
    toolKeys,
    issue,
  }: { sql: Sql; redis: Redis; links: LinkDeps; config: Config; toolKeys: ToolKeys; issue: (u: Claims) => string },
) {
  const owners = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  // An LMS registered before a move to new host names knows the old launch address (ADR 0501).
  const launchUrl = apiAddress(config, "/v1/lti/launch");
  const ctx: LtiContext = { sql, redis, links, config, toolKeys, issue, owners, launchUrl };

  // LMSs post launches as HTML forms.
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });

  app.get("/.well-known/jwks.json", async () => toolKeys.jwks());

  registerRegistration(app, ctx);
  registerLogin(app, ctx);
  registerLaunch(app, ctx);
  registerDeepLinkResponse(app, ctx);
}

// ── Registration (tenant admins) ────────────────────────────────────────

/** The tool's own addresses for the LMS, and the organisation's registered LMSs: list, register, remove. */
function registerRegistration(app: FastifyInstance, { sql, config, owners, launchUrl }: LtiContext) {
  app.get("/v1/admin/lti/tool", owners, async (): Promise<{ tool: LtiToolConfig }> => ({
    tool: {
      loginUrl: `${config.cell.apiUrl}/v1/lti/login`,
      launchUrl: launchUrl(),
      jwksUrl: `${config.cell.apiUrl}/.well-known/jwks.json`,
      deepLinkingUrl: launchUrl(),
    },
  }));

  app.get("/v1/admin/lti/platforms", owners, async (req) => {
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<PlatformRow[]>`select * from lti_platforms order by created_at`,
    );
    return { platforms: rows.map((p) => toPlatform(p, config.cell.apiUrl)) };
  });

  app.post("/v1/admin/lti/platforms", owners, async (req, reply) => {
    const body = parseBody(RegisterLtiPlatformRequest, req.body);
    const user = req.user;
    try {
      const platform = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
        const [row] = await tx<PlatformRow[]>`
          insert into lti_platforms (tenant_id, name, issuer, client_id, deployment_ids, auth_login_url, auth_token_url, jwks_url)
          values (${user.tid}, ${body.name}, ${body.issuer}, ${body.clientId}, ${tx.array(body.deploymentIds)},
                  ${body.authLoginUrl}, ${body.authTokenUrl}, ${body.jwksUrl})
          returning *
        `;
        await audit(tx, {
          tenantId: user.tid,
          actorId: user.sub,
          action: "lti.platform_registered",
          target: `lti:${row!.id}`,
          details: { issuer: body.issuer },
        });
        return toPlatform(row!, config.cell.apiUrl);
      });
      return reply.status(201).send({ platform });
    } catch (err) {
      // Only ever this organisation's own registrations: another organisation's stays unseen.
      if ((err as { code?: string }).code === "23505")
        throw new HttpError(
          409,
          "already_registered",
          "your organisation has registered this LMS (issuer and client id) already",
        );
      throw err;
    }
  });

  app.delete("/v1/admin/lti/platforms/:id", owners, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const rows = await tx`delete from lti_platforms where id = ${id}`;
      if (rows.count === 0) throw notFound("LTI platform");
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "lti.platform_removed", target: `lti:${id}` });
    });
    return reply.status(204).send();
  });
}

// ── OIDC third-party login (step 1 of a launch) ────────────────────────

/** The login an LMS starts a launch with, at the shared address and at each registration's own. */
function registerLogin(app: FastifyInstance, { sql, redis, launchUrl }: LtiContext) {
  /**
   * The registration a login names: by its own address the one registration whose LMS
   * was given it, and only for that LMS's issuer; by the shared address the first registration of
   * that issuer and client id, as before.
   */
  const login = async (params: unknown, reply: import("fastify").FastifyReply, registrationId?: string) => {
    const p = LoginParams.parse(params);
    const [platform] = registrationId
      ? await sql<PlatformRow[]>`
          select * from lti_platforms where id = ${registrationId} and issuer = ${p.iss} ${p.client_id ? sql`and client_id = ${p.client_id}` : sql``}`
      : await sql<PlatformRow[]>`
          select * from lti_platforms where issuer = ${p.iss} ${p.client_id ? sql`and client_id = ${p.client_id}` : sql``}
          order by created_at limit 1
        `;
    if (!platform) throw new HttpError(400, "unknown_platform", "this LMS is not registered with Academy");
    const state = randomBytes(24).toString("base64url");
    const nonce = randomBytes(24).toString("base64url");
    await redis.set(`lti:state:${state}`, JSON.stringify({ platformId: platform.id, nonce }), "EX", STATE_TTL);
    const auth = new URL(platform.authLoginUrl);
    for (const [k, v] of Object.entries({
      scope: "openid",
      response_type: "id_token",
      response_mode: "form_post",
      prompt: "none",
      client_id: platform.clientId,
      redirect_uri: launchUrl(platform.createdAt),
      login_hint: p.login_hint,
      state,
      nonce,
      ...(p.lti_message_hint ? { lti_message_hint: p.lti_message_hint } : {}),
    })) {
      auth.searchParams.set(k, v);
    }
    return reply.redirect(auth.toString(), 302);
  };
  app.get("/v1/lti/login", async (req, reply) => login(req.query, reply));
  app.post("/v1/lti/login", async (req, reply) => login(req.body, reply));
  // A registration's own login address: the one the admin console shows for it.
  const Registration = z.object({ registrationId: z.uuid() });
  app.get("/v1/lti/r/:registrationId/login", async (req, reply) =>
    login(req.query, reply, Registration.parse(req.params).registrationId),
  );
  app.post("/v1/lti/r/:registrationId/login", async (req, reply) =>
    login(req.body, reply, Registration.parse(req.params).registrationId),
  );
}

// ── Deep linking response (an instructor picked a course) ──────────────

/** The answer to the LMS once an instructor picked a course: the link is kept, the signed response goes back. */
function registerDeepLinkResponse(app: FastifyInstance, { sql, redis, toolKeys, launchUrl }: LtiContext) {
  app.post("/v1/lti/deep-link/respond", { preHandler: [app.authenticate] }, async (req): Promise<DeepLinkResponse> => {
    const { contextId, courseId } = parseBody(DeepLinkResponseRequest, req.body);
    const user = req.user;
    const raw = await redis.getdel(`lti:dl:${contextId}`);
    if (!raw) throw new HttpError(410, "lti_deep_link", "this selection expired; open the picker again from your LMS");
    const ctx = JSON.parse(raw) as {
      platformId: string;
      deploymentId: string;
      userId: string;
      returnUrl: string;
      data?: string;
    };
    if (ctx.userId !== user.sub) throw new HttpError(403, "forbidden", "this selection belongs to another user");
    const course = await withTenant(sql, { tenantId: user.tid }, (tx) => catalog.getCourse(tx, courseId));
    if (!course) throw notFound("course");
    const [platform] = await sql<PlatformRow[]>`select * from lti_platforms where id = ${ctx.platformId}`;
    if (!platform) throw notFound("LTI platform");
    // This platform may open this course from now on.
    await withTenant(sql, { tenantId: platform.tenantId }, async (tx) => {
      await tx`
        insert into lti_resource_links (platform_id, course_id, tenant_id, created_by) values (${platform.id}, ${course.id}, ${platform.tenantId}, ${user.sub})
        on conflict (platform_id, course_id) do nothing`;
      await audit(tx, {
        tenantId: platform.tenantId,
        actorId: user.sub,
        action: "lti.course_linked",
        target: `course:${course.id}`,
        details: { platformId: platform.id },
      });
    });

    const { kid, key } = await toolKeys.signingKey();
    const jwt = await new SignJWT({
      nonce: randomBytes(16).toString("base64url"),
      [`${LTI}message_type`]: "LtiDeepLinkingResponse",
      [`${LTI}version`]: "1.3.0",
      [`${LTI}deployment_id`]: ctx.deploymentId,
      "https://purl.imsglobal.org/spec/lti-dl/claim/content_items": [
        {
          type: "ltiResourceLink",
          title: course.title,
          text: course.summary,
          url: launchUrl(),
          custom: { course_id: course.id },
          // A gradebook column, so completions flow back (AGS).
          lineItem: { scoreMaximum: 100, label: course.title, resourceId: course.id },
        },
      ],
      ...(ctx.data !== undefined ? { "https://purl.imsglobal.org/spec/lti-dl/claim/data": ctx.data } : {}),
    })
      .setProtectedHeader({ alg: "RS256", kid, typ: "JWT" })
      .setIssuer(platform.clientId)
      .setAudience(platform.issuer)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(key);
    return { returnUrl: ctx.returnUrl, jwt };
  });
}
