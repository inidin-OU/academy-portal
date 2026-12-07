/** People of an organisation: how admins and teachers see them, and an admin's changes to local people. */
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import {
  SetPersonPasswordRequest,
  UpdatePersonRequest,
  type AgeGroup,
  type EngagementKind,
  type PersonSource,
  type PersonView,
} from "@academy/contracts";
import { younger } from "../../policy/learner.js";
import { isUniqueViolation, withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { mayChangeRoles, requirePermission, revokeAccount, rolesNotYours, type Claims } from "../../auth/plugin.js";
import { toUser, type UserRow } from "../../auth/session.js";
import { hashPassword, passwordProblem } from "../../auth/passwords.js";
import { sendLink, type MailDeps } from "../../auth/invitations.js";
import { renderMail } from "../../mail/templates.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import { audit } from "../../compliance/audit.js";
import { filterIdentity, flushHrIdentities } from "../../hr/identity.js";

const personStatus = (u: UserRow): PersonView["status"] =>
  u.erasedAt ? "erased" : u.suspendedAt ? "suspended" : u.lastSignInAt ? "active" : "invited";

interface Origin {
  id: string;
  hasPassword: boolean;
  passwordChangeRequired: boolean;
  /** The company sign-in of this organisation the account is connected to, if any. */
  ssoProvider: import("@academy/contracts").SsoProvider | null;
  ssoName: string | null;
  managedFields: import("@academy/contracts").HrIdentityField[];
  fieldSources: import("@academy/contracts").IdentityFieldSources;
  selfGroup: AgeGroup | null;
  orgGroup: AgeGroup | null;
  engagement: EngagementKind | null;
  restricted: boolean;
  profilingObjected: boolean;
  restrictionRequested: boolean;
}

/**
 * Where the organisation's people come from and what their sign-in looks like (owner connection:
 * accounts and company identities span organisations).
 */
async function origins(sql: Sql, tenantId: string): Promise<Map<string, Origin>> {
  const rows = await sql<Origin[]>`
    select u.id,
      coalesce(a.password_hash is not null, false) as has_password,
      coalesce(a.password_change_required, false) as password_change_required,
      c.provider as sso_provider, c.name as sso_name,
      case when not u.external and u.erased_at is null then coalesce(hr.identity_owned_fields,'{}') else '{}'::text[] end as managed_fields,
      u.identity_field_sources as field_sources,
      s.self_group, s.org_group, s.engagement,
      -- In this organisation: its exceptions and an announced lifting in effect count (ADR 0297).
      cardinality(person_restricted_purposes(u.id)) > 0 as restricted,
      person_profiling_off(u.id) as profiling_objected,
      exists (select 1 from person_rights r where r.account_id = u.account_id and r.restricted_at is not null) as restriction_requested
    from users u
    left join accounts a on a.id = u.account_id
    left join account_age_status s on s.account_id = u.account_id or (u.account_id is null and s.user_id = u.id)
    left join hr_connections hr on hr.tenant_id=u.tenant_id and hr.enabled and hr.confirmed_at is not null
    left join lateral (
      select c.provider, c.name from user_identities i join sso_connections c on c.id = i.connection_id
      where i.account_id = u.account_id and i.provider = 'sso' and c.tenant_id = u.tenant_id
      order by i.created_at limit 1
    ) c on true
    where u.tenant_id = ${tenantId}
  `;
  return new Map(rows.map((r) => [r.id, r]));
}

const sourceOf = (u: UserRow, o: Origin | undefined): PersonSource => o?.ssoProvider ?? (u.scimId ? "scim" : "local");

/** A person's sign-in as the people list shows it: the company sign-in's name, password state, managed fields. */
const signInFields = (o: Origin | undefined, source: PersonSource) => ({
  sourceName: source === "local" || source === "scim" ? null : (o?.ssoName ?? null),
  hasPassword: o?.hasPassword ?? false,
  passwordChangeRequired: o?.passwordChangeRequired ?? false,
  identityManagement: { managedFields: o?.managedFields ?? [], fieldSources: o?.fieldSources ?? {} },
});

/** A person's age group (the younger of their own and the organisation's), engagement and any conflict. */
const ageFields = (o: Origin | undefined) => ({
  ageGroup: younger(o?.selfGroup ?? null, o?.orgGroup ?? null),
  engagement: o?.engagement ?? null,
  ageConflict: !!o?.selfGroup && !!o?.orgGroup && o.selfGroup !== o.orgGroup,
});

/** The person's data protection rights in effect (ADR 0293). */
const rightsOf = (o: Origin | undefined) => ({
  restricted: o?.restricted ?? false,
  profilingObjected: o?.profilingObjected ?? false,
  restrictionRequested: o?.restrictionRequested ?? false,
});

/** The organisation's people as admins and teachers see them, with where each comes from. */
/**
 * `rights`: whether the person restricted processing or objected to profiling (ADR 0293), for the
 * organisation's administrators only.
 */
export async function personViews(
  sql: Sql,
  tenantId: string,
  rows: UserRow[],
  opts: { rights?: boolean } = {},
): Promise<PersonView[]> {
  const byId = await origins(sql, tenantId);
  return rows.map((u) => {
    const o = byId.get(u.id);
    const source = sourceOf(u, o);
    return {
      ...toUser(u),
      status: personStatus(u),
      external: u.external,
      lastSignInAt: u.lastSignInAt?.toISOString() ?? null,
      firstName: u.firstName,
      lastName: u.lastName,
      source,
      ...signInFields(o, source),
      ...ageFields(o),
      ...(opts.rights ? { rights: rightsOf(o) } : {}),
    };
  });
}

const IdParams = z.object({ id: z.uuid() });
const companyManaged = () =>
  new HttpError(409, "company_managed", "this person comes from the company's sign-in or directory; change them there");
/** Someone added by an LMS (LTI, cmi5): no account to change. */
const noAccount = () =>
  new HttpError(409, "no_sign_in", "this person comes from your learning platform and has no sign-in here");
const own = () => new HttpError(400, "own_account", "change your own details under My account");
/** Learners from the public catalog keep their platform account; the organisation only sees them. */
const externalLearner = () =>
  new HttpError(409, "external_learner", "this learner booked through your catalog and manages their own account");

/** What the route groups share: the server's parts and the helpers below, built once per registration. */
interface PeopleRouteContext extends MailDeps {
  redis: Redis;
  identities: IdentityDirectory;
  admins: { preHandler: FastifyInstance["authenticate"][] };
  mail: MailDeps;
  /** The person, with what the admin may change: refuses company-managed people (and the admin's own record). */
  local: (tenantId: string, admin: Claims, id: string) => Promise<UserRow>;
  /** Whether the account was used: signed in, or set up a second step. */
  used: (accountId: string) => Promise<boolean>;
  personSignedIn: (what: string) => HttpError;
}

/**
 * Admins manage the organisation's local people (Manage → People): name and email, a password
 * reset link, a start password. People from the company's sign-in or directory and learners
 * from the public catalog stay read-only. Each local person's account is the organisation's own
 * (ADR 0023), so name, email and password change with them.
 */
export async function peopleRoutes(
  app: FastifyInstance,
  { sql, redis, config, identities, mailer }: { sql: Sql; redis: Redis; identities: IdentityDirectory } & MailDeps,
) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  const mail: MailDeps = { sql, mailer, config };

  /** The person, with what the admin may change: refuses company-managed people (and the admin's own record). */
  async function local(tenantId: string, admin: Claims, id: string) {
    const [u] = await withTenant(
      sql,
      { tenantId },
      (tx) => tx<UserRow[]>`select * from users where id = ${id} and erased_at is null`,
    );
    if (!u) throw notFound("user");
    if (u.id === admin.sub) throw own();
    if (!mayChangeRoles(admin, u.roles, u.roles)) throw rolesNotYours();
    if (u.external) throw externalLearner();
    const o = (await origins(sql, tenantId)).get(u.id);
    if (sourceOf(u, o) !== "local") throw companyManaged();
    return u;
  }

  /** Whether the account was used: signed in, or set up a second step (then it holds the person's own things). */
  async function used(accountId: string): Promise<boolean> {
    const [row] = await sql`
      select 1 from accounts a where a.id = ${accountId}
        and (a.last_sign_in_at is not null or a.totp_enabled_at is not null or exists (select 1 from passkeys p where p.account_id = a.id))
    `;
    return !!row;
  }
  const personSignedIn = (what: string) =>
    new HttpError(409, "person_signed_in", `this person has signed in before: ${what}`);
  const ctx: PeopleRouteContext = { sql, redis, config, identities, mailer, admins, mail, local, used, personSignedIn };
  registerProfileChange(app, ctx);
  registerPasswordRoutes(app, ctx);
}

/** An administrator changes a local person's name and email. */
function registerProfileChange(
  app: FastifyInstance,
  { sql, redis, config, identities, mailer, admins, local, used, personSignedIn }: PeopleRouteContext,
) {
  app.patch("/v1/users/:id/profile", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdatePersonRequest, req.body);
    const tenantId = req.user.tid;
    const user = await local(tenantId, req.user, id);
    const email = body.email?.toLowerCase();
    const newEmail = email && email !== user.email ? email : undefined;
    if (newEmail && !user.accountId) throw noAccount();
    // Someone who has signed in keeps their own things behind the account (the companion's vault,
    // mentoring, notes): moving their address would let the administrator send themselves the reset
    // or invitation link and sign in as them (like the start password).
    // They change their address themselves under their account.
    if (newEmail && (await used(user.accountId!)))
      throw personSignedIn("they change their email address themselves under their account");
    // Taken among this organisation's own accounts.
    const [taken] = newEmail
      ? await sql`select 1 from accounts where email = ${newEmail} and tenant_id = ${tenantId}`
      : [];
    if (taken) throw new HttpError(409, "user_exists", "a user with that email already exists");
    const name = [body.firstName, body.lastName].join(" ").trim();
    try {
      await sql.begin(async (tx) => {
        await tx`select id from tenants where id=${tenantId} for update`;
        const [current] = await tx<
          UserRow[]
        >`select * from users where id=${id} and tenant_id=${tenantId} and not external and erased_at is null`;
        if (!current) throw notFound("user");
        await filterIdentity(
          tx,
          id,
          current,
          { firstName: body.firstName, lastName: body.lastName, ...(email ? { email } : {}) },
          "manual",
        );
        await tx`update users set first_name = ${body.firstName}, last_name = ${body.lastName}, name = ${name}, email = ${newEmail ?? current.email} where id = ${id}`;
        if (current.accountId)
          await tx`update accounts set name=${name}, email=${newEmail ?? current.email} where id=${current.accountId} and tenant_id=${tenantId}`;
        if (newEmail && current.accountId) {
          await tx`delete from auth_tokens where user_id=${id} or account_id=${current.accountId}`;
          await tx`insert into hr_identity_pending (tenant_id,user_id,account_id,revoke_before)
            values (${tenantId},${id},${current.accountId},floor(extract(epoch from clock_timestamp()))::bigint+1)
            on conflict(user_id) do update set revoke_before=excluded.revoke_before`;
        }
        await audit(tx, {
          tenantId,
          actorId: req.user.sub,
          action: "user.profile_changed",
          target: `user:${id}`,
          details: newEmail ? { name, from: user.email, to: newEmail } : { name },
        });
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, "user_exists", "a user with that email already exists");
      throw err;
    }
    if (newEmail) {
      await flushHrIdentities({ sql, redis, identities, config }, tenantId).catch((err) =>
        req.log.error({ err }, "Identity effects pending retry"),
      );
      // Both addresses hear of it: the old one in case the change wasn't wanted, the new one to sign in.
      const [org] = await sql<{ name: string; slug: string }[]>`select name, slug from tenants where id = ${tenantId}`;
      const vars = {
        name: name || newEmail,
        organisation: org?.name ?? "",
        link: `${config.webUrl}/login?org=${encodeURIComponent(org?.slug ?? "")}`,
        topic: newEmail,
        inviter: req.user.name,
      };
      await Promise.all(
        [user.email, newEmail].map((to) =>
          mailer
            .send(renderMail("email_changed", user.locale, to, vars))
            .catch((err) => req.log.warn({ err }, "email change notice failed")),
        ),
      );
    }
    const [fresh] = await withTenant(sql, { tenantId }, (tx) => tx<UserRow[]>`select * from users where id = ${id}`);
    return { user: (await personViews(sql, tenantId, [fresh!]))[0]! };
  });
}

/** A password reset link, or a start password for someone who never signed in. */
function registerPasswordRoutes(
  app: FastifyInstance,
  { sql, redis, admins, mail, local, used, personSignedIn }: PeopleRouteContext,
) {
  /** Emails the person a link to choose a new password (works for every local person). */
  app.post("/v1/users/:id/password-reset", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    const user = await local(tenantId, req.user, id);
    if (!user.accountId) throw noAccount();
    const sent = await sendLink(mail, "reset", { tenantId, userId: id });
    if (!sent) throw new HttpError(502, "mail_failed", "the email could not be sent; check the mail server settings");
    await withTenant(sql, { tenantId }, (tx) =>
      audit(tx, { tenantId, actorId: req.user.sub, action: "user.password_reset_sent", target: `user:${id}` }),
    );
    return { sent: true };
  });

  /**
   * Sets a start password for someone who never signed in. It opens no session: signing in with it
   * leads to choosing an own password (see POST /v1/auth/login). Someone who has signed in has
   * their own things behind the account (the companion's vault, mentoring, notes), so an
   * administrator sends them a reset link instead, which only the person reading the mail can use.
   */
  app.put("/v1/users/:id/password", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { password } = parseBody(SetPersonPasswordRequest, req.body);
    const tenantId = req.user.tid;
    const user = await local(tenantId, req.user, id);
    if (!user.accountId) throw noAccount();
    if (await used(user.accountId)) throw personSignedIn("send them a link to reset their password instead");
    const problem = passwordProblem(password, user.email);
    if (problem) throw new HttpError(400, problem, "choose a less guessable password");
    const hash = await hashPassword(password);
    await sql`update accounts set password_hash = ${hash}, password_changed_at = now(), password_change_required = true where id = ${user.accountId}`;
    await withTenant(sql, { tenantId }, (tx) =>
      audit(tx, { tenantId, actorId: req.user.sub, action: "user.password_set", target: `user:${id}` }),
    );
    await revokeAccount(redis, user.accountId);
    return { ok: true };
  });
}
