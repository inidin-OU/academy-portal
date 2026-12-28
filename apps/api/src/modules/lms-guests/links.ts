/*
 * Linking one's own Academy account to a foreign LMS (ADR 0429, point 8). The platform does not
 * court guests for an account; whoever has one links it themselves:
 *
 * 1. During a launch, the guest asks for a link code (`POST /v1/lms/link-code`, 15 minutes).
 * 2. Signed in with their account, the person enters it (`POST /v1/me/lms-links`): the LMS identity
 *    of that launch (LTI platform and subject, or cmi5 agent) is linked to the account for that
 *    organisation. People with duties (administrators, accounting, HR) can't be linked.
 * 3. Every later launch with that identity asks first: "External request: is this you?" by mail and
 *    under My account (`/v1/me/lms-link-requests`). The launch page waits (`POST
 *    /v1/lms/link-requests/:id/status`). "Yes" opens the course as the person's own membership,
 *    with progress kept; "No" blocks the link and the launch goes on as a guest; without an answer
 *    in five minutes, too.
 */
import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import { hasDuty, type Locale, type Role } from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import { launchTicket } from "../../auth/launch-ticket.js";
import { audit } from "../../compliance/audit.js";
import type { Config } from "../../config.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import type { Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";
import { warnIgnored } from "../../logging/ignored.js";

const CODE_TTL = 15 * 60;
const REQUEST_TTL = 10 * 60;
/** How long a launch page waits for "Yes" before it goes on as a guest. */
const WAIT_MS = 5 * 60_000;
const CODE_TRIES = 10;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const codeKey = (code: string) => `lms-link-code:${sha(code.replace(/[\s-]/g, "").toUpperCase())}`;
const requestKey = (id: string) => `lms-link-request:${id}`;

/** A code people can type: 12 characters without 0/O/1/I, shown as three groups. */
function newCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(12);
  const raw = [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
}

/** The LMS identity behind a guest: `lti:<platform>:<sub>` or `cmi5:<home page>|<name>`, hashed. */
export async function identityOf(tx: Tx, userId: string): Promise<string | null> {
  const [l] = await tx<
    { platformId: string; sub: string }[]
  >`select platform_id, sub from lti_users where user_id = ${userId} limit 1`;
  if (l) return sha(`lti:${l.platformId}:${l.sub}`);
  const [c] = await tx<
    { lmsOrigin: string; homePage: string; name: string }[]
  >`select lms_origin, home_page, name from cmi5_actors where user_id = ${userId} limit 1`;
  return c ? sha(`cmi5:${c.lmsOrigin}|${c.homePage}|${c.name}`) : null;
}

interface PendingRequest {
  tenantId: string;
  accountId: string;
  linkId: string;
  courseId: string;
  next: string;
  /** The guest session the launch goes on with on "No" or without an answer. */
  guestToken: string;
  guestUserId: string;
  /** A cmi5 launch's session: on "Yes" it goes over to the membership, so the LMS still gets the result. */
  cmi5Session?: string;
  /** What the launch page keeps of the fragment (the cmi5 session, for its exit). */
  fragment: string;
  createdAt: number;
  state: "pending" | "yes" | "no";
  ticket?: string;
}

/** What the link routes and launches need: the database, Redis, mail, settings, and issuing a session. */
export interface LinkDeps {
  sql: Sql;
  redis: Redis;
  mailer: Mailer;
  config: Config;
  issue: (c: Claims) => string;
}

/**
 * A launch whose LMS identity is linked to an account: the request "is this you?" goes out and the
 * launch page waits for it. Null when the identity is linked to nobody (the launch goes on as a guest).
 */
export async function linkedLaunch(
  deps: LinkDeps,
  launch: {
    tenantId: string;
    guestUserId: string;
    guestToken: string;
    courseId: string;
    next: string;
    launchPage: string;
    cmi5Session?: string;
  },
): Promise<string | null> {
  const { sql, redis, mailer, config } = deps;
  const found = await withTenant(sql, { tenantId: launch.tenantId }, async (tx) => {
    const identity = await identityOf(tx, launch.guestUserId);
    if (!identity) return null;
    const [link] = await tx<{ id: string; accountId: string }[]>`
      select id, account_id from lms_links where identity = ${identity} and status = 'active'`;
    if (!link) return null;
    const [course] = await tx<{ title: string }[]>`select title from courses where id = ${launch.courseId}`;
    return { link, course: course?.title ?? "" };
  });
  if (!found) return null;
  const id = randomBytes(32).toString("base64url");
  const fragment = launch.cmi5Session ? `&session=${encodeURIComponent(launch.cmi5Session)}` : "";
  const request: PendingRequest = {
    tenantId: launch.tenantId,
    accountId: found.link.accountId,
    linkId: found.link.id,
    courseId: launch.courseId,
    next: launch.next,
    guestToken: launch.guestToken,
    guestUserId: launch.guestUserId,
    ...(launch.cmi5Session ? { cmi5Session: launch.cmi5Session } : {}),
    fragment,
    createdAt: Date.now(),
    state: "pending",
  };
  await redis.set(requestKey(id), JSON.stringify(request), "EX", REQUEST_TTL);
  await redis.sadd(`lms-link-requests:${found.link.accountId}`, id);
  await redis.expire(`lms-link-requests:${found.link.accountId}`, REQUEST_TTL);
  const [a] = await sql<
    { email: string; name: string; locale: Locale | null }[]
  >`select email, name, locale from accounts where id = ${found.link.accountId}`;
  const [t] = await sql<{ name: string }[]>`select name from tenants where id = ${launch.tenantId}`;
  if (a) {
    await mailer
      .send(
        renderMail("lms_link_request", a.locale, a.email, {
          name: a.name || a.email,
          organisation: t?.name ?? "",
          topic: found.course,
          link: `${config.webUrl}/account#security/lms-links`,
        }),
      )
      .catch(
        warnIgnored(
          "lms.link-request-mail",
          "the mail about an LMS link request couldn't be sent: the request shows on the account page",
        ),
      );
  }
  return `${config.webUrl}${launch.launchPage}#request=${encodeURIComponent(id)}${fragment}`;
}

async function readRequest(redis: Redis, id: string): Promise<PendingRequest | null> {
  const raw = await redis.get(requestKey(id));
  return raw ? (JSON.parse(raw) as PendingRequest) : null;
}
async function writeRequest(redis: Redis, id: string, r: PendingRequest) {
  await redis.set(requestKey(id), JSON.stringify(r), "KEEPTTL");
}

/** The account's membership in the organisation, made for a platform learner who has none yet. */
async function membershipFor(
  sql: Sql,
  tenantId: string,
  accountId: string,
): Promise<{ id: string; roles: Role[]; name: string; email: string } | null> {
  const find = async () =>
    (
      await sql<{ id: string; roles: Role[]; name: string; email: string; open: boolean }[]>`
      select id, roles, name, email, suspended_at is null and erased_at is null as open from users
      where tenant_id = ${tenantId} and account_id = ${accountId} order by created_at limit 1`
    )[0];
  let u = await find();
  if (!u) {
    const [a] = await sql<{ email: string; name: string; locale: string | null; own: string | null }[]>`
      select email, name, locale, tenant_id as own from accounts where id = ${accountId}`;
    // An organisation's own account belongs there only; a platform learner joins as a learner.
    if (!a || a.own) return null;
    await sql`
      insert into users (tenant_id, email, name, roles, locale, external, account_id) values (${tenantId}, ${a.email}, ${a.name}, '{student}', ${a.locale}, true, ${accountId})
      on conflict (tenant_id, email) do nothing`;
    u = await find();
  }
  return u?.open ? u : null;
}

const CodeRequest = z.object({ code: z.string().trim().min(12).max(20) });
const AnswerRequest = z.object({ answer: z.enum(["yes", "no"]) });
const IdParams = z.object({ id: z.uuid() });
const RequestParams = z.object({ id: z.string().min(20).max(100) });

/** The account behind a session: a platform account's own, or a membership's. */
const accountOf = (user: Claims) => (user.kind === "account" ? user.sub : (user.acc ?? null));

/** The route options: signed in with an account. */
function linkOptions(app: FastifyInstance) {
  return { signedIn: { preHandler: [app.authenticateAccount] } };
}

/** What the parts of the link routes share: the services and the route options, built once. */
type LinkContext = { deps: LinkDeps; sql: Sql; redis: Redis } & ReturnType<typeof linkOptions>;

/** Linking a learning platform identity to an Academy account: the code, the links, and the launch's question. */
export async function lmsLinkRoutes(app: FastifyInstance, deps: LinkDeps) {
  const { sql, redis } = deps;

  /** A guest's link code for the identity of their launch. */
  app.post("/v1/lms/link-code", { preHandler: [app.authenticate] }, async (req) => {
    const user = req.user;
    if (!user.lms?.course)
      throw new HttpError(403, "lms_guest_only", "a link code is for a launch from a learning platform");
    const identity = await withTenant(sql, { tenantId: user.tid }, (tx) => identityOf(tx, user.sub));
    if (!identity) throw new HttpError(409, "lms_identity", "this launch has no learning platform identity to link");
    const code = newCode();
    await redis.set(codeKey(code), JSON.stringify({ tenantId: user.tid, identity }), "EX", CODE_TTL);
    return { code, expiresAt: new Date(Date.now() + CODE_TTL * 1000).toISOString() };
  });

  const ctx: LinkContext = { deps, sql, redis, ...linkOptions(app) };
  registerLinks(app, ctx);
  registerLinkRequests(app, ctx);
}

/** Linking an identity to the signed-in account, the account's links and waiting launches, removing a link. */
function registerLinks(app: FastifyInstance, { sql, redis, signedIn }: LinkContext) {
  /** Links the identity behind a code to the signed-in account. */
  app.post("/v1/me/lms-links", signedIn, async (req, reply) => {
    const user = req.user;
    if (user.lms)
      throw new HttpError(403, "lms_guest", "sign in with your Academy account to link a learning platform");
    const accountId = accountOf(user);
    if (!accountId) throw new HttpError(403, "account_required", "linking needs an Academy account");
    const { code } = parseBody(CodeRequest, req.body);
    const tries = await redis.incr(`lms-link-tries:${accountId}`);
    if (tries === 1) await redis.expire(`lms-link-tries:${accountId}`, 3600);
    if (tries > CODE_TRIES) throw new HttpError(429, "rate_limited", "too many link codes tried; try again in an hour");
    const raw = await redis.getdel(codeKey(code));
    if (!raw)
      throw new HttpError(404, "lms_link_code", "this code is wrong or has expired; ask for a new one in the course");
    const { tenantId, identity } = JSON.parse(raw) as { tenantId: string; identity: string };
    // Who has duties in the organisation is never signed in through a learning platform.
    const [m] = await sql<
      { roles: Role[] }[]
    >`select roles from users where tenant_id = ${tenantId} and account_id = ${accountId} and erased_at is null limit 1`;
    if (m && hasDuty({ roles: m.roles }))
      throw new HttpError(
        403,
        "lti_privileged",
        "administrator accounts cannot be signed in through a learning platform",
      );
    const [own] = await sql<{ own: string | null }[]>`select tenant_id as own from accounts where id = ${accountId}`;
    if (own?.own && own.own !== tenantId)
      throw new HttpError(403, "lms_link_elsewhere", "this account belongs to another organisation");
    const link = await withTenant(sql, { tenantId }, async (tx) => {
      const [l] = await tx<{ id: string; createdAt: Date }[]>`
        insert into lms_links (tenant_id, account_id, identity) values (${tenantId}, ${accountId}, ${identity})
        on conflict (tenant_id, identity) do update set account_id = excluded.account_id, status = 'active', created_at = now()
        returning id, created_at`;
      await audit(tx, { tenantId, actorId: null, action: "lms.linked", target: `account:${accountId}`, details: {} });
      return l!;
    });
    return reply.status(201).send({ link: { id: link.id, createdAt: link.createdAt.toISOString() } });
  });

  /** The account's links and the launches waiting for its answer. */
  app.get("/v1/me/lms-links", signedIn, async (req) => {
    const accountId = accountOf(req.user);
    if (!accountId || req.user.lms) return { links: [], requests: [] };
    const links = await sql<{ id: string; organisation: string; status: "active" | "blocked"; createdAt: Date }[]>`
      select l.id, t.name as organisation, l.status, l.created_at from lms_links l join tenants t on t.id = l.tenant_id
      where l.account_id = ${accountId} order by l.created_at desc`;
    const ids = await redis.smembers(`lms-link-requests:${accountId}`);
    const requests = [];
    for (const id of ids) {
      const r = await readRequest(redis, id);
      if (!r || r.state !== "pending" || r.accountId !== accountId || Date.now() - r.createdAt > WAIT_MS) continue;
      const [c] = await withTenant(
        sql,
        { tenantId: r.tenantId },
        (tx) => tx<{ title: string }[]>`select title from courses where id = ${r.courseId}`,
      );
      const [t] = await sql<{ name: string }[]>`select name from tenants where id = ${r.tenantId}`;
      requests.push({
        id,
        organisation: t?.name ?? "",
        course: c?.title ?? "",
        createdAt: new Date(r.createdAt).toISOString(),
      });
    }
    return { links: links.map((l) => ({ ...l, createdAt: l.createdAt.toISOString() })), requests };
  });

  app.delete("/v1/me/lms-links/:id", signedIn, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const accountId = accountOf(req.user);
    if (!accountId || req.user.lms) throw new HttpError(404, "not_found", "link not found");
    const gone = await sql`delete from lms_links where id = ${id} and account_id = ${accountId}`;
    if (!gone.count) throw new HttpError(404, "not_found", "link not found");
    return reply.status(204).send();
  });
}

/** Answering a launch's "is this you?", and the launch page's wait for the answer. */
function registerLinkRequests(app: FastifyInstance, { deps, sql, redis, signedIn }: LinkContext) {
  /** "Is this you?": yes opens the course as the account's membership, no blocks the link. */
  app.post("/v1/me/lms-link-requests/:id", signedIn, async (req) => {
    const { id } = RequestParams.parse(req.params);
    const { answer } = parseBody(AnswerRequest, req.body);
    const accountId = accountOf(req.user);
    const r = await readRequest(redis, id);
    if (
      !r ||
      !accountId ||
      req.user.lms ||
      r.accountId !== accountId ||
      r.state !== "pending" ||
      Date.now() - r.createdAt > WAIT_MS
    ) {
      throw new HttpError(404, "not_found", "this request has expired or was answered");
    }
    if (answer === "no") {
      await withTenant(sql, { tenantId: r.tenantId }, async (tx) => {
        await tx`update lms_links set status = 'blocked' where id = ${r.linkId}`;
        await audit(tx, {
          tenantId: r.tenantId,
          actorId: null,
          action: "lms.link_refused",
          target: `account:${accountId}`,
          details: {},
        });
      });
      await writeRequest(redis, id, { ...r, state: "no", ticket: await launchTicket(redis, r.guestToken) });
      return { state: "no" };
    }
    const member = await membershipFor(sql, r.tenantId, accountId);
    if (!member || hasDuty({ roles: member.roles }))
      throw new HttpError(403, "lms_link_unusable", "this account can't take the course here");
    await withTenant(sql, { tenantId: r.tenantId }, async (tx) => {
      await tx`
        insert into course_enrollments (tenant_id, course_id, user_id, source) values (${r.tenantId}, ${r.courseId}, ${member.id}, 'assigned')
        on conflict (course_id, user_id) do update set status = 'active'`;
      // The LMS still gets the result: its gradebook column (LTI) and its session (cmi5) go over to the membership.
      await tx`
        insert into lti_grade_targets (tenant_id, platform_id, user_id, course_id, lti_sub, lineitem_url)
        select tenant_id, platform_id, ${member.id}, course_id, lti_sub, lineitem_url from lti_grade_targets
        where user_id = ${r.guestUserId} and course_id = ${r.courseId}
        on conflict (platform_id, user_id, course_id) do update set lineitem_url = excluded.lineitem_url, lti_sub = excluded.lti_sub, updated_at = now()`;
      if (r.cmi5Session)
        await tx`update cmi5_sessions set user_id = ${member.id} where id = ${r.cmi5Session} and user_id = ${r.guestUserId}`;
      await audit(tx, {
        tenantId: r.tenantId,
        actorId: member.id,
        action: "lms.link_confirmed",
        target: `course:${r.courseId}`,
        details: {},
      });
    });
    // Their own membership, still for the launched course only: the rest of the portal is a sign-in away.
    const token = deps.issue({
      sub: member.id,
      tid: r.tenantId,
      roles: member.roles,
      name: member.name,
      email: member.email,
      acc: accountId,
      lms: { course: r.courseId },
    });
    await writeRequest(redis, id, { ...r, state: "yes", ticket: await launchTicket(redis, token) });
    return { state: "yes" };
  });

  /** The launch page's wait: the ticket to go on with, once answered or after five minutes. */
  app.post("/v1/lms/link-requests/:id/status", async (req) => {
    const { id } = RequestParams.parse(req.params);
    const r = await readRequest(redis, id);
    if (!r) throw new HttpError(404, "not_found", "this launch has expired; open it again from your learning platform");
    if (r.state === "pending" && Date.now() - r.createdAt < WAIT_MS) return { state: "pending" as const };
    const ticket = r.ticket ?? (await launchTicket(redis, r.guestToken));
    // The page takes its ticket once.
    await redis.del(requestKey(id));
    return { state: r.state === "pending" ? ("timeout" as const) : r.state, ticket, next: r.next };
  });
}
