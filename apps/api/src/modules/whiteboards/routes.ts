/**
 * The whiteboard routes: the organisation's Excalidraw boards, listed, made, opened, saved and moved to the trash,
 * and the check for course items that show one.
 */
import { sceneWithAiMarks } from "../../media/scenes.js";
import { trashInOrganisation } from "../../trash/trash.js";
import type { ContentCredentialsConfig } from "../../media/provenance.js";
import type { FastifyInstance } from "fastify";
import type postgres from "postgres";
import { z } from "zod";
import {
  CreateWhiteboardRequest,
  UpdateWhiteboardRequest,
  type Whiteboard,
  type WhiteboardScene,
  type WhiteboardSummary,
  type WhiteboardUse,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { can, requirePermission } from "../../auth/plugin.js";
import { inCourseVersion } from "../catalog/repo.js";

const IdParams = z.object({ id: z.uuid() });
/** Pictures travel inside the scene as data URLs, so a board can run to several megabytes. */
const MAX_SCENE_BYTES = 25 * 1024 * 1024;

interface Row {
  id: string;
  title: string;
  elementCount: number;
  createdByName: string | null;
  updatedAt: Date;
  scene?: WhiteboardScene;
}

const SELECT = (tx: Tx, withScene: boolean) => tx`
  select w.id, w.title, u.name as created_by_name, w.updated_at,
    (select count(*)::int from jsonb_array_elements(w.scene -> 'elements') e where coalesce((e ->> 'isDeleted')::boolean, false) = false) as element_count
    ${withScene ? tx`, w.scene` : tx``}
  from whiteboards w left join users u on u.id = w.created_by
`;

/** Course items that show a whiteboard. */
async function usesOf(tx: Tx, ids: string[]): Promise<Map<string, WhiteboardUse[]>> {
  const out = new Map<string, WhiteboardUse[]>();
  if (!ids.length) return out;
  const rows = await tx<(WhiteboardUse & { whiteboardId: string })[]>`
    select lo.content ->> 'whiteboardId' as whiteboard_id, lo.id as learning_object_id, lo.title, c.id as course_id, c.title as course_title
    from learning_objects lo join course_modules m on m.id = lo.module_id join courses c on c.id = m.course_id
    where lo.type = 'whiteboard' and lo.content ->> 'whiteboardId' in ${tx(ids)}
    order by c.title, lo.title
  `;
  for (const { whiteboardId, ...use } of rows) out.set(whiteboardId, [...(out.get(whiteboardId) ?? []), use]);
  return out;
}

const toSummary = (r: Row, usedIn: WhiteboardUse[]): WhiteboardSummary => ({
  id: r.id,
  title: r.title,
  elementCount: r.elementCount,
  createdBy: r.createdByName,
  updatedAt: r.updatedAt.toISOString(),
  usedIn,
});
const toView = (r: Row, usedIn: WhiteboardUse[]): Whiteboard => ({
  ...toSummary(r, usedIn),
  scene: r.scene ?? { elements: [], appState: {}, files: {} },
});

/**
 * Whiteboards (Excalidraw) for trainers: the organisation's boards, each a scene the editor saves
 * as it changes. A course item can show a board; learners of that course may then look at it.
 */
export async function whiteboardRoutes(
  app: FastifyInstance,
  { sql, config }: { sql: Sql; config: ContentCredentialsConfig },
) {
  const ctx = whiteboardContext(app, sql, config);
  registerBoardLibrary(app, ctx);
  registerBoardEditing(app, ctx);
}

/** What both parts of the whiteboard routes share: the guards and the loader. Built once per registration. */
function whiteboardContext(app: FastifyInstance, sql: Sql, config: ContentCredentialsConfig) {
  const authed = { preHandler: [app.authenticate] };
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  const load = async (tx: Tx, id: string, withScene = true) => {
    const [r] = await tx<Row[]>`${SELECT(tx, withScene)} where w.id = ${id}`;
    return r;
  };
  return { sql, config, authed, authoring, load };
}

/** The context both parts of the whiteboard routes are given. */
type WhiteboardContext = ReturnType<typeof whiteboardContext>;

/** The list of boards, a new board, and one board for trainers or for learners of a course that shows it. */
function registerBoardLibrary(app: FastifyInstance, ctx: WhiteboardContext) {
  const { sql, authed, authoring, load } = ctx;
  app.get("/v1/whiteboards", authoring, async (req) => {
    const whiteboards = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const rows = await tx<Row[]>`${SELECT(tx, false)} order by w.updated_at desc limit 500`;
      const uses = await usesOf(
        tx,
        rows.map((r) => r.id),
      );
      return rows.map((r) => toSummary(r, uses.get(r.id) ?? []));
    });
    return { whiteboards };
  });

  app.post("/v1/whiteboards", authoring, async (req, reply) => {
    const body = parseBody(CreateWhiteboardRequest, req.body);
    const { tid: tenantId, sub: userId } = req.user;
    const whiteboard = await withTenant(sql, { tenantId }, async (tx) => {
      const [{ id }] = (await tx`
        insert into whiteboards (tenant_id, title, created_by) values (${tenantId}, ${body.title}, ${userId}) returning id
      `) as unknown as [{ id: string }];
      return toView((await load(tx, id))!, []);
    });
    return reply.status(201).send({ whiteboard });
  });

  app.get("/v1/whiteboards/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const whiteboard = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const r = await load(tx, id);
      if (!r) return null;
      if (!can(user, "teach")) {
        // Learners: only through an item of a published course they may take.
        const [ok] = await tx`
          select 1 from learning_objects lo join course_modules m on m.id = lo.module_id join courses c on c.id = m.course_id
          where lo.type = 'whiteboard' and lo.content ->> 'whiteboardId' = ${id}
            and c.status = 'published' and course_access(c.id, ${user.sub})
          limit 1
        `;
        return ok ? toView(r, []) : null;
      }
      return toView(r, (await usesOf(tx, [id])).get(id) ?? []);
    });
    if (!whiteboard) throw notFound("whiteboard");
    return { whiteboard };
  });
}

/** Saving a board and moving it to the trash. */
function registerBoardEditing(app: FastifyInstance, ctx: WhiteboardContext) {
  const { sql, config, authoring, load } = ctx;
  /** Answers with the summary: the editor saves often, and it has the scene already. */
  app.patch("/v1/whiteboards/:id", { ...authoring, bodyLimit: MAX_SCENE_BYTES }, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateWhiteboardRequest, req.body);
    const tenantId = req.user.tid;
    const whiteboard = await withTenant(sql, { tenantId }, async (tx) => {
      // Pictures a model made keep their mark, and new ones are read (ADR 0320).
      const scene = body.scene ? await sceneWithAiMarks(tx, config, id, body.scene, body.aiPictures === true) : null;
      const [hit] = await tx`
        update whiteboards set
          title = coalesce(${body.title ?? null}, title),
          scene = coalesce(${scene ? tx.json(scene as unknown as postgres.JSONValue) : null}::jsonb, scene),
          updated_at = now()
        where id = ${id}
        returning id
      `;
      if (!hit) throw notFound("whiteboard");
      const usedIn = (await usesOf(tx, [id])).get(id) ?? [];
      // Courses that show the board get their search index rebuilt (its texts are searchable).
      if (body.scene) {
        for (const courseId of new Set(usedIn.map((u) => u.courseId)))
          await appendEvent(tx, tenantId, "course.updated", { courseId }, `courses/${courseId}`);
      }
      return toSummary((await load(tx, id, false))!, usedIn);
    });
    return { whiteboard };
  });

  app.delete("/v1/whiteboards/:id", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      if (!(await load(tx, id, false))) throw notFound("whiteboard");
      if ((await usesOf(tx, [id])).get(id)?.length)
        throw new HttpError(409, "in_use", "this whiteboard is used in a course; remove it there first");
      if (await inCourseVersion(tx, id))
        throw new HttpError(
          409,
          "in_course_version",
          "a recorded course version holds this; it is kept as evidence of what was learned",
        );
      // To the trash (ADR 0325); deleted for good after 60 days.
      const [w] = await tx<
        { title: string; createdBy: string | null }[]
      >`select title, created_by from whiteboards where id = ${id}`;
      await trashInOrganisation(tx, {
        tenantId: req.user.tid,
        kind: "whiteboard",
        itemId: id,
        title: w!.title,
        ownerUserId: w!.createdBy,
        deletedBy: req.user.sub,
        scope: "organisation",
      });
    });
    return reply.status(204).send();
  });
}

/** For course items: the board must be one of the organisation's. */
export async function requireWhiteboard(tx: Tx, id: unknown) {
  const parsed = z.uuid().safeParse(id);
  const [w] = parsed.success ? await tx`select id from whiteboards where id = ${parsed.data}` : [];
  if (!w) throw new HttpError(400, "unknown_whiteboard", "choose one of your whiteboards");
}
