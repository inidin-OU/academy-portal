/** The knowledge access routes: groups and labels, trainers' scopes, and what a person can read. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  TrainerScopeRequest,
  UpdateKnowledgePrincipal,
  type KnowledgePersonAccess,
  type KnowledgePrincipalView,
  type KnowledgeTrainerScopeView,
} from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { refreshMappings, resolvePerson } from "../../knowledge/principals.js";
import type { DirectoryDeps } from "../teams/directory.js";
import { knowledgeEnabled } from "../mentor/access.js";

const IdParams = z.object({ id: z.uuid() });
const PrincipalQuery = z.object({ kind: z.enum(["group", "label", "everyone"]).optional() });

/** The administrators' route options: only with knowledge sources switched on. */
function accessAdmins(app: FastifyInstance, sql: Sql) {
  return {
    preHandler: [
      app.authenticate,
      requirePermission("manageOrg"),
      async (req: { user: { tid: string } }) => {
        if (!(await knowledgeEnabled(sql, req.user.tid)))
          throw new HttpError(409, "knowledge_disabled", "knowledge sources aren't switched on for your organisation");
      },
    ],
  };
}

/** What the parts of the access routes share: the services, the database and the route options, built once. */
type AccessContext = {
  deps: Parameters<typeof knowledgeAccessRoutes>[1];
  sql: Sql;
  admins: ReturnType<typeof accessAdmins>;
};

/**
 * Access areas (ADR 0020): the groups and labels the sources name, which labels restrict reading,
 * which teams stand for groups the portal can't place itself, what each trainer may see beyond
 * their own permissions, and what a person sees.
 */
export async function knowledgeAccessRoutes(
  app: FastifyInstance,
  deps: DirectoryDeps & { log: { warn(o: unknown, m?: string): void; error(o: unknown, m?: string): void } },
) {
  const { sql } = deps;
  const ctx: AccessContext = { deps, sql, admins: accessAdmins(app, sql) };
  registerPrincipals(app, ctx);
  registerTrainerScopes(app, ctx);
}

/** The groups and labels the sources name: the list, restricting and team mapping, reading groups again. */
function registerPrincipals(app: FastifyInstance, { sql, admins }: AccessContext) {
  app.get("/v1/admin/knowledge/principals", admins, async (req): Promise<{ principals: KnowledgePrincipalView[] }> => {
    const { kind } = PrincipalQuery.parse(req.query ?? {});
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const rows = await tx<
        (Omit<KnowledgePrincipalView, "teams"> & { teams: KnowledgePrincipalView["teams"] | null })[]
      >`
        select p.id, p.kind, p.system, p.external_id, p.display_name as name, p.access_relevant,
          (select count(distinct a.document_id)::int from knowledge_document_access a join knowledge_documents d on d.id = a.document_id
           where a.principal_id = p.id and d.status = 'ready') as documents,
          (select json_agg(json_build_object('id', t.id, 'name', t.name) order by t.name)
           from knowledge_principal_teams pt join teams t on t.id = pt.team_id where pt.principal_id = p.id) as teams
        from knowledge_principals p
        where p.kind ${kind ? tx`= ${kind}` : tx`in ('group', 'label', 'everyone')`}
        order by p.kind, lower(coalesce(p.display_name, p.external_id))
        limit 2000
      `;
      return { principals: rows.map((r) => ({ ...r, teams: r.teams ?? [] })) };
    });
  });

  /** A label restricts reading (or not); a group or label stands for teams. Members are updated at once. */
  app.patch("/v1/admin/knowledge/principals/:id", admins, async (req): Promise<{ ok: true }> => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateKnowledgePrincipal, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    await withTenant(sql, { tenantId }, async (tx) => {
      const [p] = await tx<{ kind: string }[]>`select kind from knowledge_principals where id = ${id}`;
      if (!p) throw notFound("principal");
      if (body.accessRelevant !== undefined) {
        if (p.kind !== "label") throw new HttpError(400, "not_a_label", "only labels can restrict reading");
        await tx`update knowledge_principals set access_relevant = ${body.accessRelevant}, updated_at = now() where id = ${id}`;
      }
      if (body.teamIds) {
        if (p.kind === "everyone") throw new HttpError(400, "everyone", "everyone needs no teams");
        const teams = body.teamIds.length ? await tx`select id from teams where id = any(${body.teamIds}::uuid[])` : [];
        if (teams.length !== body.teamIds.length)
          throw new HttpError(400, "unknown_team", "choose teams of your organisation");
        await tx`delete from knowledge_principal_teams where principal_id = ${id}`;
        if (body.teamIds.length) {
          await tx`insert into knowledge_principal_teams ${tx(
            body.teamIds.map((teamId) => ({ tenant_id: tenantId, principal_id: id, team_id: teamId })),
            "tenant_id",
            "principal_id",
            "team_id",
          )}`;
        }
        await refreshMappings(tx, tenantId);
      }
      await audit(tx, {
        tenantId,
        actorId,
        action: "knowledge.principal_updated",
        target: `knowledge_principal:${id}`,
        details: body,
      });
    });
    return { ok: true };
  });

  /** Everyone's groups are read again from the directories (within minutes). */
  app.post("/v1/admin/knowledge/principals/refresh", admins, async (req): Promise<{ queued: number }> =>
    withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const queued = await tx`update users set knowledge_principals_at = null where erased_at is null returning id`;
      return { queued: queued.length };
    }),
  );
}

/** What each trainer may see beyond their own permissions, and what a person sees. */
function registerTrainerScopes(app: FastifyInstance, { deps, sql, admins }: AccessContext) {
  app.get("/v1/admin/knowledge/trainers", admins, async (req): Promise<{ trainers: KnowledgeTrainerScopeView[] }> =>
    withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const rows = await tx<
        (Omit<KnowledgeTrainerScopeView, "principals" | "all"> & {
          all: boolean | null;
          principals: KnowledgeTrainerScopeView["principals"] | null;
        })[]
      >`
        select u.id as user_id, u.name, u.email, s.all_knowledge as all,
          (select json_agg(json_build_object('id', p.id, 'kind', p.kind, 'system', p.system, 'name', coalesce(p.display_name, p.external_id)) order by p.display_name)
           from knowledge_trainer_scope_items i join knowledge_principals p on p.id = i.principal_id where i.user_id = u.id) as principals
        from users u left join knowledge_trainer_scopes s on s.user_id = u.id
        where u.erased_at is null and roles_can(u.roles, 'teach') and not roles_can(u.roles, 'manageOrg')
        order by lower(u.name)
      `;
      return { trainers: rows.map((r) => ({ ...r, all: r.all ?? false, principals: r.principals ?? [] })) };
    }),
  );

  /** A trainer sees all knowledge, or what their own permissions and the given groups and labels open. */
  app.put("/v1/admin/knowledge/trainers/:id/scope", admins, async (req): Promise<{ ok: true }> => {
    const { id } = IdParams.parse(req.params);
    const body = TrainerScopeRequest.parse(req.body ?? {});
    const { tid: tenantId, sub: actorId } = req.user;
    await withTenant(sql, { tenantId }, async (tx) => {
      const [u] = await tx`select 1 from users where id = ${id} and erased_at is null and roles_can(roles, 'teach')`;
      if (!u) throw notFound("trainer");
      const found = body.principalIds.length
        ? await tx`select id from knowledge_principals where id = any(${body.principalIds}::uuid[]) and kind in ('group', 'label')`
        : [];
      if (found.length !== body.principalIds.length)
        throw new HttpError(400, "unknown_principal", "choose groups and labels the sources name");
      await tx`
        insert into knowledge_trainer_scopes (tenant_id, user_id, all_knowledge, updated_by) values (${tenantId}, ${id}, ${body.all}, ${actorId})
        on conflict (user_id) do update set all_knowledge = excluded.all_knowledge, updated_by = excluded.updated_by, updated_at = now()
      `;
      await tx`delete from knowledge_trainer_scope_items where user_id = ${id}`;
      if (body.principalIds.length) {
        await tx`insert into knowledge_trainer_scope_items ${tx(
          body.principalIds.map((p) => ({ tenant_id: tenantId, user_id: id, principal_id: p })),
          "tenant_id",
          "user_id",
          "principal_id",
        )}`;
      }
      await audit(tx, {
        tenantId,
        actorId,
        action: "knowledge.trainer_scope_set",
        target: `user:${id}`,
        details: body,
      });
    });
    return { ok: true };
  });

  /** What a person sees of the knowledge, and why; `resolve` reads their groups again first. */
  app.get("/v1/admin/knowledge/people/:id/access", admins, async (req): Promise<KnowledgePersonAccess> => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    if ((req.query as { resolve?: string }).resolve === "1") await resolvePerson(deps, tenantId, id);
    return withTenant(sql, { tenantId }, async (tx) => {
      const [u] = await tx<
        { resolvedAt: Date | null }[]
      >`select knowledge_principals_at as resolved_at from users where id = ${id}`;
      if (!u) throw notFound("person");
      const principals = await tx<KnowledgePersonAccess["principals"]>`
        select pp.kind, pp.system, pp.external_id, pp.via, p.display_name as name
        from knowledge_person_principals pp
        left join knowledge_principals p on p.kind = pp.kind and p.system = pp.system and p.external_id = pp.external_id
        where pp.user_id = ${id} order by pp.via, pp.kind, pp.system
      `;
      const [counts] = await tx<{ documents: number; asTrainer: number; total: number }[]>`
        select count(*) filter (where knowledge_person_can_read(d.id, ${id}))::int as documents,
          count(*) filter (where knowledge_trainer_can_read(d.id, ${id}))::int as as_trainer,
          count(*)::int as total
        from knowledge_documents d where d.status = 'ready'
      `;
      return { resolvedAt: u.resolvedAt?.toISOString() ?? null, principals, ...counts! };
    });
  });
}
