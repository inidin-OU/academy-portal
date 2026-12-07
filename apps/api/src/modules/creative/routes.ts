/** Creative Space routes: the area's access and switch, spaces, class rooms and their members. */
import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { z } from "zod";
import {
  can,
  CreateClassRoom,
  CreateCreativeSpace,
  CreativeScope,
  InviteCreativeMember,
  UpdateCreativeSpace,
  UpdateCreativeMember,
  type CreativeAccess,
  type CreativeCanvasEntry,
  type CreativeMember,
  type CreativeSpace,
} from "@academy/contracts";
import { platformAudit } from "../../auth/platform.js";
import { twoFactorRequired } from "../../auth/plugin.js";
import type { Config } from "../../config.js";
import type { Sql, Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";
import {
  creativeActor,
  creativeEvent,
  creativeScope,
  requireCreativeMember,
  withCreative,
  type CreativeActor,
} from "./access.js";
import { assertCreativeRoomFits } from "../../billing/plans.js";

const Id = z.object({ id: z.uuid() });
const MemberId = z.object({ id: z.uuid(), memberId: z.uuid() });
const ScopeQuery = z.object({ scope: CreativeScope });
type SpaceRow = Omit<CreativeSpace, "createdAt" | "updatedAt"> & { createdAt: Date; updatedAt: Date };
const spaceJson = (s: SpaceRow): CreativeSpace => ({
  ...s,
  createdAt: s.createdAt.toISOString(),
  updatedAt: s.updatedAt.toISOString(),
});

/** What the Creative Space route parts share: built once per registration in creativeRoutes. */
type SpaceRoutes = {
  app: FastifyInstance;
  sql: Sql;
  authed: ReturnType<typeof authedOptions>;
  access: (actor: CreativeActor, scope: CreativeScope) => Promise<CreativeAccess>;
  manager: (req: FastifyRequest, actor: CreativeActor, scope: CreativeScope) => Promise<void>;
  enabled: (actor: CreativeActor, scope: CreativeScope) => Promise<CreativeAccess>;
  spaces: (tx: Tx, actor: CreativeActor, scope?: CreativeScope, id?: string) => Promise<CreativeSpace[]>;
};

/** Signed-in accounts only, and nothing of a space is cached on the way. */
const authedOptions = (app: FastifyInstance) => ({
  preHandler: [
    app.authenticateAccount,
    async (_req: FastifyRequest, reply: FastifyReply) => {
      reply.header("Cache-Control", "private, no-store");
    },
  ],
});

/** Registers the Creative Space routes; the parts below share the helpers built here. */
export async function creativeRoutes(app: FastifyInstance, { sql }: { sql: Sql; config: Config }) {
  const authed = authedOptions(app);

  async function access(actor: CreativeActor, scope: CreativeScope): Promise<CreativeAccess> {
    const context = creativeScope(actor, scope);
    const [settings] = await sql<
      { enabled: boolean }[]
    >`select enabled from creative_settings where scope_key = ${context.key}`;
    // The platform's Creative Space (its switch and trainers) is the console's (ADR 0450); an organisation's its administrators'.
    const canManage = scope === "organisation" && can(actor, "manageOrg");
    // A platform trainer the console named, with a second step (ADR 0450).
    const [trainer] =
      scope === "platform" ? await sql`select 1 where creative_platform_trainer(${actor.accountId}::uuid)` : [];
    return {
      scope,
      enabled: settings?.enabled ?? false,
      canManage,
      canTeach: scope === "platform" ? !!trainer : !actor.external && can(actor, "teach"),
      canParticipate: true,
      scopes: [
        ...(!actor.accountTenantId ? ["platform" as const] : []),
        ...(actor.tenantId ? ["organisation" as const] : []),
      ],
    };
  }
  async function manager(req: FastifyRequest, actor: CreativeActor, scope: CreativeScope) {
    if (!(await access(actor, scope)).canManage) throw forbidden();
    if (await app.adminPaused({ ...req.user, roles: actor.roles })) throw twoFactorRequired();
  }
  async function enabled(actor: CreativeActor, scope: CreativeScope) {
    const a = await access(actor, scope);
    if (!a.enabled) throw new HttpError(403, "creative_disabled", "Creative Space has not been enabled for this area");
    return a;
  }
  async function spaces(tx: Tx, actor: CreativeActor, scope?: CreativeScope, id?: string) {
    const rows = await tx<SpaceRow[]>`
      select s.id, s.scope, s.tenant_id, s.kind, s.title, s.description, s.status, s.default_work_mode, s.assistant,
        k.class_id, (select name from classes c where c.id = k.class_id) as class_name,
        m.role as my_role, m.status as membership_status,
        (select count(*)::int from creative_members other where other.space_id = s.id and other.status = 'active') as member_count,
        s.created_at, s.updated_at
      from creative_spaces s join creative_members m on m.space_id = s.id
        cross join lateral (select creative_space_class(s.id) as class_id) k
      where (case when s.scope = 'platform' then m.account_id = ${actor.accountId} else m.user_id = ${actor.userId} end)
        and m.status in ('active', 'invited') and (${scope ?? null}::text is null or s.scope = ${scope ?? null})
        and (${id ?? null}::uuid is null or s.id = ${id ?? null})
      order by s.updated_at desc, s.id
      limit 200
    `;
    return rows.map(spaceJson);
  }
  const ctx: SpaceRoutes = { app, sql, authed, access, manager, enabled, spaces };
  registerAccessRoutes(ctx);
  registerSpaceCreateRoutes(ctx);
  registerSpaceRoutes(ctx);
  registerMemberRoutes(ctx);
}

/** The area's access and switch, one's spaces and the canvases of one's class rooms. */
function registerAccessRoutes({ app, sql, authed, access, manager, enabled, spaces }: SpaceRoutes) {
  app.get("/v1/creative/access", authed, async (req) =>
    access(await creativeActor(sql, req.user), ScopeQuery.parse(req.query).scope),
  );
  app.put("/v1/creative/settings", authed, async (req) => {
    const body = parseBody(z.object({ scope: CreativeScope, enabled: z.boolean() }), req.body);
    const actor = await creativeActor(sql, req.user);
    await manager(req, actor, body.scope);
    const context = creativeScope(actor, body.scope);
    await sql`insert into creative_settings (scope_key, tenant_id, enabled) values (${context.key}, ${context.tenantId}, ${body.enabled})
      on conflict (scope_key) do update set enabled = excluded.enabled, updated_at = now()`;
    await platformAudit(sql, {
      actorId: actor.accountId,
      action: "creative.settings",
      target: context.key,
      details: { enabled: body.enabled },
    });
    return access(actor, body.scope);
  });

  app.get("/v1/creative/spaces", authed, async (req) => {
    const actor = await creativeActor(sql, req.user);
    const { scope } = ScopeQuery.parse(req.query);
    await enabled(actor, scope);
    return withCreative(sql, actor, async (tx) => ({ spaces: await spaces(tx, actor, scope) }));
  });
  /**
   * The canvases of all one's class rooms (ADR 0099): one's own, each class's, and one's groups'
   * (a trainer: all groups). Canvases come about when a room is first opened, so a new room may
   * not have one here yet.
   */
  app.get("/v1/creative/canvases", authed, async (req): Promise<{ canvases: CreativeCanvasEntry[] }> => {
    const actor = await creativeActor(sql, req.user);
    const { scope } = ScopeQuery.parse(req.query);
    await enabled(actor, scope);
    return withCreative(sql, actor, async (tx) => {
      const rows = await tx<(Omit<CreativeCanvasEntry, "updatedAt"> & { updatedAt: Date })[]>`
        select a.id, a.space_id, s.title as space_title, a.canvas_role as role, g.name as group_name, p.title as project_title,
          b.title as board_title, b.kind as board_kind, a.updated_at
        from creative_artifacts a join creative_spaces s on s.id = a.space_id
        left join creative_project_groups g on g.id = a.canvas_group_id left join creative_projects p on p.id = g.project_id
        left join creative_boards b on b.id = a.board_id
        where s.scope = ${scope} and s.kind = 'class' and s.status = 'active' and a.canvas_role is not null and not a.archived
          and (b.id is null or not b.archived)
          and (a.canvas_role = 'class'
            or (a.canvas_role = 'person' and a.owner_id = creative_current_member_id(a.space_id))
            or (a.canvas_role = 'group' and (creative_manages_space(a.space_id) or exists (select 1 from creative_project_group_members m
              where m.group_id = a.canvas_group_id and m.member_id = creative_current_member_id(a.space_id)))))
        order by s.title, a.space_id, a.board_id nulls first, a.canvas_role desc, g.name limit 1000`;
      return { canvases: rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() })) };
    });
  });
}

/** Creating a space, and opening the room of a class. */
function registerSpaceCreateRoutes({ app, sql, authed, enabled, spaces }: SpaceRoutes) {
  app.post("/v1/creative/spaces", authed, async (req, reply) => {
    const body = parseBody(CreateCreativeSpace, req.body);
    const actor = await creativeActor(sql, req.user);
    const a = await enabled(actor, body.scope);
    if (["individual", "class"].includes(body.kind) && !a.canTeach) throw forbidden();
    const context = creativeScope(actor, body.scope);
    // The plan's Creative rooms (ADR 0098); personal spaces don't count.
    if (context.tenantId && body.kind !== "personal") await assertCreativeRoomFits(sql, context.tenantId);
    const space = await withCreative(sql, actor, async (tx) => {
      // Serialize the per-person quota, including concurrent creates.
      await tx`select pg_advisory_xact_lock(hashtextextended(${`creative:create:${context.principalId}`}, 0))`;
      const [quota] = await tx<
        { count: number }[]
      >`select count(*)::int as count from creative_spaces where created_by = ${context.principalId}`;
      if (quota!.count >= 100) throw new HttpError(409, "creative_limit", "at most 100 spaces per creator");
      const [s] = await tx<
        { id: string }[]
      >`insert into creative_spaces(scope, tenant_id, kind, title, description, created_by)
        values (${body.scope}, ${context.tenantId}, ${body.kind}, ${body.title}, ${body.description}, ${context.principalId}) returning id`;
      await tx`insert into creative_members(space_id, account_id, user_id, role, status)
        values (${s!.id}, ${body.scope === "platform" ? actor.accountId : null}, ${body.scope === "organisation" ? actor.userId : null}, 'owner', 'active')`;
      await creativeEvent(tx, actor, { id: s!.id, scope: body.scope }, "space.created");
      return (await spaces(tx, actor, undefined, s!.id))[0]!;
    });
    return reply.status(201).send({ space });
  });
  /**
   * Opens the room of a class (ADR 0084): one per class, made by one of its teachers, who owns it.
   * Everyone in the class is a member at once and stays one as long as they are in the class.
   */
  app.post("/v1/creative/classes/:id/space", authed, async (req, reply) => {
    const body = parseBody(CreateClassRoom, req.body ?? {});
    const actor = await creativeActor(sql, req.user);
    const { id: classId } = Id.parse(req.params);
    const a = await enabled(actor, "organisation");
    if (!a.canTeach) throw forbidden();
    if (actor.tenantId) await assertCreativeRoomFits(sql, actor.tenantId);
    const space = await withCreative(sql, actor, async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${`creative:class:${classId}`}, 0))`;
      const [klass] = await tx<{ name: string; existing: string | null }[]>`
        select name, class_creative_space(id) as existing from classes where id = ${classId} and archived_at is null`;
      if (!klass) throw notFound("class");
      if (klass.existing) throw new HttpError(409, "creative_class_room", "this class already has a room");
      const [s] = await tx<
        { id: string }[]
      >`insert into creative_spaces(scope, tenant_id, kind, title, description, created_by, default_work_mode)
        values ('organisation', ${actor.tenantId}, 'class', ${body.title ?? klass.name}, ${body.description}, ${actor.userId}, ${body.defaultWorkMode}) returning id`;
      await tx`insert into creative_members(space_id, user_id, role, status) values (${s!.id}, ${actor.userId}, 'owner', 'active')`;
      const [allowed] = await tx<{ ok: boolean }[]>`select creative_can_link_class(${s!.id}, ${classId}) as ok`;
      if (!allowed?.ok) throw forbidden();
      await tx`insert into creative_class_links(space_id, class_id, linked_by) values (${s!.id}, ${classId}, ${actor.userId})`;
      await tx`select creative_sync_class(${s!.id})`;
      await creativeEvent(tx, actor, { id: s!.id, scope: "organisation" }, "space.created");
      return (await spaces(tx, actor, undefined, s!.id))[0]!;
    });
    return reply.status(201).send({ space });
  });
}

/** One space: reading it, changing it and accepting its invitation. */
function registerSpaceRoutes({ app, sql, authed, spaces }: SpaceRoutes) {
  app.get("/v1/creative/spaces/:id", authed, async (req) => {
    const actor = await creativeActor(sql, req.user);
    const { id } = Id.parse(req.params);
    return withCreative(sql, actor, async (tx) => {
      const [space] = await spaces(tx, actor, undefined, id);
      if (!space) throw notFound("creative space");
      const members =
        space.membershipStatus === "active"
          ? await tx<CreativeMember[]>`
        select m.id, creative_member_name(m.id) as name, m.role, m.status, m.source,
          (coalesce(m.account_id = ${actor.accountId}, false) or coalesce(m.user_id = ${actor.userId}, false)) as me
        from creative_members m where space_id = ${id} and status <> 'revoked' order by created_at
      `
          : [];
      return { space, members };
    });
  });
  app.patch("/v1/creative/spaces/:id", authed, async (req) => {
    const body = parseBody(UpdateCreativeSpace, req.body);
    const actor = await creativeActor(sql, req.user);
    const { id } = Id.parse(req.params);
    return withCreative(sql, actor, async (tx) => {
      const space = await requireCreativeMember(tx, id, true);
      await tx`update creative_spaces set title = coalesce(${body.title ?? null}, title), description = coalesce(${body.description ?? null}, description),
        status = coalesce(${body.status ?? null}, status), default_work_mode = coalesce(${body.defaultWorkMode ?? null}, default_work_mode),
        assistant = coalesce(${body.assistant ?? null}, assistant),
        updated_at = now() where id = ${id}`;
      // Reopening a class room brings in whoever joined the class meanwhile.
      if (body.status === "active") await tx`select creative_sync_class(${id})`;
      await creativeEvent(tx, actor, space, "space.updated");
      return { space: (await spaces(tx, actor, undefined, id))[0]! };
    });
  });
  app.post("/v1/creative/spaces/:id/accept", authed, async (req) => {
    const actor = await creativeActor(sql, req.user);
    const { id } = Id.parse(req.params);
    return withCreative(sql, actor, async (tx) => {
      const [result] = await tx<{ accepted: boolean }[]>`select creative_accept_invitation(${id}) as accepted`;
      if (!result?.accepted) throw notFound("active invitation");
      const space = await requireCreativeMember(tx, id);
      await creativeEvent(tx, actor, space, "member.accepted");
      return { space: (await spaces(tx, actor, undefined, id))[0]! };
    });
  });
}

/** Inviting members and changing or removing them. */
function registerMemberRoutes({ app, sql, authed }: SpaceRoutes) {
  app.post("/v1/creative/spaces/:id/members", authed, async (req, reply) => {
    const body = parseBody(InviteCreativeMember, req.body);
    const actor = await creativeActor(sql, req.user);
    const { id } = Id.parse(req.params);
    // Membership is checked before exact-email identity lookup. No cross-scope directory search.
    const space = await withCreative(sql, actor, (tx) => requireCreativeMember(tx, id, true, true));
    const target =
      space.scope === "platform"
        ? await sql<{ id: string; trainer: boolean }[]>`select a.id, creative_platform_trainer(a.id) as trainer
        from accounts a where a.email = ${body.email} and a.tenant_id is null`
        : await sql<
            { id: string; trainer: boolean }[]
          >`select id, ('trainer' = any(roles) and not external) as trainer from users
        where tenant_id = ${space.tenantId} and email = ${body.email} and erased_at is null and suspended_at is null`;
    const person = target[0];
    if (!person) throw notFound("participant in this area");
    if (body.role === "trainer" && !person.trainer)
      throw new HttpError(409, "creative_trainer_required", "this person is not a designated trainer in this area");
    await withCreative(sql, actor, async (tx) => {
      await requireCreativeMember(tx, id, true, true);
      await tx`select id from creative_spaces where id = ${id} for update`;
      const [quota] = await tx<
        { count: number }[]
      >`select count(*)::int as count from creative_members where space_id = ${id} and status <> 'revoked'`;
      if (quota!.count >= 200) throw new HttpError(409, "creative_limit", "at most 200 members per space");
      const [existing] = await tx<
        { id: string; role: string; status: string }[]
      >`select id, role, status from creative_members where space_id = ${id}
        and (account_id = ${space.scope === "platform" ? person.id : null} or user_id = ${space.scope === "organisation" ? person.id : null})`;
      if (existing && existing.status !== "revoked")
        throw new HttpError(409, "creative_already_member", "this participant is already a member or invited");
      if (existing)
        await tx`update creative_members set role = ${body.role}, status = 'invited', source = 'manual', source_class_id = null, updated_at = now() where id = ${existing.id}`;
      else
        await tx`insert into creative_members(space_id, account_id, user_id, role)
        values (${id}, ${space.scope === "platform" ? person.id : null}, ${space.scope === "organisation" ? person.id : null}, ${body.role})`;
      await creativeEvent(tx, actor, space, "member.invited", person.id);
    });
    return reply.status(201).send({ invited: true });
  });
  app.patch("/v1/creative/spaces/:id/members/:memberId", authed, async (req) => {
    const body = parseBody(UpdateCreativeMember, req.body);
    const actor = await creativeActor(sql, req.user);
    const { id, memberId } = MemberId.parse(req.params);
    await withCreative(sql, actor, async (tx) => {
      const space = await requireCreativeMember(tx, id, true, true);
      const [m] = await tx<
        { id: string; role: string; source: string }[]
      >`select id, role, source from creative_members where id = ${memberId} and space_id = ${id}`;
      if (!m) throw notFound("member");
      if (m.role === "owner") throw new HttpError(409, "creative_owner", "the owner cannot be removed or demoted");
      // The class decides who is in its room (ADR 0084): a removal here would be undone by the next sync.
      if (m.source === "class")
        throw new HttpError(409, "creative_class_managed", "people from the class are managed in the class");
      if (body.active === true)
        throw new HttpError(400, "creative_invitation_required", "invite the participant again; they must accept");
      await creativeEvent(tx, actor, space, "member.updated", memberId);
      try {
        await tx`update creative_members set role = ${body.role}, status = case when ${body.active === false} then 'revoked' else status end,
          updated_at = now() where id = ${memberId} and space_id = ${id}`;
      } catch (err) {
        if ((err as { code?: string }).code === "AC003")
          throw new HttpError(409, "creative_trainer_required", "this person is not a designated trainer in this area");
        throw err;
      }
    });
    return { ok: true };
  });
}
