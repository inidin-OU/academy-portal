/**
 * The programme routes: a programme made and opened, its blocks of courses replaced, and a learner's progress
 * through them.
 */
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import {
  CreateProgramRequest,
  SaveProgramBlocksRequest,
  type ProgramProgress,
  type ProgramView,
} from "@academy/contracts";
import { can, requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import * as repo from "../catalog/repo.js";

const IdParams = z.object({ id: z.uuid() });

async function programView(tx: Tx, id: string): Promise<ProgramView | null> {
  const [p] = await tx<{ id: string; title: string; summary: string; status: ProgramView["status"] }[]>`
    select id, title, summary, status from courses where id = ${id} and kind = 'program'
  `;
  if (!p) return null;
  const blocks = await tx<
    { id: string; title: string; kind: "required" | "elective"; minCount: number | null; locked: boolean }[]
  >`
    select id, title, kind, min_count, locked from program_blocks where program_id = ${id} order by position
  `;
  const courses = blocks.length
    ? await tx<{ blockId: string; id: string; title: string; status: ProgramView["status"] }[]>`
        select pc.block_id, c.id, c.title, c.status from program_courses pc join courses c on c.id = pc.course_id
        where pc.block_id in ${tx(blocks.map((b) => b.id))} order by pc.position
      `
    : [];
  return {
    ...p,
    blocks: blocks.map((b) => ({
      ...b,
      courses: courses.filter((c) => c.blockId === b.id).map(({ id, title, status }) => ({ id, title, status })),
    })),
  };
}

/**
 * Programmes (ADR 0042): a course of kind 'program' with blocks of courses. Authors make and
 * arrange them; anyone who may take one sees its blocks and their own progress.
 */
export async function programRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  const authed = { preHandler: [app.authenticate] };
  const ctx: ProgramContext = { sql, authoring, authed };
  registerProgramBasics(app, ctx);
  registerProgramBlocks(app, ctx);
}

/** What both parts of the programme routes share: the database and the guards, built once per registration. */
type ProgramContext = {
  sql: Sql;
  authoring: { preHandler: preHandlerHookHandler[] };
  authed: { preHandler: preHandlerHookHandler[] };
};

/** A new programme, and one programme for authors or for those who may take it. */
function registerProgramBasics(app: FastifyInstance, ctx: ProgramContext) {
  const { sql, authoring, authed } = ctx;
  app.post("/v1/programs", authoring, async (req, reply) => {
    const body = parseBody(CreateProgramRequest, req.body);
    const user = req.user;
    const program = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const c = await repo.createCourse(tx, {
        tenantId: user.tid,
        title: body.title,
        summary: body.summary,
        createdBy: user.sub,
        kind: "program",
      });
      await appendEvent(
        tx,
        user.tid,
        "course.created",
        { courseId: c.id, title: c.title, createdBy: user.sub },
        `courses/${c.id}`,
      );
      return (await programView(tx, c.id))!;
    });
    return reply.code(201).send({ program });
  });

  app.get("/v1/programs/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const program = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const p = await programView(tx, id);
      if (!p || (!can(user, "teach") && !(await repo.canAccess(tx, id, user.sub)))) throw notFound("program");
      return p;
    });
    return { program };
  });
}

/** The blocks of a programme, replaced by authors, and the caller's progress through them. */
function registerProgramBlocks(app: FastifyInstance, ctx: ProgramContext) {
  const { sql, authoring, authed } = ctx;
  /** Replaces the blocks: their order, kind, minimum, lock and courses. */
  app.put("/v1/programs/:id/blocks", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(SaveProgramBlocksRequest, req.body);
    const user = req.user;
    const program = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [p] = await tx<
        { status: string }[]
      >`select status from courses where id = ${id} and kind = 'program' for update`;
      if (!p) throw notFound("program");
      const ids = [...new Set(body.blocks.flatMap((b) => b.courseIds))];
      if (ids.length) {
        const found = await tx<
          { id: string }[]
        >`select id from courses where id in ${tx(ids)} and kind = 'course' and status <> 'archived'`;
        if (found.length !== ids.length)
          throw new HttpError(
            400,
            "program_course_invalid",
            "a programme holds courses of this organisation that are not archived",
          );
      }
      await tx`delete from program_blocks where program_id = ${id}`;
      for (const [i, b] of body.blocks.entries()) {
        const [row] = await tx<{ id: string }[]>`
          insert into program_blocks (tenant_id, program_id, position, title, kind, min_count, locked)
          values (${user.tid}, ${id}, ${i}, ${b.title}, ${b.kind}, ${b.minCount}, ${i > 0 && b.locked})
          returning id
        `;
        for (const [j, courseId] of [...new Set(b.courseIds)].entries()) {
          await tx`insert into program_courses (tenant_id, block_id, course_id, position) values (${user.tid}, ${row!.id}, ${courseId}, ${j})`;
        }
      }
      await appendEvent(tx, user.tid, "course.updated", { courseId: id }, `courses/${id}`);
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "program.blocks_changed",
        target: `course:${id}`,
        details: { blocks: body.blocks.length, courses: ids.length },
      });
      return (await programView(tx, id))!;
    });
    return { program };
  });

  /** The caller's progress: which blocks are done and open, and when each course was completed. */
  app.get("/v1/programs/:id/progress", authed, async (req): Promise<ProgramProgress> => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const p = await programView(tx, id);
      if (!p || (!can(user, "teach") && !(await repo.canAccess(tx, id, user.sub)))) throw notFound("program");
      const rows = await tx<{ blockId: string; done: boolean; courseId: string; completedAt: Date | null }[]>`
        select b.id as block_id, coalesce(program_block_done(b.id, ${user.sub}, null), false) as done, pc.course_id, course_completed_at(pc.course_id, ${user.sub}) as completed_at
        from program_blocks b join program_courses pc on pc.block_id = b.id
        where b.program_id = ${id} order by b.position, pc.position
      `;
      let previousDone = true;
      const blocks = p.blocks.map((b) => {
        const own = rows.filter((r) => r.blockId === b.id);
        const done = own[0]?.done ?? false;
        const open = !b.locked || previousDone;
        previousDone = previousDone && done;
        return {
          id: b.id,
          done,
          open,
          needed: b.minCount ?? (b.kind === "required" ? b.courses.length : 1),
          courses: own.map((r) => ({ id: r.courseId, completedAt: r.completedAt?.toISOString() ?? null })),
        };
      });
      return { done: blocks.length > 0 && blocks.every((b) => b.done), blocks };
    });
  });
}
