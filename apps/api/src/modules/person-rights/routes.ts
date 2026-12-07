/** The person's rights in My account → Data (GDPR Art. 7, 18, 19, 21) and the review of a restriction. */
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import {
  CONSENT_KINDS,
  LiftRestrictionRequest,
  RestrictionExceptionRequest,
  SetConsentRequest,
  SetProfilingObjectionRequest,
  SetRestrictionRequest,
  type ControllerRestrictionView,
  type MyRightsView,
  type Role,
} from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { withTenant } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { accountIdOf } from "../../auth/accounts.js";
import { limit } from "../../auth/ratelimit.js";
import { platformAudit } from "../../auth/platform.js";
import { requirePermission, type Claims } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { consentsOfAccount, requireOwnSession, setConsent, type ConsentMembership } from "../../compliance/consents.js";
import { noticeMembers, noticesOf, notifyRecipients, recipientsOf } from "../../compliance/recipients.js";
import { rightsOfAccount } from "../../policy/person-rights.js";
import {
  announceLift,
  cancelLift,
  controllerView,
  endException,
  grantException,
  myRestriction,
  setOwnRestriction,
} from "../../compliance/restriction.js";
import type { Mailer } from "../../mail/mailer.js";
import type { Config } from "../../config.js";
import type { ObjectStore } from "../../storage/store.js";

const KindParams = z.object({ kind: z.enum(CONSENT_KINDS) });
const PersonParams = z.object({ id: z.uuid() });
const ExceptionParams = z.object({ id: z.uuid(), exceptionId: z.uuid() });

/**
 * The rights of the person (ADR 0293), in My account → Data, signed in only: restrict the
 * processing of my data (Art. 18 GDPR) or lift it, object to profiling (Art. 21) or withdraw the
 * objection, give or withdraw my consents (Art. 7), and see who received my data and whom we told
 * of a change (Art. 19). Only the person themself changes any of it, in their own session: no
 * administrator, no access token, nobody acting for them. People without an account write through
 * the website's contact form or by email; the team checks against the registered address.
 *
 * The controller reviews a restriction (ADR 0297): an organisation's administrators for their
 * members and learners, under Manage → People (`/v1/admin/people/:id/restriction…`), the platform
 * for its own accounts through the console (platform jobs). They record exceptions under Art. 18(2)
 * and announce a lifting, which the person hears of first (Art. 18(3)); they never set or widen it.
 */
export async function personRightsRoutes(
  app: FastifyInstance,
  deps: { sql: Sql; redis: Redis; mailer: Mailer; config: Config; store: ObjectStore },
) {
  const { sql, redis } = deps;
  const signedIn = { preHandler: [app.authenticateAccount] };
  const notices = { sql, mailer: deps.mailer, config: deps.config, log: app.log };
  const ctx: OwnRightsContext = { deps, sql, redis, signedIn, notices, ...ownRightsHelpers(sql) };
  registerRestrictionOfMine(app, ctx);
  registerProfilingAndConsents(app, ctx);
  registerRestrictionReview(app, deps);
}

/** The services the rights routes use. */
type PersonRightsDeps = Parameters<typeof personRightsRoutes>[1];

/** What the routes of a person's own rights share: built once per registration. */
interface OwnRightsContext extends ReturnType<typeof ownRightsHelpers> {
  deps: PersonRightsDeps;
  sql: Sql;
  redis: Redis;
  signedIn: { preHandler: FastifyInstance["authenticateAccount"][] };
  notices: { sql: Sql; mailer: Mailer; config: Config; log: FastifyInstance["log"] };
}

/** The person's account, their rights as shown, and the audit entry of a change in every organisation. */
function ownRightsHelpers(sql: Sql) {
  async function accountOf(user: Claims): Promise<string> {
    const accountId = await accountIdOf(sql, user);
    if (!accountId)
      throw new HttpError(
        409,
        "no_account",
        "this sign-in is managed by your learning platform; ask it, or write to us",
      );
    return accountId;
  }

  async function view(accountId: string): Promise<MyRightsView> {
    const r = await rightsOfAccount(sql, accountId);
    return {
      restriction: await myRestriction(sql, accountId),
      profilingObjected: r?.profilingObjectedAt ? { since: r.profilingObjectedAt.toISOString() } : null,
      ...(await consentsOfAccount(sql, accountId)),
      recipients: await recipientsOf(sql, accountId),
      notices: await noticesOf(sql, accountId),
    };
  }

  /** Writes the change into each organisation's audit log, as the person (their membership). */
  async function auditAll(accountId: string, action: string, details: Record<string, unknown> = {}) {
    for (const m of await noticeMembers(sql, accountId)) {
      await withTenant(sql, { tenantId: m.tenantId }, (tx) =>
        audit(tx, { tenantId: m.tenantId, actorId: m.userId, action, target: `user:${m.userId}`, details }),
      );
    }
    await platformAudit(sql, { actorId: accountId, action, target: `account:${accountId}`, details });
  }
  return { accountOf, view, auditAll };
}

/** My rights as shown, and restricting the processing of my data or lifting it (Art. 18). */
function registerRestrictionOfMine(app: FastifyInstance, ctx: OwnRightsContext) {
  const { sql, redis, signedIn, notices, accountOf, view, auditAll } = ctx;
  app.get("/v1/me/rights", signedIn, async (req): Promise<MyRightsView> => view(await accountOf(req.user)));

  app.put("/v1/me/rights/restriction", signedIn, async (req): Promise<MyRightsView> => {
    requireOwnSession(req.user);
    const body = parseBody(SetRestrictionRequest, req.body);
    const accountId = await accountOf(req.user);
    await limit(redis, `person-rights:${accountId}`, 12, 24 * 3600);
    const change = await setOwnRestriction(sql, accountId, body);
    if (change) {
      const r = await rightsOfAccount(sql, accountId);
      await auditAll(
        accountId,
        `person.${change}`,
        change === "restriction_lifted" ? {} : { ground: body.ground, purposes: r?.restrictionPurposes ?? [] },
      );
      const [a] = await sql<
        { name: string; email: string; platform: boolean }[]
      >`select name, email, tenant_id is null as platform from accounts where id = ${accountId}`;
      // A change of what it covers is a new request to review: the controllers hear of it as a restriction.
      await notifyRecipients(notices, {
        accountId,
        name: a?.name || a?.email || req.user.name,
        change: change === "restriction_lifted" ? "restriction_lifted" : "restricted",
        members: await noticeMembers(sql, accountId),
        ground: body.ground,
        purposes: r?.restrictionPurposes ?? undefined,
        platformAccount: a?.platform ?? false,
      });
    }
    return view(accountId);
  });
}

/** Objecting to profiling or withdrawing the objection (Art. 21), and giving or withdrawing my consents (Art. 7). */
function registerProfilingAndConsents(app: FastifyInstance, ctx: OwnRightsContext) {
  const { deps, sql, redis, signedIn, accountOf, view, auditAll } = ctx;
  app.put("/v1/me/rights/profiling", signedIn, async (req): Promise<MyRightsView> => {
    requireOwnSession(req.user);
    const { objected } = parseBody(SetProfilingObjectionRequest, req.body);
    const accountId = await accountOf(req.user);
    await limit(redis, `person-rights:${accountId}`, 12, 24 * 3600);
    const changed = await sql.begin(async (tx) => {
      const [before] = await tx<
        { at: Date | null }[]
      >`select profiling_objected_at as at from person_rights where account_id = ${accountId} for update`;
      const was = !!before?.at;
      if (was === objected) return false;
      await tx`
        insert into person_rights (account_id, profiling_objected_at) values (${accountId}, ${objected ? new Date() : null})
        on conflict (account_id) do update set profiling_objected_at = excluded.profiling_objected_at, updated_at = now()`;
      await tx`insert into person_rights_events (account_id, kind) values (${accountId}, ${objected ? "profiling_objected" : "profiling_resumed"})`;
      // The objection leaves no ground for the estimates of this person's learning: they are erased
      // in all memberships (Art. 17(1)(c), ADR 0301). Quiz attempts and progress stay (course work).
      if (objected) {
        await tx`delete from mastery_evidence where user_id in (select id from users where account_id = ${accountId})`;
        await tx`delete from mastery where user_id in (select id from users where account_id = ${accountId})`;
      }
      return true;
    });
    if (changed) await auditAll(accountId, objected ? "person.profiling_objected" : "person.profiling_resumed");
    return view(accountId);
  });

  /** Gives or withdraws one of my consents, for the session's membership or another of mine. */
  app.put("/v1/me/consents/:kind", signedIn, async (req): Promise<MyRightsView> => {
    requireOwnSession(req.user);
    const { kind } = KindParams.parse(req.params);
    const body = parseBody(SetConsentRequest, req.body);
    const accountId = await accountOf(req.user);
    const membershipId = body.membershipId ?? (req.user.kind === "account" ? null : req.user.sub);
    if (!membershipId) throw new HttpError(400, "membership_required", "say which organisation the consent is for");
    const [m] = await sql<{ tenantId: string; userId: string; roles: Role[] }[]>`
      select tenant_id, id as user_id, roles from users where id = ${membershipId} and account_id = ${accountId} and erased_at is null`;
    if (!m) throw notFound("membership");
    await setConsent(deps, m satisfies ConsentMembership, kind, body.given, {
      version: body.version,
      locale: body.locale,
      via: "account",
    });
    return view(accountId);
  });
}

/** The organisation's review of a restriction (ADR 0297): exceptions under Art. 18(2) and announced liftings. */
function registerRestrictionReview(app: FastifyInstance, deps: PersonRightsDeps) {
  const { sql } = deps;
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  const decisions = { sql, mailer: deps.mailer, webUrl: deps.config.webUrl };

  /** The account behind one of this organisation's memberships; decisions are a person's act, never a token's. */
  async function memberOf(user: Claims, id: string, writing: boolean): Promise<{ accountId: string; userId: string }> {
    if (writing && (user.via || user.ro))
      throw new HttpError(
        403,
        "decision_needs_person",
        "an administrator decides this signed in; an access token can't",
      );
    const [m] = await sql<
      { accountId: string | null }[]
    >`select account_id from users where id = ${id} and tenant_id = ${user.tid} and erased_at is null`;
    if (!m) throw notFound("person");
    if (!m.accountId)
      throw new HttpError(
        409,
        "no_account",
        "this person comes from your learning platform and can't restrict anything here",
      );
    return { accountId: m.accountId, userId: id };
  }

  async function logged(user: Claims, target: string, action: string, details: Record<string, unknown>) {
    await withTenant(sql, { tenantId: user.tid }, (tx) =>
      audit(tx, { tenantId: user.tid, actorId: user.sub, action, target: `user:${target}`, details }),
    );
  }

  app.get("/v1/admin/people/:id/restriction", admins, async (req): Promise<ControllerRestrictionView> => {
    const { id } = PersonParams.parse(req.params);
    const m = await memberOf(req.user, id, false);
    return controllerView(sql, m.accountId, req.user.tid);
  });

  /** An exception under Art. 18(2) for one purpose, with its basis and reason; the person is told. */
  app.post("/v1/admin/people/:id/restriction/exceptions", admins, async (req, reply) => {
    const { id } = PersonParams.parse(req.params);
    const body = parseBody(RestrictionExceptionRequest, req.body);
    const m = await memberOf(req.user, id, true);
    const exceptionId = await grantException(decisions, {
      accountId: m.accountId,
      tenantId: req.user.tid,
      ...body,
      by: { userId: req.user.sub },
    });
    await logged(req.user, id, "person.restriction_exception_granted", {
      exceptionId,
      purpose: body.purpose,
      basis: body.basis,
      reason: body.reason,
    });
    return reply.status(201).send(await controllerView(sql, m.accountId, req.user.tid));
  });

  app.delete(
    "/v1/admin/people/:id/restriction/exceptions/:exceptionId",
    admins,
    async (req): Promise<ControllerRestrictionView> => {
      const { id, exceptionId } = ExceptionParams.parse(req.params);
      const m = await memberOf(req.user, id, true);
      await endException(sql, {
        accountId: m.accountId,
        tenantId: req.user.tid,
        exceptionId,
        by: { userId: req.user.sub },
      });
      await logged(req.user, id, "person.restriction_exception_ended", { exceptionId });
      return controllerView(sql, m.accountId, req.user.tid);
    },
  );

  /** Lifting the restriction in this organisation: the person is emailed first, it counts after the notice period (Art. 18(3)). */
  app.post("/v1/admin/people/:id/restriction/lift", admins, async (req): Promise<ControllerRestrictionView> => {
    const { id } = PersonParams.parse(req.params);
    const { reason } = parseBody(LiftRestrictionRequest, req.body);
    const m = await memberOf(req.user, id, true);
    const lift = await announceLift(decisions, {
      accountId: m.accountId,
      tenantId: req.user.tid,
      reason,
      by: { userId: req.user.sub },
    });
    await logged(req.user, id, "person.restriction_lift_announced", {
      liftId: lift.id,
      effectiveAt: lift.effectiveAt,
      reason,
    });
    return controllerView(sql, m.accountId, req.user.tid);
  });

  app.delete("/v1/admin/people/:id/restriction/lift", admins, async (req): Promise<ControllerRestrictionView> => {
    const { id } = PersonParams.parse(req.params);
    const m = await memberOf(req.user, id, true);
    await cancelLift(sql, { accountId: m.accountId, tenantId: req.user.tid, by: { userId: req.user.sub } });
    await logged(req.user, id, "person.restriction_lift_cancelled", {});
    return controllerView(sql, m.accountId, req.user.tid);
  });
}
