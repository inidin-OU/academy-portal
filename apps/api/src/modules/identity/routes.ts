/** Identity routes: cells, organisation sign-up, the session, and an organisation's people and invitations. */
import type { FastifyInstance } from "fastify";
import { setByOrganisation } from "../age/routes.js";
import { can, DevLoginRequest, InviteUserRequest, SignupRequest, type InvitationOutcome } from "@academy/contracts";
import { companyOnly } from "../../auth/accounts.js";
import { isUniqueViolation, withTenant, type Sql } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { mayChangeRoles, requirePermission, revokeAccount, rolesNotYours } from "../../auth/plugin.js";
import { sessionIssuer, toUser, type UserRow } from "../../auth/session.js";
import { loadSettings, platformPolicy } from "../../auth/platform.js";
import { hashPassword, passwordProblem } from "../../auth/passwords.js";
import { sendLink, type MailDeps } from "../../auth/invitations.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import type { Mailer } from "../../mail/mailer.js";
import type { Config } from "../../config.js";
import { reserveInvites } from "../../auth/invite-quota.js";
import { limit } from "../../auth/ratelimit.js";
import { checkBetaCode, spendBetaCode, betaCodeInvalid } from "../../auth/beta-codes.js";
import type { Redis } from "ioredis";
import { audit } from "../../compliance/audit.js";
import { misdirected, type CellDirectory } from "../../cells/directory.js";
import { personViews } from "./people.js";
import {
  dropExpiredSignups,
  newSignupToken,
  openClaimedSignup,
  signupAnswers,
  signupMail,
  signupTokenHash,
  type ClaimedSignup,
} from "./signups.js";
import { z } from "zod";
import { tokenCell } from "../../auth/tokens.js";

const ConfirmSignupRequest = z.object({ token: z.string().min(20).max(300) });
const badSignupLink = () =>
  new HttpError(400, "invalid_link", "this link has expired or was already used; sign up again");

/** What the identity routes need from the server. */
interface IdentityDeps {
  sql: Sql;
  redis: Redis;
  config: Config;
  directory: CellDirectory;
  identities: IdentityDirectory;
  mailer: Mailer;
}

/** What the route groups share: the server's parts plus the session issuer and mail parts, built once. */
interface IdentityRouteContext extends IdentityDeps {
  issue: ReturnType<typeof sessionIssuer>;
  mail: MailDeps;
}

/** Cells, self-service sign-up, the session and the organisation's people and invitations. */
export async function identityRoutes(
  app: FastifyInstance,
  { sql, redis, config, directory, identities, mailer }: IdentityDeps,
) {
  const issue = sessionIssuer(app, sql, directory.self.id, platformPolicy(sql, config.allowSignup));
  const mail: MailDeps = { sql, mailer, config };
  const ctx: IdentityRouteContext = { sql, redis, config, directory, identities, mailer, issue, mail };
  registerCellRoutes(app, ctx);
  registerSignupRoutes(app, ctx);
  registerSessionRoutes(app, ctx);
  registerUserCreation(app, ctx);
  registerReinvite(app, ctx);
}

/** Where organisations live: lets a global entry point (or the web app) route to the right cell. */
function registerCellRoutes(app: FastifyInstance, { directory }: IdentityRouteContext) {
  /** Where an organisation lives: lets a global entry point (or the web app) route to the right cell. */
  app.get("/v1/cells/route", async (req) => {
    const slugParam = (req.query as { slug?: string }).slug;
    const entry = slugParam ? await directory.lookupSlug(slugParam) : undefined;
    if (!entry) throw new HttpError(404, "not_found", "unknown organisation");
    return { cell: directory.cell(entry.cellId) ?? null, region: entry.region };
  });

  app.get("/v1/cells", async () => ({ self: directory.self, regions: directory.regions }));
}

/** Self-service sign-up of an organisation and its confirmation link. */
function registerSignupRoutes(
  app: FastifyInstance,
  { sql, redis, config, directory, identities, mailer, issue }: IdentityRouteContext,
) {
  /**
   * Self-service signup (ADR 0422): the request waits for the confirmed email. It is kept with a link
   * mailed to the owner's address; only that link makes the organisation, its owner and the session
   * (`POST /v1/tenants/confirm`). Nothing of the organisation exists before: no slug, no account, no contract.
   */
  app.post("/v1/tenants", async (req, reply) => {
    // Platform administrators decide (Admin console → Settings); ALLOW_SIGNUP is the default.
    const settings = await loadSettings(sql, config.allowSignup);
    if (!settings.signupOrganisations) throw new HttpError(403, "signup_disabled", "self-service signup is disabled");
    const body = parseBody(SignupRequest, req.body);
    const email = body.ownerEmail.toLowerCase();
    // A few organisations per address and network: each one is an administrator who can send mail.
    await limit(redis, `tenant-signup-ip:${req.ip}`, config.signupLimits.orgsPerIpHourly, 60 * 60);
    await limit(redis, `tenant-signup:${identities.hash(email)}`, config.signupLimits.orgsPerEmailDaily, 24 * 60 * 60);
    await dropExpiredSignups(sql);
    // The closed beta (ADR 0401): a valid code first, spent below while the request waits.
    const betaCode = settings.betaMode ? await checkBetaCode(sql, redis, req.ip, body.betaCode) : null;
    if (body.ownerPassword) {
      const problem = passwordProblem(body.ownerPassword, email);
      if (problem) throw new HttpError(400, problem, "choose a less guessable password");
    }
    const passwordHash = body.ownerPassword ? await hashPassword(body.ownerPassword) : null;
    // Data residency: the organisation lives in a cell of the region it chose.
    const region = body.region ?? directory.self.region;
    const home = directory.place(region);
    if (!home)
      throw new HttpError(
        400,
        "unknown_region",
        `no cell serves region "${region}" (available: ${directory.regions.join(", ")})`,
      );
    if (home.id !== directory.self.id) return reply.status(421).send(misdirected(home));
    // Said now rather than after the link; the slug is checked again when the link makes the organisation.
    if (await directory.lookupSlug(body.tenantSlug))
      throw new HttpError(409, "slug_taken", "that organisation slug is already taken");
    // Held for this request while it waits, given back when it expires or the organisation can't be made.
    if (betaCode && !(await spendBetaCode(sql, betaCode, { usedFor: "organisation" }))) throw betaCodeInvalid();
    const token = newSignupToken(directory.self.id);
    const request = {
      tenantSlug: body.tenantSlug,
      tenantName: body.tenantName,
      ownerName: body.ownerName,
      kind: body.kind,
      region,
      locale: body.locale ?? null,
      ...signupAnswers(body),
    };
    await sql`insert into organisation_signups (token_hash, email, request, password_hash, beta_code)
      values (${signupTokenHash(token)}, ${email}, ${sql.json(request)}, ${passwordHash}, ${betaCode})`;
    try {
      await mailer.send(signupMail(config, email, request, token));
    } catch {
      // The request stays: the person can sign up again (a new link) once mail works, or the platform
      // team sends the link again or activates it after checking the person (ADR 0453).
    }
    // Development (AUTH_MODE=dev, never in production): the token comes back too, for seeds and smoke
    // scripts without a mailbox; anyone there signs in without a password anyway (dev-login).
    return reply.status(202).send({ pending: true, ...(config.authMode === "dev" ? { devConfirmToken: token } : {}) });
  });

  /** The link of the sign-up email: makes the organisation and its owner, and signs the owner in. */
  app.post("/v1/tenants/confirm", async (req, reply) => {
    const { token } = parseBody(ConfirmSignupRequest, req.body);
    const cell = tokenCell(token);
    if (!directory.isLocal(cell)) {
      const other = directory.cell(cell);
      if (!other) throw badSignupLink();
      return reply.status(421).send(misdirected(other));
    }
    await dropExpiredSignups(sql);
    // Once: two clicks at the same time get one organisation. The request is claimed, not deleted, until
    // the organisation stands: should the process stop in between, the request expires and its beta code
    // comes back, unless the code already opened an organisation.
    const [pending] = await sql<ClaimedSignup[]>`
      update organisation_signups set claimed_at = now() where token_hash = ${signupTokenHash(token)} and expires_at > now() and claimed_at is null
      returning id, email, request, password_hash, beta_code`;
    if (!pending) throw badSignupLink();
    // The address is proven by the link.
    const made = await openClaimedSignup({ sql, config, directory, identities }, pending);
    return reply.status(201).send(await issue(made.user));
  });
}

/** The development login, the signed-in person and the organisation's people lists. */
function registerSessionRoutes(app: FastifyInstance, { sql, config, directory, issue }: IdentityRouteContext) {
  /**
   * Development-only login by tenant slug + email, without a password.
   * Production uses OIDC/SAML via the identity provider (HLD §18.1).
   */
  app.post("/v1/auth/dev-login", async (req, reply) => {
    if (config.authMode !== "dev" || config.env === "production") {
      throw new HttpError(404, "not_found", "route not found");
    }
    const body = parseBody(DevLoginRequest, req.body);
    const invalid = new HttpError(401, "invalid_credentials", "unknown organisation or user");
    const entry = await directory.lookupSlug(body.tenantSlug);
    if (entry && !directory.isLocal(entry.cellId)) {
      const cell = directory.cell(entry.cellId);
      if (cell) return reply.status(421).send(misdirected(cell));
    }
    const [tenant] = await sql<{ id: string }[]>`select id from tenants where slug = ${body.tenantSlug}`;
    if (!tenant) throw invalid;
    const user = await withTenant(sql, { tenantId: tenant.id }, async (tx) => {
      const [u] = await tx<UserRow[]>`select * from users where email = ${body.email.toLowerCase()}`;
      return u;
    });
    if (!user || user.erasedAt) throw invalid;
    return issue(user);
  });

  app.get("/v1/me", { preHandler: [app.authenticate] }, async (req) => {
    const user = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [u] = await tx<UserRow[]>`select * from users where id = ${req.user.sub}`;
      return u;
    });
    if (!user) throw new HttpError(401, "unauthenticated", "user no longer exists");
    const [tenant] = await sql<{ id: string; slug: string; name: string; region: string; cellId: string }[]>`
      select id, slug, name, region, cell_id from tenants where id = ${user.tenantId}
    `;
    return { user: toUser(user), tenant };
  });

  app.get("/v1/users", { preHandler: [app.authenticate, requirePermission("manageOrg")] }, async (req) => {
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<UserRow[]>`select * from users order by created_at`,
    );
    return { users: await personViews(sql, req.user.tid, rows, { rights: true }) };
  });

  /** Directory for teachers: who can be put in a class or assigned a course. */
  app.get("/v1/people", { preHandler: [app.authenticate, requirePermission("teach", "manageOrg")] }, async (req) => {
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<UserRow[]>`select * from users where erased_at is null order by name`,
    );
    return { people: await personViews(sql, req.user.tid, rows) };
  });
}

/** An administrator adds a person and invites them. */
function registerUserCreation(
  app: FastifyInstance,
  { sql, redis, config, directory, identities, mail }: IdentityRouteContext,
) {
  app.post("/v1/users", { preHandler: [app.authenticate, requirePermission("manageOrg")] }, async (req, reply) => {
    const body = parseBody(InviteUserRequest, req.body);
    if (!mayChangeRoles(req.user, [], body.roles)) throw rolesNotYours();
    const tenantId = req.user.tid;
    const email = body.email.toLowerCase();
    const start = body.startPassword;
    if (start) {
      // A start password the person could never use: their address signs in only through the company sign-in.
      const locked = await companyOnly(sql, email, (await loadSettings(sql, config.allowSignup)).orgSignIn);
      if (locked.has(tenantId) && !can({ roles: body.roles }, "manageOrg")) {
        throw new HttpError(
          409,
          "company_sign_in_only",
          "this address signs in only through the company sign-in: send an invitation instead",
        );
      }
      const problem = passwordProblem(start, email);
      if (problem) throw new HttpError(400, problem, "choose a less guessable password");
      // Only on an account nobody has used yet (as PUT /v1/users/:id/password).
      const [used] = await sql`
        select 1 from accounts a where a.tenant_id = ${tenantId} and a.email = ${email}
          and (a.last_sign_in_at is not null or a.totp_enabled_at is not null or exists (select 1 from passkeys p where p.account_id = a.id))
      `;
      if (used)
        throw new HttpError(
          409,
          "person_signed_in",
          "this person has signed in before: send them an invitation instead",
        );
    }
    const hash = start ? await hashPassword(start) : null;
    await reserveInvites({ sql, redis, config }, tenantId, 1);
    try {
      const user = await withTenant(sql, { tenantId }, async (tx) => {
        const [u] = await tx<UserRow[]>`
          insert into users (tenant_id, email, name, roles, account_id)
          values (${tenantId}, ${email}, ${body.name}, ${body.roles}, link_org_account(${tenantId}, ${email}, ${body.name}, ${body.locale ?? null}))
          returning *
        `;
        await appendEvent(tx, tenantId, "user.created", { userId: u!.id, email, roles: body.roles }, `users/${u!.id}`);
        await audit(
          tx,
          hash
            ? {
                tenantId,
                actorId: req.user.sub,
                action: "user.created",
                target: `user:${u!.id}`,
                details: { roles: body.roles, startPassword: true },
              }
            : {
                tenantId,
                actorId: req.user.sub,
                action: "user.invited",
                target: `user:${u!.id}`,
                details: { roles: body.roles },
              },
        );
        // The organisation's own statements are done. The age group and the start password are written with
        // the API's own role, as they were before outside the transaction (the app role may write neither),
        // but in it: the person, their age group and their password together or not at all.
        await tx`reset role`;
        // Age group and status as the organisation sets them (ADR 0216); else the person is asked at the first sign-in.
        await setByOrganisation(
          tx,
          u!.id,
          { ageGroup: body.ageGroup ?? null, engagement: body.engagement ?? null },
          { actorId: req.user.sub, source: "organisation" },
        );
        // Signing in with the start password opens no session but leads to choosing an own one (POST /v1/auth/login).
        if (hash && u!.accountId) {
          await tx`update accounts set password_hash = ${hash}, password_changed_at = now(), password_change_required = true where id = ${u!.accountId} and tenant_id = ${tenantId}`;
        }
        return u!;
      });
      await identities.add(email, { tenantId, userId: user.id, cellId: directory.self.id });
      if (hash && user.accountId) {
        await revokeAccount(redis, user.accountId);
        return reply.status(201).send({ user: toUser(user), invitation: "none" satisfies InvitationOutcome });
      }
      const sent = await sendLink(mail, "invite", {
        tenantId,
        userId: user.id,
        locale: body.locale,
        inviter: req.user.name,
      });
      return reply
        .status(201)
        .send({ user: toUser(user), invitation: (sent ? "sent" : "failed") satisfies InvitationOutcome });
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, "user_exists", "a user with that email already exists");
      throw err;
    }
  });
}

/** A fresh invitation for a person who has not signed in yet. */
function registerReinvite(app: FastifyInstance, { sql, redis, config, mail }: IdentityRouteContext) {
  /** Sends a fresh invitation (the previous link stops working). */
  app.post("/v1/users/:id/invite", { preHandler: [app.authenticate, requirePermission("manageOrg")] }, async (req) => {
    const { id } = req.params as { id: string };
    const tenantId = req.user.tid;
    // An id that isn't one is nobody; a failing database is an error, not "user not found".
    if (!z.uuid().safeParse(id).success) throw new HttpError(404, "not_found", "user not found");
    const [u] = await withTenant(
      sql,
      { tenantId },
      (tx) => tx<UserRow[]>`select * from users where id = ${id}::uuid and erased_at is null`,
    );
    if (!u) throw new HttpError(404, "not_found", "user not found");
    // An invitation is a way in for someone who hasn't joined yet; for anyone else it would be a second
    // way into their account. The same rule as every change to a person.
    if (u.joinedAt || u.lastSignInAt)
      throw new HttpError(
        409,
        "already_joined",
        "this person has joined already: send them a link to reset their password instead",
      );
    if (!mayChangeRoles(req.user, u.roles, u.roles)) throw rolesNotYours();
    await reserveInvites({ sql, redis, config }, tenantId, 1);
    const sent = await sendLink(mail, "invite", { tenantId, userId: u.id, inviter: req.user.name });
    if (!sent)
      throw new HttpError(502, "mail_failed", "the invitation email could not be sent; check the mail server settings");
    await withTenant(sql, { tenantId }, (tx) =>
      audit(tx, { tenantId, actorId: req.user.sub, action: "user.invite_resent", target: `user:${u.id}` }),
    );
    return { invitation: "sent" };
  });
}
