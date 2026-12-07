/**
 * SCIM Users: each becomes a membership of the organisation with a verified account; deactivating or deleting one
 * suspends it. Its own part because Users and Groups follow different records.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { UpdateEmploymentRequest } from "@academy/contracts";
import { isUniqueViolation, withTenant, type Tx } from "../../db/client.js";
import { mayChangeRoles } from "../../auth/plugin.js";
import type { UserRow } from "../../auth/session.js";
import { domainOf } from "../../auth/sso.js";
import { appendEvent } from "../../events/outbox.js";
import { audit } from "../../compliance/audit.js";
import { updateEmployment } from "../teams/management.js";
import { applySessions, setMembershipActive } from "../identity/membership.js";
import { filterIdentity, splitName } from "../../hr/identity.js";
import { applyEmploymentAttribute, employmentFromScim, ENTERPRISE_USER } from "./employment.js";
import type { ScimContext } from "./context.js";
import { eqFilter, IdParams, LIST, ScimError, send, USER, type PatchOp, type ScimUserBody } from "./shared.js";

type UserChange = { name?: string; externalId?: string | null; active?: boolean };

const userJson = (
  base: string,
  u: UserRow & {
    jobTitle?: string | null;
    department?: string | null;
    employeeNumber?: string | null;
    managerId?: string | null;
  },
) => ({
  schemas: [USER, ENTERPRISE_USER],
  ...(u.jobTitle ? { title: u.jobTitle } : {}),
  [ENTERPRISE_USER]: {
    ...(u.department ? { department: u.department } : {}),
    ...(u.employeeNumber ? { employeeNumber: u.employeeNumber } : {}),
    ...(u.managerId ? { manager: { value: u.managerId, $ref: `${base}/Users/${u.managerId}` } } : {}),
  },
  id: u.id,
  ...(u.scimId ? { externalId: u.scimId } : {}),
  userName: u.email,
  displayName: u.name,
  name: { givenName: u.firstName, familyName: u.lastName, formatted: u.name },
  emails: [{ value: u.email, type: "work", primary: true }],
  active: !u.suspendedAt,
  meta: {
    resourceType: "User",
    created: u.createdAt.toISOString(),
    lastModified: u.createdAt.toISOString(),
    location: `${base}/Users/${u.id}`,
  },
});

const userIn = async (tx: Tx, id: string): Promise<UserRow> => {
  const [u] = await tx<
    UserRow[]
  >`select * from users where id = ${id} and erased_at is null and not external and email not like '%.invalid'`;
  if (!u) throw new ScimError(404, "user not found");
  return u;
};

const nameOf = (b: ScimUserBody, fallback: string) =>
  b.displayName?.trim() ||
  b.name?.formatted?.trim() ||
  [b.name?.givenName, b.name?.familyName].filter(Boolean).join(" ").trim() ||
  fallback;

/** PUT and PATCH both end here: the changed attributes of a user. */
async function updateUser(
  { sql, redis, issuers }: ScimContext,
  req: FastifyRequest,
  {
    tenantId,
    id,
    change,
    employment = {},
  }: { tenantId: string; id: string; change: UserChange; employment?: UpdateEmploymentRequest },
) {
  let changed: "suspended" | "reactivated" | null = null;
  const user = await withTenant(sql, { tenantId }, async (tx) => {
    // Match the employment writer's lock order before touching any membership row.
    await tx`select id from tenants where id = ${tenantId} for update`;
    await tx`select set_config('app.identity_source','scim',true)`;
    const u = await userIn(tx, id);
    if (!mayChangeRoles(issuers.get(req), u.roles, u.roles)) {
      throw new ScimError(
        403,
        "this person holds the role global administrator, accounting or HR: only a token a global administrator made changes them",
      );
    }
    if (change.name !== undefined || change.externalId !== undefined) {
      const names = change.name === undefined ? {} : await filterIdentity(tx, id, u, splitName(change.name), "scim");
      const display = [names.firstName ?? u.firstName, names.lastName ?? u.lastName].join(" ").trim();
      await tx`
          update users set first_name=${names.firstName ?? u.firstName},last_name=${names.lastName ?? u.lastName},
            name = ${display}, scim_id = ${change.externalId !== undefined ? change.externalId : u.scimId} where id = ${id}
        `;
    }
    await updateEmployment(
      tx,
      { tenantId, actorId: null, userId: id },
      UpdateEmploymentRequest.parse(employment),
      "scim",
    );
    if (change.active !== undefined)
      changed = await setMembershipActive(
        tx,
        { tenantId, userId: null, details: { via: "scim" } },
        u.id,
        change.active,
      );
    return userIn(tx, id);
  });
  await applySessions(redis, id, changed);
  return user;
}

/** GET /scim/v2/Users (with the `eq` filter) and GET /scim/v2/Users/:id. */
export function registerUserReads(app: FastifyInstance, { sql, base, handle }: ScimContext) {
  app.get(
    "/scim/v2/Users",
    handle(async (tenantId, req, reply) => {
      const q = req.query as { filter?: string; startIndex?: string; count?: string };
      const f = eqFilter(q.filter);
      const start = Math.max(1, Number(q.startIndex) || 1);
      const count = Math.min(200, Math.max(0, Number(q.count) || 100));
      return withTenant(sql, { tenantId }, async (tx) => {
        const where = !f
          ? tx``
          : f.attr === "username" || f.attr === "emails.value"
            ? tx`and email = ${f.value.toLowerCase()}`
            : f.attr === "externalid"
              ? tx`and scim_id = ${f.value}`
              : f.attr === "id"
                ? tx`and id::text = ${f.value}`
                : null;
        if (where === null) throw new ScimError(400, `filtering by ${f!.attr} is not supported`, "invalidFilter");
        const [{ total }] =
          (await tx`select count(*)::int as total from users where erased_at is null and not external and email not like '%.invalid' ${where}`) as unknown as [
            { total: number },
          ];
        const rows = await tx<UserRow[]>`
        select * from users where erased_at is null and not external and email not like '%.invalid' ${where}
        order by created_at offset ${start - 1} limit ${count}
      `;
        return send(reply, 200, {
          schemas: [LIST],
          totalResults: total,
          startIndex: start,
          itemsPerPage: rows.length,
          Resources: rows.map((u) => userJson(base, u)),
        });
      });
    }),
  );

  app.get(
    "/scim/v2/Users/:id",
    handle(async (tenantId, req, reply) => {
      const { id } = IdParams.parse(req.params);
      return send(reply, 200, userJson(base, await withTenant(sql, { tenantId }, (tx) => userIn(tx, id))));
    }),
  );
}

/** POST /scim/v2/Users: a member of the organisation, only for an address in one of its proven domains. */
export function registerUserCreate(app: FastifyInstance, { sql, identities, cellId, base, handle }: ScimContext) {
  app.post(
    "/scim/v2/Users",
    handle(async (tenantId, req, reply) => {
      const b = (req.body ?? {}) as ScimUserBody;
      const email = (b.userName ?? b.emails?.find((e) => e.primary)?.value ?? b.emails?.[0]?.value ?? "")
        .trim()
        .toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
        throw new ScimError(400, "userName must be an email address", "invalidValue");
      const [proven] =
        await sql`select 1 from sso_domains where tenant_id = ${tenantId} and domain = ${domainOf(email)} and verified_at is not null limit 1`;
      if (!proven)
        throw new ScimError(400, `${domainOf(email)} is not a proven domain of this organisation`, "invalidValue");
      const name = nameOf(b, email);
      // The company vouches for the address: a verified account of this organisation (as with company sign-in).
      const [account] = await sql<
        { id: string }[]
      >`select link_org_account(${tenantId}, ${email}, ${name}, null) as id`;
      await sql`update accounts set email_verified_at = now() where id = ${account!.id} and email_verified_at is null`;
      try {
        const user = await withTenant(sql, { tenantId }, async (tx) => {
          const [u] = await tx<UserRow[]>`
          insert into users (tenant_id, email, name, roles, account_id, scim_id, suspended_at)
          values (${tenantId}, ${email}, ${name}, '{student}', ${account!.id}, ${b.externalId ?? null}, ${b.active === false ? new Date() : null})
          returning *
        `;
          await appendEvent(
            tx,
            tenantId,
            "user.created",
            { userId: u!.id, email, roles: ["student"] },
            `users/${u!.id}`,
          );
          await audit(tx, {
            tenantId,
            actorId: null,
            action: "user.provisioned",
            target: `user:${u!.id}`,
            details: { via: "scim" },
          });
          await updateEmployment(tx, { tenantId, actorId: null, userId: u!.id }, employmentFromScim(b), "scim");
          return userIn(tx, u!.id);
        });
        await identities.add(email, { tenantId, userId: user.id, cellId });
        return send(reply.header("location", `${base}/Users/${user.id}`), 201, userJson(base, user));
      } catch (err) {
        if (isUniqueViolation(err)) throw new ScimError(409, "a user with this userName already exists", "uniqueness");
        throw err;
      }
    }),
  );
}

/** PUT, PATCH and DELETE /scim/v2/Users/:id; all go through updateUser. */
export function registerUserUpdates(app: FastifyInstance, ctx: ScimContext) {
  const { base, handle } = ctx;
  app.put(
    "/scim/v2/Users/:id",
    handle(async (tenantId, req, reply) => {
      const { id } = IdParams.parse(req.params);
      const b = (req.body ?? {}) as ScimUserBody;
      const user = await updateUser(ctx, req, {
        tenantId,
        id,
        change: { name: nameOf(b, ""), externalId: b.externalId ?? null, active: b.active ?? true },
        employment: employmentFromScim(b, true),
      });
      return send(reply, 200, userJson(base, user));
    }),
  );

  app.patch(
    "/scim/v2/Users/:id",
    handle(async (tenantId, req, reply) => {
      const { id } = IdParams.parse(req.params);
      const ops = ((req.body as { Operations?: PatchOp[] })?.Operations ?? []) as PatchOp[];
      const change: UserChange = {};
      const employment: UpdateEmploymentRequest = {};
      const names: { given?: string; family?: string } = {};
      const apply = (path: string, value: unknown) => {
        if (applyEmploymentAttribute(employment, path, value)) return;
        const p = path.toLowerCase();
        if (p === "active") change.active = value === true || value === "True" || value === "true";
        else if (p === "displayname" || p === "name.formatted") change.name = String(value ?? "");
        else if (p === "name.givenname") names.given = String(value ?? "");
        else if (p === "name.familyname") names.family = String(value ?? "");
        else if (p === "externalid") change.externalId = value === null ? null : String(value);
        // Unsupported core attributes retain their existing behaviour.
      };
      for (const op of ops) {
        if (op.op.toLowerCase() === "remove") {
          if (!op.path) throw new ScimError(400, "remove requires a path", "noTarget");
          applyEmploymentAttribute(employment, op.path, null);
          continue;
        }
        if (!["add", "replace"].includes(op.op.toLowerCase())) continue;
        if (op.path) apply(op.path, op.value);
        else if (op.value && typeof op.value === "object") for (const [k, v] of Object.entries(op.value)) apply(k, v);
      }
      if (change.name === undefined && (names.given || names.family))
        change.name = [names.given, names.family].filter(Boolean).join(" ");
      return send(reply, 200, userJson(base, await updateUser(ctx, req, { tenantId, id, change, employment })));
    }),
  );

  /** Deleting a user suspends the membership; erasing it stays the administrators' decision. */
  app.delete(
    "/scim/v2/Users/:id",
    handle(async (tenantId, req, reply) => {
      const { id } = IdParams.parse(req.params);
      await updateUser(ctx, req, { tenantId, id, change: { active: false } });
      return reply.status(204).send();
    }),
  );
}
