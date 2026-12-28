/** A mentoring workspace's library: documents, whiteboards, diagrams and mind maps of its two members. */
import { sceneWithAiMarks } from "../../media/scenes.js";
import type { ContentCredentialsConfig } from "../../media/provenance.js";
import type { FastifyInstance } from "fastify";
import type postgres from "postgres";
import { z } from "zod";
import {
  CreateDiagramRequest,
  CreateMentoringDocRequest,
  CreateWhiteboardRequest,
  UpdateDiagramRequest,
  UpdateWhiteboardRequest,
  topics,
  type Diagram,
  type MentoringEvent,
  type MentoringLibraryItem,
  type MentoringLibraryKind,
  type Whiteboard,
  type WhiteboardScene,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, forbidden, notFound, parseBody } from "../../errors.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import type { CollabServer } from "../../collab/server.js";
import { EMPTY_DIAGRAM, diagramJson, diagramSums, loadDiagram } from "../diagrams/load.js";
import { activeOnly, member, type Member } from "./access.js";
import { trashInOrganisation, type TenantTrashKind } from "../../trash/trash.js";
import { ignorePublishFailure } from "../../logging/ignored.js";

const IdParams = z.object({ id: z.uuid() });
const ItemParams = z.object({ id: z.uuid(), itemId: z.uuid() });
/** Pictures travel inside a whiteboard's scene as data URLs: as for the organisation's boards. */
const MAX_SCENE_BYTES = 25 * 1024 * 1024;
const MAX_DOC_BYTES = 5 * 1024 * 1024;
const MAX_ITEMS = 200;

const TABLES: Record<MentoringLibraryKind, "collab_docs" | "whiteboards" | "diagrams"> = {
  doc: "collab_docs",
  whiteboard: "whiteboards",
  diagram: "diagrams",
};
const TRASH_KINDS = { doc: "collab_doc", whiteboard: "whiteboard", diagram: "diagram" } as const satisfies Record<
  MentoringLibraryKind,
  TenantTrashKind
>;

/** The services the mentoring library routes use. */
interface MentoringLibraryDeps {
  sql: Sql;
  hub: RealtimeHub;
  collab: CollabServer;
  config: ContentCredentialsConfig;
}

/** What the mentoring library route groups share, built once per registration. */
function mentoringLibraryContext(app: FastifyInstance, { sql, hub, collab, config }: MentoringLibraryDeps) {
  const authed = { preHandler: [app.authenticate] };
  const scoped = (user: { tid: string; sub: string }) => ({ tenantId: user.tid, userId: user.sub });
  const changed = (tenantId: string, w: Member, item?: { kind: MentoringLibraryKind; id: string; by: string }) => {
    const event: MentoringEvent = { kind: "mentoring.library", workspaceId: w.id, ...(item ? { changed: item } : {}) };
    return Promise.all(
      [w.mentorId, w.menteeId].map((u) => hub.publish(topics.user(tenantId, u), event).catch(ignorePublishFailure)),
    );
  };

  async function items(tx: Tx, workspaceId: string): Promise<MentoringLibraryItem[]> {
    return tx<MentoringLibraryItem[]>`
      select 'doc' as kind, id, title, null as diagram_type, created_by, updated_at from collab_docs where mentoring_workspace_id = ${workspaceId}
      union all
      select 'whiteboard', id, title, null, created_by, updated_at from whiteboards where mentoring_workspace_id = ${workspaceId}
      union all
      select 'diagram', id, title, type, created_by, updated_at from diagrams where mentoring_workspace_id = ${workspaceId}
      order by updated_at desc
    `.then((rows) => rows.map((r) => ({ ...r, updatedAt: new Date(r.updatedAt).toISOString() })));
  }

  async function count(tx: Tx, workspaceId: string) {
    const [{ n }] = (await tx`
      select (select count(*) from collab_docs where mentoring_workspace_id = ${workspaceId})
           + (select count(*) from whiteboards where mentoring_workspace_id = ${workspaceId})
           + (select count(*) from diagrams where mentoring_workspace_id = ${workspaceId}) as n
    `) as unknown as [{ n: string }];
    if (Number(n) >= MAX_ITEMS)
      throw new HttpError(409, "too_many_items", `a workspace holds at most ${MAX_ITEMS} documents and boards`);
  }

  /** The item, if it belongs to this workspace (and so to the person, who is a member). */
  async function own(tx: Tx, kind: MentoringLibraryKind, workspaceId: string, itemId: string) {
    const [row] = await tx<{ createdBy: string | null; title: string }[]>`
      select created_by, title from ${tx(TABLES[kind])} where id = ${itemId} and mentoring_workspace_id = ${workspaceId}
    `;
    if (!row) throw notFound(kind);
    return row;
  }

  return { sql, collab, config, authed, scoped, changed, items, count, own };
}

type MentoringLibraryContext = ReturnType<typeof mentoringLibraryContext>;

/** The workspace's library, and removing a document or board from it. */
function registerLibraryRoutes(app: FastifyInstance, shared: MentoringLibraryContext): void {
  const { sql, collab, authed, scoped, changed, items, own } = shared;
  app.get("/v1/mentoring/workspaces/:id/library", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, scoped(user), async (tx) => {
      await member(tx, user.sub, id);
      return { items: await items(tx, id) };
    });
  });

  /** Whoever made it, or the mentor, removes a document or board. */
  for (const kind of ["doc", "whiteboard", "diagram"] as const) {
    app.delete(`/v1/mentoring/workspaces/:id/${kind}s/:itemId`, authed, async (req, reply) => {
      const { id, itemId } = ItemParams.parse(req.params);
      const user = req.user;
      const w = await withTenant(sql, scoped(user), async (tx) => {
        const w = await member(tx, user.sub, id);
        activeOnly(w);
        const row = await own(tx, kind, id, itemId);
        if (row.createdBy !== user.sub && w.mentorId !== user.sub) throw forbidden();
        // To the trash (ADR 0326): only the two people of the workspace restore it, for 30 days.
        await trashInOrganisation(tx, {
          tenantId: user.tid,
          kind: TRASH_KINDS[kind],
          itemId,
          title: row.title,
          ownerUserId: row.createdBy,
          deletedBy: user.sub,
          scope: "personal",
        });
        return w;
      });
      if (kind === "doc") collab.revoke([itemId], 4404);
      await changed(user.tid, w);
      return reply.status(204).send();
    });
  }
}

/** Documents, written together live over the collaboration socket. */
function registerDocRoutes(app: FastifyInstance, shared: MentoringLibraryContext): void {
  const { sql, authed, scoped, changed, count, own } = shared;
  // ── Documents (written together live over /v1/collab/:docId) ────────────────

  app.post("/v1/mentoring/workspaces/:id/docs", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CreateMentoringDocRequest, req.body);
    const user = req.user;
    const { doc, w } = await withTenant(sql, scoped(user), async (tx) => {
      const w = await member(tx, user.sub, id);
      activeOnly(w);
      await count(tx, id);
      const [doc] = await tx<{ id: string; title: string }[]>`
        insert into collab_docs (tenant_id, mentoring_workspace_id, kind, title, created_by)
        values (${user.tid}, ${id}, 'doc', ${body.title}, ${user.sub})
        returning id, title
      `;
      return { doc: doc!, w };
    });
    await changed(user.tid, w);
    return reply.status(201).send({ doc });
  });

  app.get("/v1/mentoring/workspaces/:id/docs/:itemId", authed, async (req) => {
    const { id, itemId } = ItemParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, scoped(user), async (tx) => {
      const w = await member(tx, user.sub, id);
      const [doc] = await tx<{ id: string; title: string; updatedAt: Date }[]>`
        select id, title, updated_at from collab_docs where id = ${itemId} and mentoring_workspace_id = ${id}
      `;
      if (!doc) throw notFound("doc");
      return { doc: { ...doc, updatedAt: doc.updatedAt.toISOString() }, readOnly: w.status !== "active" };
    });
  });

  app.patch("/v1/mentoring/workspaces/:id/docs/:itemId", authed, async (req) => {
    const { id, itemId } = ItemParams.parse(req.params);
    const body = parseBody(CreateMentoringDocRequest, req.body);
    const user = req.user;
    const w = await withTenant(sql, scoped(user), async (tx) => {
      const w = await member(tx, user.sub, id);
      activeOnly(w);
      await own(tx, "doc", id, itemId);
      await tx`update collab_docs set title = ${body.title}, updated_at = now() where id = ${itemId}`;
      return w;
    });
    await changed(user.tid, w, { kind: "doc", id: itemId, by: user.sub });
    return { doc: { id: itemId, title: body.title } };
  });
}

/** Whiteboards of the workspace. */
function registerWhiteboardRoutes(app: FastifyInstance, shared: MentoringLibraryContext): void {
  const { sql, config, authed, scoped, changed, count } = shared;
  // ── Whiteboards ─────────────────────────────────────────────────────────────

  const loadBoard = async (tx: Tx, id: string, itemId: string): Promise<Whiteboard> => {
    const [r] = await tx<
      { id: string; title: string; scene: WhiteboardScene; updatedAt: Date; createdByName: string | null }[]
    >`
      select w.id, w.title, w.scene, w.updated_at, u.name as created_by_name
      from whiteboards w left join users u on u.id = w.created_by
      where w.id = ${itemId} and w.mentoring_workspace_id = ${id}
    `;
    if (!r) throw notFound("whiteboard");
    const elementCount = r.scene.elements.filter((e) => !(e as { isDeleted?: boolean }).isDeleted).length;
    return {
      id: r.id,
      title: r.title,
      scene: r.scene,
      elementCount,
      createdBy: r.createdByName,
      updatedAt: r.updatedAt.toISOString(),
      usedIn: [],
    };
  };

  app.post("/v1/mentoring/workspaces/:id/whiteboards", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CreateWhiteboardRequest, req.body);
    const user = req.user;
    const { whiteboard, w } = await withTenant(sql, scoped(user), async (tx) => {
      const w = await member(tx, user.sub, id);
      activeOnly(w);
      await count(tx, id);
      const [r] = await tx<{ id: string }[]>`
        insert into whiteboards (tenant_id, mentoring_workspace_id, title, created_by) values (${user.tid}, ${id}, ${body.title}, ${user.sub}) returning id
      `;
      return { whiteboard: await loadBoard(tx, id, r!.id), w };
    });
    await changed(user.tid, w);
    return reply.status(201).send({ whiteboard });
  });

  app.get("/v1/mentoring/workspaces/:id/whiteboards/:itemId", authed, async (req) => {
    const { id, itemId } = ItemParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, scoped(user), async (tx) => {
      const w = await member(tx, user.sub, id);
      return { whiteboard: await loadBoard(tx, id, itemId), readOnly: w.status !== "active" };
    });
  });

  /** The editor saves as it changes (the last save wins); the other person's open page reloads when idle. */
  app.patch(
    "/v1/mentoring/workspaces/:id/whiteboards/:itemId",
    { ...authed, bodyLimit: MAX_SCENE_BYTES },
    async (req) => {
      const { id, itemId } = ItemParams.parse(req.params);
      const body = parseBody(UpdateWhiteboardRequest, req.body);
      const user = req.user;
      const { updatedAt, w } = await withTenant(sql, scoped(user), async (tx) => {
        const w = await member(tx, user.sub, id);
        activeOnly(w);
        // Pictures a model made keep their mark, and new ones are read (ADR 0320).
        const scene = body.scene
          ? await sceneWithAiMarks(tx, config, itemId, body.scene, body.aiPictures === true)
          : null;
        const [r] = await tx<{ updatedAt: Date }[]>`
        update whiteboards set
          title = coalesce(${body.title ?? null}, title),
          scene = coalesce(${scene ? tx.json(scene as unknown as postgres.JSONValue) : null}::jsonb, scene),
          updated_at = now()
        where id = ${itemId} and mentoring_workspace_id = ${id}
        returning updated_at
      `;
        if (!r) throw notFound("whiteboard");
        return { updatedAt: r.updatedAt.toISOString(), w };
      });
      await changed(user.tid, w, { kind: "whiteboard", id: itemId, by: user.sub });
      return { whiteboard: { id: itemId, updatedAt } };
    },
  );
}

/** Diagrams and mind maps of the workspace. */
function registerDiagramRoutes(app: FastifyInstance, shared: MentoringLibraryContext): void {
  const { sql, authed, scoped, changed, count, own } = shared;
  // ── Diagrams and mind maps ──────────────────────────────────────────────────

  const loadOwnDiagram = async (tx: Tx, id: string, itemId: string): Promise<Diagram> => {
    await own(tx, "diagram", id, itemId);
    return (await loadDiagram(tx, itemId))!;
  };

  app.post("/v1/mentoring/workspaces/:id/diagrams", { ...authed, bodyLimit: MAX_DOC_BYTES }, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CreateDiagramRequest, req.body);
    const user = req.user;
    const doc = body.doc ?? EMPTY_DIAGRAM;
    const { cost, budget } = diagramSums(doc);
    const { diagram, w } = await withTenant(sql, scoped(user), async (tx) => {
      const w = await member(tx, user.sub, id);
      activeOnly(w);
      await count(tx, id);
      const [r] = await tx<{ id: string }[]>`
        insert into diagrams (tenant_id, mentoring_workspace_id, title, type, doc, total_cost, total_budget, created_by)
        values (${user.tid}, ${id}, ${body.title}, ${body.type}, ${diagramJson(tx, doc)}, ${cost}, ${budget}, ${user.sub})
        returning id
      `;
      return { diagram: await loadOwnDiagram(tx, id, r!.id), w };
    });
    await changed(user.tid, w);
    return reply.status(201).send({ diagram });
  });

  app.get("/v1/mentoring/workspaces/:id/diagrams/:itemId", authed, async (req) => {
    const { id, itemId } = ItemParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, scoped(user), async (tx) => {
      const w = await member(tx, user.sub, id);
      return { diagram: await loadOwnDiagram(tx, id, itemId), readOnly: w.status !== "active" };
    });
  });

  app.patch("/v1/mentoring/workspaces/:id/diagrams/:itemId", { ...authed, bodyLimit: MAX_DOC_BYTES }, async (req) => {
    const { id, itemId } = ItemParams.parse(req.params);
    const body = parseBody(UpdateDiagramRequest, req.body);
    const sums = body.doc ? diagramSums(body.doc) : null;
    const user = req.user;
    const { updatedAt, w } = await withTenant(sql, scoped(user), async (tx) => {
      const w = await member(tx, user.sub, id);
      activeOnly(w);
      const [r] = await tx<{ updatedAt: Date }[]>`
        update diagrams set
          title = coalesce(${body.title ?? null}, title),
          doc = coalesce(${body.doc ? diagramJson(tx, body.doc) : null}::jsonb, doc),
          total_cost = ${sums ? tx`${sums.cost}` : tx`total_cost`},
          total_budget = ${sums ? tx`${sums.budget}` : tx`total_budget`},
          updated_at = now()
        where id = ${itemId} and mentoring_workspace_id = ${id}
        returning updated_at
      `;
      if (!r) throw notFound("diagram");
      return { updatedAt: r.updatedAt.toISOString(), w };
    });
    await changed(user.tid, w, { kind: "diagram", id: itemId, by: user.sub });
    return { diagram: { id: itemId, updatedAt } };
  });
}

/**
 * Shared documents, whiteboards and diagrams of a mentoring workspace. They live in the
 * organisation's own tables, marked with the workspace, so only its two members reach them (the
 * general whiteboard, diagram and group routes no longer see them at all).
 */
export async function mentoringLibraryRoutes(app: FastifyInstance, deps: MentoringLibraryDeps) {
  const shared = mentoringLibraryContext(app, deps);
  registerLibraryRoutes(app, shared);
  registerDocRoutes(app, shared);
  registerWhiteboardRoutes(app, shared);
  registerDiagramRoutes(app, shared);
}
