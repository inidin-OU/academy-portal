import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { WorkplaceHistoryView } from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { notFound } from "../../errors.js";
import { checkRuns, queuedEventsOf } from "../../labs/workplace-history.js";
import { labActor, loadProject, withActor } from "./projects.js";

const HistoryQuery = z.object({
  before: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

/**
 * A lab project's workplace history (ADR 0557), read-only: its stored check runs, newest first, and (for the
 * class's trainers) the class events kept for its next session. Only for the project's owner (the learner) and
 * the trainers of the class whose task it is; editors and viewers of a shared project don't see it.
 */
export async function workplaceHistoryRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  app.get(
    "/v1/lab-projects/:id/workplace-history",
    { preHandler: [app.authenticateAccount] },
    async (req): Promise<WorkplaceHistoryView> => {
      const { id } = z.object({ id: z.uuid() }).parse(req.params);
      const query = HistoryQuery.parse(req.query);
      const actor = await labActor(sql, req.user);
      return withActor(sql, actor, async (tx) => {
        const { role } = await loadProject(tx, actor, id, false);
        if (role !== "owner" && role !== "trainer") throw notFound("lab project");
        const { runs, next } = await checkRuns(tx, id, query);
        // The events kept for the next session only for the trainers: shown to the learner, they would give the exercise away.
        return { runs, next, queued: query.before || role !== "trainer" ? [] : await queuedEventsOf(tx, id) };
      });
    },
  );
}
