/**
 * SCIM Groups: each becomes a team whose members, role and training rounds follow the directory. Its own part
 * because a team's membership changes carry roles and sessions with them.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Role } from "@academy/contracts";
import { isUniqueViolation, withTenant, type Tx } from "../../db/client.js";
import { mayChangeRoles, revokeTokens } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { grantRole, reconcile, withdrawRole } from "../teams/records.js";
import type { ScimContext } from "./context.js";
import { eqFilter, GROUP, IdParams, LIST, ScimError, send, type PatchOp } from "./shared.js";

interface TeamRow {
  id: string;
  name: string;
  externalId: string | null;
  grantsRole: Role | null;
  createdAt: Date;
}

/** One membership change of a team: who joins, who leaves ("all": everyone not joining). */
interface MemberChange {
  req: FastifyRequest;
  tenantId: string;
  team: TeamRow;
  addAll: string[];
  removeAll: string[] | "all";
}

async function groupJson(base: string, tx: Tx, t: TeamRow, withMembers = true) {
  const members = withMembers
    ? await tx<
        { userId: string; name: string }[]
      >`select m.user_id, u.name from team_members m join users u on u.id = m.user_id where m.team_id = ${t.id} order by u.name`
    : [];
  return {
    schemas: [GROUP],
    id: t.id,
    displayName: t.name,
    ...(t.externalId ? { externalId: t.externalId } : {}),
    ...(withMembers
      ? { members: members.map((m) => ({ value: m.userId, display: m.name, $ref: `${base}/Users/${m.userId}` })) }
      : {}),
    meta: {
      resourceType: "Group",
      created: t.createdAt.toISOString(),
      lastModified: t.createdAt.toISOString(),
      location: `${base}/Groups/${t.id}`,
    },
  };
}

const groupIn = async (tx: Tx, id: string): Promise<TeamRow> => {
  const [t] = await tx<
    TeamRow[]
  >`select id, name, external_id, grants_role, created_at from teams where id = ${id} and source = 'scim'`;
  if (!t) throw new ScimError(404, "group not found");
  return t;
};

/**
 * Adds and removes members (people of this organisation), with the team's role and the training rounds that follow.
 * A team that gives a role leaves people with the role global administrator, accounting or HR as they are unless a
 * global administrator made the token, as for Users: their roles and sessions are not the directory's.
 */
async function changeMembers(
  { issuers }: ScimContext,
  tx: Tx,
  { req, tenantId, team: t, addAll, removeAll }: MemberChange,
): Promise<string[]> {
  const changed: string[] = [];
  const current = (await tx<{ userId: string }[]>`select user_id from team_members where team_id = ${t.id}`).map(
    (m) => m.userId,
  );
  const named = [...new Set([...addAll, ...current, ...(removeAll === "all" ? [] : removeAll)])].filter((v) =>
    /^[0-9a-f-]{36}$/i.test(v),
  );
  const kept = new Set(
    t.grantsRole && named.length
      ? (await tx<{ id: string; roles: Role[] }[]>`select id, roles from users where id in ${tx(named)}`)
          .filter((u) => !mayChangeRoles(issuers.get(req), u.roles, u.roles))
          .map((u) => u.id)
      : [],
  );
  const add = addAll.filter((id) => !kept.has(id));
  const remove = removeAll === "all" ? "all" : removeAll.filter((id) => !kept.has(id));
  const leaving = (
    remove === "all" ? current.filter((id) => !addAll.includes(id)) : remove.filter((id) => current.includes(id))
  ).filter((id) => !kept.has(id));
  for (const id of leaving) {
    await tx`delete from team_members where team_id = ${t.id} and user_id = ${id}`;
    if (await withdrawRole(tx, t.id, id, { via: "scim" })) changed.push(id);
  }
  const valid = add.length
    ? (
        await tx<
          { id: string }[]
        >`select id from users where id in ${tx(add.filter((v) => /^[0-9a-f-]{36}$/i.test(v)))} and erased_at is null and not external`
      ).map((u) => u.id)
    : [];
  for (const id of valid) {
    if (current.includes(id) && !leaving.includes(id)) continue;
    await tx`insert into team_members (tenant_id, team_id, user_id, source) values (${tenantId}, ${t.id}, ${id}, 'sync') on conflict do nothing`;
    if (
      t.grantsRole &&
      (await grantRole(tx, { tenantId, teamId: t.id, role: t.grantsRole, userId: id }, { via: "scim" }))
    )
      changed.push(id);
  }
  await reconcile(tx, tenantId, { teamId: t.id });
  for (const id of leaving) await reconcile(tx, tenantId, { userId: id });
  return changed;
}

const memberIds = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((m) => String((m as { value?: unknown }).value ?? "")).filter(Boolean) : [];

/** GET /scim/v2/Groups (with the `eq` filter, members left out on request) and GET /scim/v2/Groups/:id. */
export function registerGroupReads(app: FastifyInstance, { sql, base, handle }: ScimContext) {
  app.get(
    "/scim/v2/Groups",
    handle(async (tenantId, req, reply) => {
      const q = req.query as { filter?: string; startIndex?: string; count?: string; excludedAttributes?: string };
      const f = eqFilter(q.filter);
      const start = Math.max(1, Number(q.startIndex) || 1);
      const count = Math.min(200, Math.max(0, Number(q.count) || 100));
      return withTenant(sql, { tenantId }, async (tx) => {
        const where = !f
          ? tx``
          : f.attr === "displayname"
            ? tx`and name = ${f.value}`
            : f.attr === "externalid"
              ? tx`and external_id = ${f.value}`
              : null;
        if (where === null) throw new ScimError(400, `filtering by ${f!.attr} is not supported`, "invalidFilter");
        const all = await tx<
          TeamRow[]
        >`select id, name, external_id, grants_role, created_at from teams where source = 'scim' ${where} order by created_at`;
        const page = all.slice(start - 1, start - 1 + count);
        const members = !/members/i.test(q.excludedAttributes ?? "");
        const resources = [];
        for (const t of page) resources.push(await groupJson(base, tx, t, members));
        return send(reply, 200, {
          schemas: [LIST],
          totalResults: all.length,
          startIndex: start,
          itemsPerPage: page.length,
          Resources: resources,
        });
      });
    }),
  );

  app.get(
    "/scim/v2/Groups/:id",
    handle(async (tenantId, req, reply) => {
      const { id } = IdParams.parse(req.params);
      return withTenant(sql, { tenantId }, async (tx) =>
        send(reply, 200, await groupJson(base, tx, await groupIn(tx, id))),
      );
    }),
  );
}

/** POST /scim/v2/Groups and PUT /scim/v2/Groups/:id: a whole team with its members. */
export function registerGroupWrites(app: FastifyInstance, ctx: ScimContext) {
  const { sql, redis, base, handle } = ctx;
  app.post(
    "/scim/v2/Groups",
    handle(async (tenantId, req, reply) => {
      const b = (req.body ?? {}) as { displayName?: string; externalId?: string; members?: unknown };
      const name = b.displayName?.trim();
      if (!name) throw new ScimError(400, "displayName is required", "invalidValue");
      let changed: string[] = [];
      try {
        const out = await withTenant(sql, { tenantId }, async (tx) => {
          const [t] = await tx<TeamRow[]>`
          insert into teams (tenant_id, name, source, external_id) values (${tenantId}, ${name}, 'scim', ${b.externalId ?? null})
          returning id, name, external_id, grants_role, created_at
        `;
          await audit(tx, {
            tenantId,
            actorId: null,
            action: "team.created",
            target: `team:${t!.id}`,
            details: { via: "scim" },
          });
          changed = await changeMembers(ctx, tx, {
            req,
            tenantId,
            team: t!,
            addAll: memberIds(b.members),
            removeAll: [],
          });
          return groupJson(base, tx, t!);
        });
        for (const id of changed) await revokeTokens(redis, id);
        return send(reply.header("location", `${base}/Groups/${out.id}`), 201, out);
      } catch (err) {
        if (isUniqueViolation(err)) throw new ScimError(409, "a team with this name already exists", "uniqueness");
        throw err;
      }
    }),
  );

  app.put(
    "/scim/v2/Groups/:id",
    handle(async (tenantId, req, reply) => {
      const { id } = IdParams.parse(req.params);
      const b = (req.body ?? {}) as { displayName?: string; externalId?: string; members?: unknown };
      let changed: string[] = [];
      const out = await withTenant(sql, { tenantId }, async (tx) => {
        const t = await groupIn(tx, id);
        await tx`update teams set name = ${b.displayName?.trim() || t.name}, external_id = ${b.externalId ?? t.externalId} where id = ${id}`;
        changed = await changeMembers(ctx, tx, {
          req,
          tenantId,
          team: t,
          addAll: memberIds(b.members),
          removeAll: "all",
        });
        return groupJson(base, tx, await groupIn(tx, id));
      });
      for (const u of changed) await revokeTokens(redis, u);
      return send(reply, 200, out);
    }),
  );
}

/** PATCH and DELETE /scim/v2/Groups/:id: a team's name, external id or single members, or the team gone. */
export function registerGroupChanges(app: FastifyInstance, ctx: ScimContext) {
  const { sql, redis, handle } = ctx;
  app.patch(
    "/scim/v2/Groups/:id",
    handle(async (tenantId, req, reply) => {
      const { id } = IdParams.parse(req.params);
      const ops = ((req.body as { Operations?: PatchOp[] })?.Operations ?? []) as PatchOp[];
      let changed: string[] = [];
      await withTenant(sql, { tenantId }, async (tx) => {
        const t = await groupIn(tx, id);
        for (const op of ops) {
          const kind = op.op.toLowerCase();
          const path = (op.path ?? "").toLowerCase();
          // `members[value eq "<id>"]` addresses one member.
          const one = /^members\[value eq "([^"]+)"\]$/i.exec(op.path ?? "")?.[1];
          if (
            path === "displayname" ||
            (!op.path && op.value && typeof op.value === "object" && "displayName" in op.value)
          ) {
            const value = path === "displayname" ? op.value : (op.value as { displayName: unknown }).displayName;
            await tx`update teams set name = ${String(value)} where id = ${id}`;
          } else if (path === "externalid") {
            await tx`update teams set external_id = ${op.value === null ? null : String(op.value)} where id = ${id}`;
          } else if (path === "members" || one) {
            const ids = one ? [one] : memberIds(op.value);
            if (kind === "add")
              changed.push(...(await changeMembers(ctx, tx, { req, tenantId, team: t, addAll: ids, removeAll: [] })));
            else if (kind === "remove")
              changed.push(
                ...(await changeMembers(ctx, tx, {
                  req,
                  tenantId,
                  team: t,
                  addAll: [],
                  removeAll: ids.length ? ids : "all",
                })),
              );
            else if (kind === "replace")
              changed.push(
                ...(await changeMembers(ctx, tx, { req, tenantId, team: t, addAll: ids, removeAll: "all" })),
              );
          }
        }
      });
      for (const u of changed) await revokeTokens(redis, u);
      return reply.status(204).send();
    }),
  );

  /** The group is gone: its members leave; the team stays (as a manual one) when it has training records. */
  app.delete(
    "/scim/v2/Groups/:id",
    handle(async (tenantId, req, reply) => {
      const { id } = IdParams.parse(req.params);
      let changed: string[] = [];
      await withTenant(sql, { tenantId }, async (tx) => {
        const t = await groupIn(tx, id);
        changed = await changeMembers(ctx, tx, { req, tenantId, team: t, addAll: [], removeAll: "all" });
        const [kept] =
          await tx`select 1 from training_records r join training_requirements q on q.id = r.requirement_id where q.team_id = ${id} limit 1`;
        if (kept) await tx`update teams set source = 'manual', external_id = null where id = ${id}`;
        else await tx`delete from teams where id = ${id}`;
        await audit(tx, {
          tenantId,
          actorId: null,
          action: "team.removed",
          target: `team:${id}`,
          details: { via: "scim", kept: !!kept },
        });
      });
      for (const u of changed) await revokeTokens(redis, u);
      return reply.status(204).send();
    }),
  );
}
