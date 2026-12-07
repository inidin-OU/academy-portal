/**
 * What the company sign-in administration routes share, built once per registration: the services, the
 * administrators' route options, the platform switch, a connection row and its view, the sign-out and the lock-out
 * guard.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { SsoConnectionView } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound } from "../../errors.js";
import { requirePermission, revokeTokens } from "../../auth/plugin.js";
import { loadSettings } from "../../auth/platform.js";
import type { Config } from "../../config.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { CellDirectory } from "../../cells/directory.js";
import type { DomainDirectory } from "../../cells/domains.js";
import type { TxtResolver } from "../../services.js";
import { connectionView, type ConnectionRow } from "./repo.js";
import { ssoAddresses } from "./addresses.js";

/** The route parameter naming one sign-in connection. */
export const IdParams = z.object({ id: z.uuid() });

/** The services the company sign-in administration works with. */
export type SsoAdminDeps = {
  sql: Sql;
  redis: Redis;
  config: Config;
  keyring: Keyring;
  directory: CellDirectory;
  domains: DomainDirectory;
  dns: TxtResolver;
};

/**
 * The route options every administration route shares: signed in, allowed to manage the organisation, and an
 * administrator there by the database right now, so a token issued before a demotion no longer reaches these routes.
 */
function adminsOnly(app: FastifyInstance, sql: Sql) {
  return {
    preHandler: [
      app.authenticate,
      requirePermission("manageOrg"),
      async (req: FastifyRequest) => {
        const current = await withTenant(
          sql,
          { tenantId: req.user.tid },
          (tx) => tx`select id from users
      where id = ${req.user.sub} and erased_at is null and suspended_at is null and not external and roles && array['global_admin', 'org_admin']`,
        );
        if (!current.length) throw forbidden();
      },
    ],
  };
}

/** The lock-out guard below, on the owner connection `sql` and the test sign-ins kept in Redis. */
function lockOutGuard(sql: Sql, redis: Redis) {
  /**
   * "Company sign-in only" applies to administrators too (ADR 0432): one whose company account goes
   * can't sign in here any more, and an emergency way in goes through the platform's support. So it
   * switches on only while an administrator keeps a way in: an address outside the connection's
   * proven domains, a company identity already connected, or the acting administrator's own account
   * in the latest test. Otherwise the organisation would lock itself out.
   */
  async function assertAdministratorKeepsAWayIn(
    tx: Tx,
    tenantId: string,
    connectionId: string,
    actor: { sub: string },
    extraDomain: string | null = null,
  ) {
    const raw = await redis.get(`sso:test:${tenantId}:${connectionId}`);
    const tested = raw ? (JSON.parse(raw) as { ok?: boolean; email?: string }) : null;
    const testedEmail = tested?.ok && tested.email ? tested.email.toLowerCase() : null;
    // The owner connection: company identities (user_identities) belong to accounts, not to the
    // organisation's rows academy_app sees; the organisation is named here instead.
    void tx;
    const [kept] = await sql<{ n: number }[]>`
      select count(*)::int as n from users u
      where u.tenant_id = ${tenantId} and u.erased_at is null and u.suspended_at is null and not u.external
        and u.roles && array['global_admin', 'org_admin']::text[]
        and (
          split_part(lower(u.email), '@', 2) not in (select domain from sso_domains where connection_id = ${connectionId} and (verified_at is not null or domain = ${extraDomain}::text))
          or exists (select 1 from user_identities i where i.provider = 'sso' and i.connection_id = ${connectionId} and i.account_id = u.account_id)
          or (u.id = ${actor.sub} and lower(u.email) = ${testedEmail}::text)
        )`;
    if (!kept!.n)
      throw new HttpError(
        409,
        "no_administrator_left",
        "no administrator would keep a way in: sign in once with your own company account, or test the connection with it, before company sign-in only applies",
      );
  }
  return assertAdministratorKeepsAWayIn;
}

/**
 * Builds the context the administration route parts share. The administrators' route options are one object, so
 * every route runs the same three steps before its handler.
 */
export function adminContext(app: FastifyInstance, deps: SsoAdminDeps) {
  const { sql, redis, config } = deps;
  const admins = adminsOnly(app, sql);
  const addresses = ssoAddresses(config);
  const enabled = async () => (await loadSettings(sql, config.allowSignup)).orgSignIn;
  const requireEnabled = async () => {
    if (!(await enabled()))
      throw new HttpError(403, "org_sign_in_disabled", "company sign-in is switched off on this platform");
  };

  /**
   * "Company sign-in only" takes effect at once: members with an address in a proven domain,
   * administrators too since ADR 0432, are signed out and come back through the company sign-in.
   * The administrator who switched it on keeps the session they did it with.
   */
  const signOutStaff = async (tenantId: string, connectionId: string, keep: string | null = null) => {
    const people = await withTenant(
      sql,
      { tenantId },
      (tx) => tx<{ id: string }[]>`
      select id from users
      where erased_at is null and id is distinct from ${keep}::uuid
        and split_part(lower(email), '@', 2) in (select domain from sso_domains where connection_id = ${connectionId} and verified_at is not null)
    `,
    );
    for (const p of people) await revokeTokens(redis, p.id);
  };

  const view = async (tx: Tx, id: string): Promise<SsoConnectionView> => {
    const v = await connectionView(tx, id, addresses);
    if (!v) throw notFound("sign-in connection");
    return v;
  };
  const row = async (tx: Tx, id: string): Promise<ConnectionRow> => {
    const [c] = await tx<ConnectionRow[]>`select * from sso_connections where id = ${id} for update`;
    if (!c) throw notFound("sign-in connection");
    return c;
  };
  const assertAdministratorKeepsAWayIn = lockOutGuard(sql, redis);
  return {
    ...deps,
    admins,
    addresses,
    enabled,
    requireEnabled,
    signOutStaff,
    view,
    row,
    assertAdministratorKeepsAWayIn,
  };
}

/** The shared context each administration route part receives. */
export type SsoAdminContext = ReturnType<typeof adminContext>;
