import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import type { LabStates } from "../../labs/states.js";
import { LabModelLog } from "../../labs/model-log.js";
import type { Services } from "../../services.js";
import { labModelLogRoutes } from "./model-routes.js";
import type { LabSessions } from "../../labs/sessions.js";
import type { Redis } from "ioredis";
import { classWorkplaceRoutes } from "./class-workplace.js";
import { workplaceHistoryRoutes } from "./workplace-history-routes.js";
import { labActor, loadProject, withActor } from "./projects.js";

const Params = z.object({ id: z.uuid(), stateId: z.uuid() });

/**
 * A saved state of one's own lab project as a file (ADR 0187; Art. 15, 20 GDPR): the archive a
 * session left (services' dumps, binary files), decrypted, for the project's owner only. The data
 * export lists the states and points here, as it does for git bundles.
 */
export async function labStateDownloadRoutes(
  app: FastifyInstance,
  {
    sql,
    states,
    log,
    sessions,
    redis,
  }: { sql: Sql; states: LabStates; log?: LabModelLog; sessions?: LabSessions; redis?: Redis },
) {
  // The project's agent log, read-only (ADR 0550).
  if (log) await labModelLogRoutes(app, { sql, log });
  // A class's workplace lab for its trainers: checks and manual events (ADR 0554).
  if (sessions && redis) await classWorkplaceRoutes(app, { sql, sessions, redis });
  // A learner's stored workplace checks and waiting class events, for them and the class's trainers (ADR 0557).
  await workplaceHistoryRoutes(app, { sql });
  app.get("/v1/lab-projects/:id/states/:stateId", { preHandler: [app.authenticateAccount] }, async (req, reply) => {
    const { id, stateId } = Params.parse(req.params);
    const actor = await labActor(sql, req.user);
    const project = await withActor(sql, actor, async (tx) => {
      const loaded = await loadProject(tx, actor, id, false);
      if (loaded.role !== "owner") throw new HttpError(404, "not_found", "lab project not found");
      return loaded.row;
    });
    const archive = await states.read({ id: project.id, tenantId: project.tenantId }, stateId);
    if (!archive) throw new HttpError(404, "not_found", "saved state not found");
    return reply
      .header("content-type", "application/x-tar")
      .header("content-disposition", `attachment; filename="lab-state-${stateId}.tar"`)
      .header("cache-control", "no-store")
      .send(archive);
  });
}

/** The options of a lab project's own data routes: its saved states, its agent log, and its class's workplace lab. */
export const labProjectDataOptions = (
  s: Pick<Services, "sql" | "labStates" | "keyring" | "kms" | "labSessions" | "redis">,
) => ({
  sql: s.sql,
  redis: s.redis,
  states: s.labStates,
  sessions: s.labSessions,
  log: new LabModelLog({ sql: s.sql, keyring: s.keyring, kms: s.kms }),
});
