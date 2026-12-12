/**
 * The LTI launch (step 2): the login's state used once, the LMS's id_token verified, the person signed in, then the
 * course picker or the linked course. Its own part because every check of a sign-in sits here, in order.
 */
import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { Redis } from "ioredis";
import { createRemoteJWKSet, customFetch, jwtVerify, type JWTPayload } from "jose";
import { z } from "zod";
import type { Role } from "@academy/contracts";
import { linkedLaunch } from "../lms-guests/links.js";
import { launchTicket } from "../../auth/launch-ticket.js";
import { guestLaunched } from "../../compliance/lms-guest-erasure.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import type { Claims } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { webReturnUrl } from "../../interop/return-url.js";
import * as catalog from "../catalog/repo.js";
import { outboundFetch } from "../../integrations/http.js";
import { openForPerson } from "../catalog/lifecycle.js";
import { LTI, type LtiContext, type PlatformRow } from "./shared.js";
import { LTI_TOKEN_ALGORITHMS } from "../../auth/jwt-algorithms.js";

const AGS_ENDPOINT = "https://purl.imsglobal.org/spec/lti-ags/claim/endpoint";
const DL_SETTINGS = "https://purl.imsglobal.org/spec/lti-dl/claim/deep_linking_settings";
const AGS_SCORE = "https://purl.imsglobal.org/spec/lti-ags/scope/score";
/** LTI roles that author content in Academy. */
const TEACHING = /#(Instructor|Administrator|ContentDeveloper|TeachingAssistant)$/;

const DEEP_LINK_TTL = 1800;

const LaunchBody = z.object({ id_token: z.string().min(1), state: z.string().min(1) });

/** Platform keys are fetched (and cached, with rotation handled) per JWKS URL. */
const jwksSets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
const platformKeys = (url: string) => {
  let set = jwksSets.get(url);
  if (!set)
    jwksSets.set(
      url,
      (set = createRemoteJWKSet(new URL(url), { cooldownDuration: 30_000, [customFetch]: outboundFetch })),
    );
  return set;
};

// ── Launch (step 2): validate the id_token, sign the person in ─────────

type LaunchClaims = JWTPayload & Record<string, unknown>;

/** A verified launch: its registration, its claims and the person it signed in. */
type SignedInLaunch = { platform: PlatformRow; claims: LaunchClaims; user: Claims };

/**
 * The launch: the login's state used once, the id_token verified, the person signed in; then the course picker
 * for a deep-linking request, or the linked course for a resource link. Each step throws before the next runs.
 */
export function registerLaunch(app: FastifyInstance, ctx: LtiContext) {
  const { sql, redis } = ctx;
  app.post("/v1/lti/launch", async (req, reply) => {
    const { id_token, state } = LaunchBody.parse(req.body);
    const { platformId, nonce, platform } = await launchState(sql, redis, state);
    const { claims, deploymentId } = await verifiedLaunch(id_token, platform, nonce);
    const messageType = claims[`${LTI}message_type`];
    const roles = (claims[`${LTI}roles`] as string[] | undefined) ?? [];
    const teaching = roles.some((r) => TEACHING.test(r));

    const user = await withTenant(sql, { tenantId: platform.tenantId }, (tx) => provision(tx, platform, claims));

    if (messageType === "LtiDeepLinkingRequest")
      return deepLinkPicker(ctx, reply, { platformId, deploymentId, claims, user, teaching });
    if (messageType !== "LtiResourceLinkRequest")
      throw new HttpError(400, "lti_message", `unsupported LTI message ${String(messageType)}`);

    // The course to open: set by our deep-linking response as a custom parameter. A launch opens that
    // course and nothing else; without one there is nothing to open.
    const custom = (claims[`${LTI}custom`] as Record<string, string> | undefined) ?? {};
    const next = await courseToOpen(sql, { platform, claims, user }, custom);
    if (!next)
      throw new HttpError(
        400,
        "lti_no_course",
        "this link opens no Academy course: the course's instructor picks one in the LMS",
      );
    return courseRedirect(ctx, reply, { platform, user, custom, next });
  });
}

/** The state a login saved, taken so it is used once, and the registration it names. */
async function launchState(sql: Sql, redis: Redis, state: string) {
  const saved = await redis.getdel(`lti:state:${state}`);
  if (!saved)
    throw new HttpError(401, "lti_state", "this launch expired or was already used; start it again from your LMS");
  const { platformId, nonce } = JSON.parse(saved) as { platformId: string; nonce: string };
  const [platform] = await sql<PlatformRow[]>`select * from lti_platforms where id = ${platformId}`;
  if (!platform) throw new HttpError(400, "unknown_platform", "this LMS is no longer registered");
  return { platformId, nonce, platform };
}

/**
 * The id_token's claims once it is verified: signed by the registration's keys, issued by its LMS for its client,
 * fresh, for this login's nonce, LTI 1.3 and from a registered deployment; checked in this order.
 */
async function verifiedLaunch(id_token: string, platform: PlatformRow, nonce: string) {
  let claims: JWTPayload & Record<string, unknown>;
  try {
    ({ payload: claims } = await jwtVerify(id_token, platformKeys(platform.jwksUrl), {
      issuer: platform.issuer,
      audience: platform.clientId,
      algorithms: LTI_TOKEN_ALGORITHMS,
      maxTokenAge: "5m",
    }));
  } catch (err) {
    throw new HttpError(401, "lti_token", `the LMS launch could not be verified: ${(err as Error).message}`);
  }
  if (claims.nonce !== nonce) throw new HttpError(401, "lti_nonce", "the launch does not belong to this login");
  if (claims[`${LTI}version`] !== "1.3.0")
    throw new HttpError(400, "lti_version", "only LTI 1.3 launches are supported");
  const deploymentId = String(claims[`${LTI}deployment_id`] ?? "");
  if (!platform.deploymentIds.includes(deploymentId))
    throw new HttpError(403, "lti_deployment", "this deployment is not registered");
  return { claims, deploymentId };
}

/** A deep-linking request: an instructor goes to the course picker with a ticket and the request's context. */
async function deepLinkPicker(
  { redis, config, issue }: LtiContext,
  reply: FastifyReply,
  launch: { platformId: string; deploymentId: string; claims: LaunchClaims; user: Claims; teaching: boolean },
) {
  const { platformId, deploymentId, claims, user, teaching } = launch;
  // An LMS instructor picks a course to link and does nothing else here.
  const token = issue({ ...user, lms: { picker: true } });
  if (!teaching) throw new HttpError(403, "lti_role", "only instructors can add Academy content to a course");
  const settings = claims[DL_SETTINGS] as { deep_link_return_url?: string; data?: string } | undefined;
  // The picker posts its answer to this address from the web app: a web address only.
  const returnUrl = webReturnUrl(settings?.deep_link_return_url, config.env);
  if (!returnUrl) throw new HttpError(400, "lti_deep_link", "the deep-linking request has no usable return URL");
  const contextId = randomUUID();
  await redis.set(
    `lti:dl:${contextId}`,
    JSON.stringify({ platformId, deploymentId, userId: user.sub, returnUrl, data: settings?.data }),
    "EX",
    DEEP_LINK_TTL,
  );
  return reply.redirect(
    `${config.webUrl}/lti/deep-link#ticket=${encodeURIComponent(await launchTicket(redis, token))}&context=${contextId}`,
    302,
  );
}

/** The path of the course a resource link opens, or null when it names none this person may open through it. */
async function courseToOpen(sql: Sql, launch: SignedInLaunch, custom: Record<string, string>) {
  const courseId = z.guid().safeParse(custom.course_id);
  if (!courseId.success) return null;
  const visible = await withTenant(sql, { tenantId: launch.platform.tenantId }, (tx) =>
    enrolFromLaunch(tx, launch, courseId.data),
  );
  return visible ? `/lms/${courseId.data}` : null;
}

/**
 * Enrols the person in a published course this registration's picker linked, with its grade passback target;
 * false, with nothing written, for any other course.
 */
async function enrolFromLaunch(tx: Tx, { platform, claims, user }: SignedInLaunch, courseId: string) {
  const course = await catalog.getCourse(tx, courseId);
  if (!course || course.status !== "published" || !(await openForPerson(tx, courseId, user.sub))) return false;
  // Only a course this platform's course picker linked: a custom course_id alone opens nothing.
  const [linked] =
    await tx`select 1 from lti_resource_links where platform_id = ${platform.id} and course_id = ${courseId}`;
  if (!linked) return false;
  // The LMS decides who takes a linked course: a launch counts as an assignment, so restricted courses open too.
  await tx`
          insert into course_enrollments (tenant_id, course_id, user_id, source)
          values (${platform.tenantId}, ${courseId}, ${user.sub}, 'assigned')
          on conflict (course_id, user_id) do update set status = 'active'
        `;
  await audit(tx, {
    tenantId: platform.tenantId,
    actorId: null,
    action: "lti.enrolled",
    target: `user:${user.sub}`,
    details: { platformId: platform.id, courseId },
  });
  // Grade passback target for this learner and course (AGS).
  const ags = claims[AGS_ENDPOINT] as { lineitem?: string; scope?: string[] } | undefined;
  if (ags?.lineitem && ags.scope?.includes(AGS_SCORE)) {
    await tx`
            insert into lti_grade_targets (tenant_id, platform_id, user_id, course_id, lti_sub, lineitem_url)
            values (${platform.tenantId}, ${platform.id}, ${user.sub}, ${courseId}, ${String(claims.sub)}, ${ags.lineitem})
            on conflict (platform_id, user_id, course_id) do update set lineitem_url = excluded.lineitem_url, lti_sub = excluded.lti_sub, updated_at = now()
          `;
  }
  return true;
}

/** Into the course: through "is this you?" for a linked identity, else with a one-time ticket for the session. */
async function courseRedirect(
  { redis, links, config, issue }: LtiContext,
  reply: FastifyReply,
  launch: { platform: PlatformRow; user: Claims; custom: Record<string, string>; next: string },
) {
  const { platform, user, custom, next } = launch;
  const token = issue({ ...user, lms: { course: custom.course_id! } });
  // An identity its person linked to their account asks "is this you?" first (ADR 0429, point 8).
  const linked = await linkedLaunch(links, {
    tenantId: platform.tenantId,
    guestUserId: user.sub,
    guestToken: token,
    courseId: custom.course_id!,
    next,
    launchPage: "/lms/confirm",
  });
  if (linked) return reply.redirect(linked, 302);
  // The token travels in the fragment, which browsers never send to servers.
  // A one-time ticket, not the session itself, in the address.
  return reply.redirect(
    `${config.webUrl}/lti/launch#ticket=${encodeURIComponent(await launchTicket(redis, token))}&next=${encodeURIComponent(next)}`,
    302,
  );
}

/** Just-in-time account for an LMS user; never takes over an admin account. */
async function provision(tx: Tx, platform: PlatformRow, claims: LaunchClaims): Promise<Claims> {
  const sub = String(claims.sub ?? "");
  if (!sub) throw new HttpError(400, "lti_sub", "the launch does not identify the user");
  type UserRow = {
    id: string;
    name: string;
    email: string;
    roles: Role[];
    erasedAt: Date | null;
    suspendedAt: Date | null;
    guest: boolean;
  };
  const [linked] = await tx<UserRow[]>`
      select u.id, u.name, u.email, u.roles, u.erased_at, u.suspended_at, u.lms_guest_until is not null as guest from lti_users l join users u on u.id = l.user_id
      where l.platform_id = ${platform.id} and l.sub = ${sub}
    `;
  let user = linked;
  if (!user) {
    // A person of the LMS's own, never one of the organisation's members found by the address the
    // LMS asserts: an LMS user who can set their address could otherwise be any colleague.
    // Whoever wants their Academy account behind it links it
    // themselves.
    const email = `lti-${createHash("sha256").update(`${platform.issuer}|${sub}`).digest("hex").slice(0, 20)}@lti.invalid`;
    const name =
      (typeof claims.name === "string" && claims.name) ||
      [claims.given_name, claims.family_name].filter(Boolean).join(" ") ||
      "LMS user";
    user = (
      await tx<UserRow[]>`
          insert into users (tenant_id, email, name, roles) values (${platform.tenantId}, ${email}, ${name}, ${["student"]})
          on conflict (tenant_id, email) do update set name = excluded.name
          returning id, name, email, roles, erased_at, suspended_at, true as guest
        `
    )[0]!;
    await appendEvent(
      tx,
      platform.tenantId,
      "user.created",
      { userId: user.id, email, roles: user.roles },
      `users/${user.id}`,
    );
    await tx`insert into lti_users (tenant_id, platform_id, sub, user_id) values (${platform.tenantId}, ${platform.id}, ${sub}, ${user.id})`;
    await audit(tx, {
      tenantId: platform.tenantId,
      actorId: null,
      action: "lti.user_linked",
      target: `user:${user.id}`,
      details: { platformId: platform.id, created: true },
    });
  }
  if (user.erasedAt) throw new HttpError(403, "erased", "this account has been erased");
  if (user.suspendedAt)
    throw new HttpError(
      403,
      "membership_suspended",
      "this membership is suspended; ask the organisation's administrators",
    );
  // A guest of the launch: erased 24 hours after it at the latest (ADR 0429). A member an older
  // launch found by address is none.
  if (user.guest) await guestLaunched(tx, user.id);
  return { sub: user.id, tid: platform.tenantId, roles: user.roles, name: user.name, email: user.email };
}
