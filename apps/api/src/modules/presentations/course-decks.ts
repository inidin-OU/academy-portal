/**
 * A course's presentations under its design (ADR 0595): trainers see which of the canvas decks the course's lessons
 * show have the course's design, and how many other courses show each, and put the decks they choose under it. A deck
 * other courses show changes there too; the editor asks before it sends one (the server takes what it is sent).
 */
import type { FastifyInstance } from "fastify";
import type postgres from "postgres";
import { z } from "zod";
import {
  ApplyCourseDesignRequest,
  CanvasDeck,
  deckWithDesign,
  showsDesign,
  type CourseDeck,
  type SlideDesign,
} from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { courseDesignOf } from "./course-designs.js";

const IdParams = z.object({ id: z.uuid() });

interface DeckRow {
  id: string;
  title: string;
  deck: unknown;
  otherCourses: number;
}

/** The canvas decks the course's lessons show, with how many other courses show each. */
async function decksOf(tx: Tx, courseId: string): Promise<DeckRow[]> {
  return tx<DeckRow[]>`
    select p.id, p.title, p.deck,
      (select count(distinct m2.course_id)::int from learning_objects lo2 join course_modules m2 on m2.id = lo2.module_id
       where lo2.type = 'presentation' and lo2.content ->> 'presentationId' = p.id::text and m2.course_id <> ${courseId}
      ) as other_courses
    from presentations p
    where p.kind = 'canvas' and p.trashed_at is null and p.id::text in (
      select lo.content ->> 'presentationId' from learning_objects lo join course_modules m on m.id = lo.module_id
      where m.course_id = ${courseId} and lo.type = 'presentation')
    order by p.title`;
}

/** One deck as the editor lists it, against the course's design. */
function view(row: DeckRow, design: SlideDesign): CourseDeck {
  const deck = CanvasDeck.safeParse(row.deck);
  const shown = deck.success ? deck.data : { design: undefined };
  return {
    id: row.id,
    title: row.title,
    designId: shown.design?.id ?? null,
    matches: showsDesign(shown, design),
    otherCourses: row.otherCourses,
  };
}

/** The course trainers may change: there, and not someone else's own course made on request (ADR 0161). */
async function editableCourse(tx: Tx, id: string, userId: string) {
  const [course] = await tx<{ ownerUserId: string | null }[]>`select owner_user_id from courses where id = ${id}`;
  if (!course || (course.ownerUserId && course.ownerUserId !== userId)) throw notFound("course");
}

/** The routes: list a course's decks against its design, and put chosen ones under it. */
export async function courseDeckRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };

  app.get("/v1/courses/:id/presentations/design", authoring, async (req): Promise<{ presentations: CourseDeck[] }> => {
    const { id } = IdParams.parse(req.params);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const shown = await courseDesignOf(tx, id);
      if (!shown) throw notFound("course");
      return { presentations: (await decksOf(tx, id)).map((r) => view(r, shown.design)) };
    });
  });

  app.post("/v1/courses/:id/presentations/design", authoring, async (req): Promise<{ presentations: CourseDeck[] }> => {
    const { id } = IdParams.parse(req.params);
    const { presentationIds } = parseBody(ApplyCourseDesignRequest, req.body);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await editableCourse(tx, id, user.sub);
      const shown = await courseDesignOf(tx, id);
      if (!shown) throw notFound("course");
      const rows = await decksOf(tx, id);
      const byId = new Map(rows.map((r) => [r.id, r]));
      const wanted = [...new Set(presentationIds)];
      if (wanted.some((p) => !byId.has(p)))
        throw new HttpError(400, "invalid", "presentationIds: only canvas presentations this course shows");
      for (const p of wanted) {
        const deck = CanvasDeck.safeParse(byId.get(p)?.deck);
        if (!deck.success) continue;
        const next = deckWithDesign(deck.data, shown.design);
        await tx`update presentations set deck = ${tx.json(next as unknown as postgres.JSONValue)}, updated_at = now()
                 where id = ${p}`;
      }
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "course.design_applied_to_presentations",
        target: `course:${id}`,
        details: { design: shown.design.id, presentations: wanted.length },
      });
      return { presentations: (await decksOf(tx, id)).map((r) => view(r, shown.design)) };
    });
  });
}
