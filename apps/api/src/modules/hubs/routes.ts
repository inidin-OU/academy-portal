/** Hubs: shared spaces of an organisation with members and collaborative documents. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  AddHubMemberRequest,
  CreateCollabDocRequest,
  CreateHubRequest,
  RunCodeRequest,
  topics,
  type CollabDoc,
  type HubDetail,
  type HubMember,
  type HubRole,
  type HubSummary,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, forbidden, notFound, parseBody } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { can, type Claims } from "../../auth/plugin.js";
import type { Config } from "../../config.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import type { Sandbox } from "../../labs/sandbox.js";
import type { CollabServer } from "../../collab/server.js";
import { toLabRun } from "../../labs/runner.js";
import { enqueueRun, labGate } from "../labs/routes.js";
import * as catalog from "../catalog/repo.js";
import { canEdit, catalogLearner, hubRole } from "./access.js";
import { audit } from "../../compliance/audit.js";
import { trashInOrganisation } from "../../trash/trash.js";
import { ignorePublishFailure } from "../../logging/ignored.js";

const IdParams = z.object({ id: z.uuid() });
const MemberParams = z.object({ id: z.uuid(), userId: z.uuid() });
const UpdateDocRequest = z.object({ title: z.string().min(1).max(200) });

interface HubRow {
  id: string;
  name: string;
  description: string;
  courseId: string | null;
  myRole: HubRole | null;
  memberCount: number;
  updatedAt: Date;
}

interface DocRow {
  id: string;
  hubId: string;
  kind: CollabDoc["kind"];
  title: string;
  language: CollabDoc["language"];
  createdBy: string;
  updatedAt: Date;
}

const toSummary = (h: HubRow, role: HubRole | null): HubSummary => ({
  id: h.id,
  name: h.name,
  description: h.description,
  courseId: h.courseId,
  myRole: role,
  memberCount: h.memberCount,
  updatedAt: h.updatedAt.toISOString(),
});

const toDoc = (d: DocRow): CollabDoc => ({
  id: d.id,
  hubId: d.hubId,
  kind: d.kind,
  title: d.title,
  language: d.language,
  createdBy: d.createdBy,
  updatedAt: d.updatedAt.toISOString(),
});

const HUB_SELECT = (tx: Tx, userId: string) => tx`
  select h.id, h.name, h.description, h.course_id, h.updated_at,
         (select role from hub_members where hub_id = h.id and user_id = ${userId}) as my_role,
         (select count(*)::int from hub_members where hub_id = h.id) as member_count
  from hubs h
`;

/** The person's role in a hub, which must allow what they need; a hub they are not in looks like none. */
async function access(tx: Tx, user: Claims, hubId: string, need: "view" | "edit" | "own") {
  const role = await hubRole(tx, user, hubId);
  if (!role) throw notFound("hub");
  if (need === "edit" && !canEdit(role)) throw forbidden();
  if (need === "own" && role !== "owner") throw forbidden();
  return role;
}

/** A document and the person's role in its hub, which must allow what they need. */
async function docAccess(tx: Tx, user: Claims, docId: string, need: "view" | "edit" | "own") {
  const [doc] = await tx<
    DocRow[]
  >`select id, hub_id, kind, title, language, created_by, updated_at from collab_docs where id = ${docId}`;
  if (!doc) throw notFound("document");
  const role = await hubRole(tx, user, doc.hubId);
  if (!role) throw notFound("document");
  if (need === "edit" && !canEdit(role)) throw forbidden();
  // Owners, and editors for their own documents, may delete.
  if (need === "own" && !(role === "owner" || (role === "editor" && doc.createdBy === user.sub))) throw forbidden();
  return { doc, role };
}

/** What the parts of the hub routes share: the services, the route options and the notifications, built once. */
interface HubContext {
  sql: Sql;
  collab: CollabServer;
  config: Config;
  sandbox: Sandbox;
  onQueued: () => void;
  authed: { preHandler: [FastifyInstance["authenticate"]] };
  notifyHub: (tenantId: string, hubId: string, data: unknown) => Promise<unknown>;
  reauthorize: (tenantId: string, hubId: string) => Promise<void>;
}

/** Hubs: shared spaces with members and collaborative documents, and the administrators' list. */
export async function hubRoutes(
  app: FastifyInstance,
  {
    sql,
    hub,
    collab,
    config,
    sandbox,
    onQueued,
  }: { sql: Sql; hub: RealtimeHub; collab: CollabServer; config: Config; sandbox: Sandbox; onQueued: () => void },
) {
  const authed: HubContext["authed"] = { preHandler: [app.authenticate] };

  const notifyHub = (tenantId: string, hubId: string, data: unknown) =>
    hub.publish(topics.hub(tenantId, hubId), data).catch(ignorePublishFailure);

  /** After a membership change, live editors reconnect and are authorised again. */
  async function reauthorize(tenantId: string, hubId: string) {
    const docs = await withTenant(
      sql,
      { tenantId },
      (tx) => tx<{ id: string }[]>`select id from collab_docs where hub_id = ${hubId}`,
    );
    collab.revoke(docs.map((d) => d.id));
  }

  const ctx: HubContext = { sql, collab, config, sandbox, onQueued, authed, notifyHub, reauthorize };
  registerHubs(app, ctx);
  registerMembers(app, ctx);
  registerDocs(app, ctx);
  registerAdminHubs(app, ctx);
}

/** The person's hubs, a new hub, and one hub with its members and documents. */
function registerHubs(app: FastifyInstance, { sql, authed }: HubContext) {
  app.get("/v1/hubs", authed, async (req) => {
    const user = req.user;
    const rows = await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) => tx<HubRow[]>`
      ${HUB_SELECT(tx, user.sub)}
      where exists (select 1 from hub_members m join users u on u.id = m.user_id where m.hub_id = h.id and m.user_id = ${user.sub} and not u.external)
      order by h.updated_at desc
    `,
    );
    return { hubs: rows.map((h) => toSummary(h, h.myRole)) };
  });

  app.post("/v1/hubs", authed, async (req, reply) => {
    const body = parseBody(CreateHubRequest, req.body);
    const user = req.user;
    const created = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      if (await catalogLearner(tx, user.sub)) throw forbidden();
      if (body.courseId && !(await catalog.getCourse(tx, body.courseId))) throw notFound("course");
      const [h] = await tx<{ id: string }[]>`
        insert into hubs (tenant_id, name, description, course_id, created_by)
        values (${user.tid}, ${body.name}, ${body.description}, ${body.courseId ?? null}, ${user.sub})
        returning id
      `;
      await tx`insert into hub_members (tenant_id, hub_id, user_id, role) values (${user.tid}, ${h!.id}, ${user.sub}, 'owner')`;
      await appendEvent(
        tx,
        user.tid,
        "hub.created",
        { hubId: h!.id, name: body.name, createdBy: user.sub },
        `hubs/${h!.id}`,
      );
      const [row] = await tx<HubRow[]>`${HUB_SELECT(tx, user.sub)} where h.id = ${h!.id}`;
      return toSummary(row!, "owner");
    });
    return reply.status(201).send({ hub: created });
  });

  app.get("/v1/hubs/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const detail = await withTenant(sql, { tenantId: user.tid }, async (tx): Promise<HubDetail> => {
      const role = await access(tx, user, id, "view");
      const [row] = await tx<HubRow[]>`${HUB_SELECT(tx, user.sub)} where h.id = ${id}`;
      const members = await tx<HubMember[]>`
        select u.id as user_id, u.name, u.email, m.role from hub_members m join users u on u.id = m.user_id
        where m.hub_id = ${id}
        order by case m.role when 'owner' then 0 when 'editor' then 1 else 2 end, u.name
      `;
      const docs = await tx<DocRow[]>`
        select id, hub_id, kind, title, language, created_by, updated_at from collab_docs where hub_id = ${id} order by updated_at desc
      `;
      return { ...toSummary(row!, role), members: [...members], docs: docs.map(toDoc) };
    });
    return { hub: detail };
  });
}

/** A hub's members: setting one's role, and removing one (or leaving). */
function registerMembers(app: FastifyInstance, { sql, authed, notifyHub, reauthorize }: HubContext) {
  app.post("/v1/hubs/:id/members", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(AddHubMemberRequest, req.body);
    const user = req.user;
    const member = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await access(tx, user, id, "own");
      const [target] = await tx<{ id: string; name: string; email: string }[]>`
        select id, name, email from users
        where not external and ${body.userId ? tx`id = ${body.userId} and erased_at is null` : tx`email = ${body.email!.toLowerCase()}`}
      `;
      if (!target) throw new HttpError(404, "user_not_found", "nobody with that email is in your organisation");
      const [existing] = await tx<
        { role: HubRole }[]
      >`select role from hub_members where hub_id = ${id} and user_id = ${target.id}`;
      if (existing?.role === "owner") throw new HttpError(409, "is_owner", "owners keep their role");
      await tx`
        insert into hub_members (tenant_id, hub_id, user_id, role) values (${user.tid}, ${id}, ${target.id}, ${body.role!})
        on conflict (hub_id, user_id) do update set role = excluded.role
      `;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "hub.member_set",
        target: `hub:${id}`,
        details: { userId: target.id, role: body.role },
      });
      return { userId: target.id, name: target.name, email: target.email, role: body.role! } satisfies HubMember;
    });
    await reauthorize(user.tid, id);
    await notifyHub(user.tid, id, { kind: "members" });
    return reply.status(201).send({ member });
  });

  app.delete("/v1/hubs/:id/members/:userId", authed, async (req, reply) => {
    const { id, userId } = MemberParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const role = await access(tx, user, id, "view");
      // Owners remove anyone; everyone may leave.
      if (role !== "owner" && userId !== user.sub) throw forbidden();
      const [target] = await tx<
        { role: HubRole }[]
      >`select role from hub_members where hub_id = ${id} and user_id = ${userId}`;
      if (!target) throw notFound("member");
      if (target.role === "owner") {
        const [c] = await tx<{ owners: number }[]>`
          select count(*)::int as owners from hub_members where hub_id = ${id} and role = 'owner'
        `;
        if (c!.owners <= 1) throw new HttpError(409, "last_owner", "a hub needs at least one owner");
      }
      await tx`delete from hub_members where hub_id = ${id} and user_id = ${userId}`;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "hub.member_removed",
        target: `hub:${id}`,
        details: { userId },
      });
    });
    await reauthorize(user.tid, id);
    await notifyHub(user.tid, id, { kind: "members" });
    return reply.status(204).send();
  });
}

/** A hub's documents: a new one, reading, renaming and deleting one, and running a code document. */
function registerDocs(app: FastifyInstance, { sql, collab, config, sandbox, onQueued, authed, notifyHub }: HubContext) {
  app.post("/v1/hubs/:id/docs", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CreateCollabDocRequest, req.body);
    const user = req.user;
    const doc = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await access(tx, user, id, "edit");
      const language = body.kind === "code" ? (body.language ?? "python") : null;
      const [row] = await tx<DocRow[]>`
        insert into collab_docs (tenant_id, hub_id, kind, language, title, created_by)
        values (${user.tid}, ${id}, ${body.kind}, ${language}, ${body.title}, ${user.sub})
        returning id, hub_id, kind, title, language, created_by, updated_at
      `;
      await tx`update hubs set updated_at = now() where id = ${id}`;
      return toDoc(row!);
    });
    await notifyHub(user.tid, id, { kind: "docs" });
    return reply.status(201).send({ doc });
  });

  app.get("/v1/collab-docs/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const { doc, role } = await docAccess(tx, user, id, "view");
      const [h] = await tx<{ name: string }[]>`select name from hubs where id = ${doc.hubId}`;
      return { doc: toDoc(doc), role, hubName: h!.name };
    });
  });

  app.patch("/v1/collab-docs/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateDocRequest, req.body);
    const user = req.user;
    const doc = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await docAccess(tx, user, id, "edit");
      const [row] = await tx<DocRow[]>`
        update collab_docs set title = ${body.title}, updated_at = now() where id = ${id}
        returning id, hub_id, kind, title, language, created_by, updated_at
      `;
      return toDoc(row!);
    });
    await notifyHub(user.tid, doc.hubId, { kind: "docs" });
    return { doc };
  });

  app.delete("/v1/collab-docs/:id", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const hubId = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const { doc } = await docAccess(tx, user, id, "own");
      // To the trash (ADR 0326): whoever deleted it restores it for 30 days, the organisation's administrators for 60.
      await trashInOrganisation(tx, {
        tenantId: user.tid,
        kind: "collab_doc",
        itemId: id,
        title: doc.title,
        ownerUserId: doc.createdBy,
        deletedBy: user.sub,
        scope: "organisation",
      });
      return doc.hubId;
    });
    collab.revoke([id], 4404);
    await notifyHub(user.tid, hubId, { kind: "docs" });
    return reply.status(204).send();
  });

  /** Runs the current source of a shared code doc; everyone in the hub sees the output. */
  app.post("/v1/collab-docs/:id/runs", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(RunCodeRequest, req.body);
    const user = req.user;
    const gate = await labGate(config, sandbox, sql);
    const run = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const { doc } = await docAccess(tx, user, id, "edit");
      if (doc.kind !== "code") throw new HttpError(400, "not_code", "only code documents can be run");
      return enqueueRun(tx, user, gate, {
        docId: id,
        mode: "run",
        language: body.language,
        code: body.code,
        stdin: body.stdin,
      });
    });
    onQueued();
    return reply.status(202).send({ run: toLabRun(run) });
  });
}

/** Every hub of the organisation, for its administrators. */
function registerAdminHubs(app: FastifyInstance, { sql, authed }: HubContext) {
  // Tenant admins may look up any hub (support and moderation) even without membership.
  app.get("/v1/admin/hubs", authed, async (req) => {
    const user = req.user;
    if (!can(user, "manageOrg")) throw forbidden();
    const rows = await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) => tx<HubRow[]>`${HUB_SELECT(tx, user.sub)} order by h.updated_at desc`,
    );
    return { hubs: rows.map((h) => toSummary(h, h.myRole ?? "owner")) };
  });
}
