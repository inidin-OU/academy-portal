import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import {
  FireWorkplaceEventRequest,
  type ClassWorkplaceEventsView,
  type ClassWorkplaceFireView,
  type ClassWorkplaceRow,
  type ClassWorkplaceView,
  type WorkplaceCheckTrigger,
} from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import {
  classEvents,
  fireInClass,
  workplaceCopies,
  workplaceRows,
  type WorkplaceCopy,
} from "../../labs/class-workplace.js";
import type { LabSessions } from "../../labs/sessions.js";
import { WORKPLACE_NAME } from "../../labs/workplace-checks.js";
import { copySummaries, keepCheckRun } from "../../labs/workplace-history.js";
import { cancelQueued, queueEvent } from "../../labs/workplace-queue.js";
import { teachesClass } from "./class-teachers.js";

const IdParams = z.object({ id: z.uuid() });
const CopyParams = z.object({ id: z.uuid(), projectId: z.uuid() });
const QueuedParams = z.object({ id: z.uuid(), queuedId: z.uuid() });
const EventParams = z.object({ id: z.uuid(), name: z.string().regex(WORKPLACE_NAME) });
/** Seconds before the same event can be sent to the same class again. */
const EVENT_PAUSE_S = 30;
/** How long the class's event list read from a session is kept, for sending while no session runs (ADR 0557). */
const EVENTS_SEEN_S = 7 * 24 * 3600;

interface Deps {
  sql: Sql;
  sessions: LabSessions;
  redis: Redis;
}
type Who = { tid: string; sub: string };
type SeenEvents = { events: { name: string; title: string }[]; seenAt: string };

const seenKey = (classId: string) => `lab:class-events-seen:${classId}`;

/** The class's workplace copies, for a person who teaches it; anyone else hears "not found". */
const copiesFor = (sql: Sql, who: Who, classId: string): Promise<WorkplaceCopy[]> =>
  withTenant(sql, { tenantId: who.tid }, async (tx) => {
    if (!(await teachesClass(tx, classId, who.sub))) throw notFound("class");
    return workplaceCopies(tx, classId);
  });

/** The rows with their newest stored run and waiting events; with `trigger`, the checks read now and kept. */
async function rowsOf(
  { sql, sessions }: Deps,
  who: Who,
  copies: WorkplaceCopy[],
  trigger: WorkplaceCheckTrigger | null,
  log: { error(obj: unknown, msg?: string): void },
): Promise<ClassWorkplaceRow[]> {
  const rows = await workplaceRows(
    sessions,
    copies,
    !!trigger,
    trigger
      ? (c, s, read) =>
          keepCheckRun(sql, log, {
            tenantId: who.tid,
            projectId: c.projectId,
            sessionId: s.id,
            trigger,
            by: { userId: who.sub },
            read,
          })
      : undefined,
  );
  const summaries = await withTenant(sql, { tenantId: who.tid }, (tx) =>
    copySummaries(
      tx,
      rows.map((r) => r.projectId),
    ),
  );
  return rows.map((r) => ({ ...r, ...summaries.get(r.projectId) }));
}

/** The class's manual events: read from a running session (and kept), else the list last read, with its time. */
async function eventsOf({ sessions, redis }: Deps, classId: string, copies: WorkplaceCopy[]) {
  const live = await classEvents(sessions, copies);
  if (live.sessions && !live.reason) {
    const seen: SeenEvents = { events: live.events, seenAt: new Date().toISOString() };
    await redis.set(seenKey(classId), JSON.stringify(seen), "EX", EVENTS_SEEN_S);
    return { ...live, seenAt: null };
  }
  if (live.sessions) return { ...live, seenAt: null };
  const kept = await redis.get(seenKey(classId));
  const seen = kept ? (JSON.parse(kept) as SeenEvents) : null;
  return seen ? { ...live, events: seen.events, seenAt: seen.seenAt } : { ...live, seenAt: null };
}

/** Sends the event to the running sessions and, with `queue`, keeps it for the others; audited with counts only. */
async function sendToClass(deps: Deps, who: Who, classId: string, name: string, queue: boolean) {
  const { sql, sessions, redis } = deps;
  const copies = await copiesFor(sql, who, classId);
  // Kept only for an event the class's scenario lists (read now, or last read): never a free name.
  const listed = queue ? (await eventsOf(deps, classId, copies)).events.find((e) => e.name === name) : null;
  if (queue && !listed)
    throw new HttpError(409, "workplace_event_unknown", "the class's scenario has no such manual event");
  // One sending of an event to a class at a time, and not again within half a minute (a second click).
  if ((await redis.set(`lab:class-event:${classId}:${name}`, who.sub, "EX", EVENT_PAUSE_S, "NX")) !== "OK")
    throw new HttpError(429, "workplace_event_busy", "this event was just sent to the class; wait half a minute");
  const results = await fireInClass(sessions, copies, name);
  const count = (o: string) => results.filter((r) => r.outcome === o).length;
  await withTenant(sql, { tenantId: who.tid }, async (tx) => {
    if (listed)
      for (const r of results.filter((x) => x.outcome === "no_session")) {
        const at = { tenantId: who.tid, projectId: r.projectId, classId, name, title: listed.title, by: who.sub };
        r.outcome = await queueEvent(tx, at);
      }
    await audit(tx, {
      tenantId: who.tid,
      actorId: who.sub,
      action: "class.workplace_event",
      target: classId,
      // Counts only: no learner, no content.
      details: {
        event: name,
        sessions: count("fired") + count("failed"),
        fired: count("fired"),
        noSession: count("no_session"),
        failed: count("failed"),
        queued: count("queued"),
        alreadyQueued: count("already_queued"),
      },
    });
  });
  return { event: name, results };
}

/**
 * A class's workplace lab for who teaches it (ADR 0554, 0557): its learners' copies with their scenario checks
 * (each read kept in the learner's history), and a manual event fired in all of their running sessions at once,
 * or kept for the next start of the others. Only the class's own teachers, in their organisation.
 */
export async function classWorkplaceRoutes(app: FastifyInstance, deps: Deps) {
  const { sql } = deps;
  const teaching = { preHandler: [app.authenticate, requirePermission("teach")] };
  const whoOf = (user: Who): Who => ({ tid: user.tid, sub: user.sub });

  app.get("/v1/classes/:id/workplace", teaching, async (req): Promise<ClassWorkplaceView> => {
    const { id } = IdParams.parse(req.params);
    const who = whoOf(req.user);
    return { rows: await rowsOf(deps, who, await copiesFor(sql, who, id), null, req.log), checkedAt: null };
  });

  // Reads the checks now in every running session (a few at a time) and keeps each run.
  app.post("/v1/classes/:id/workplace/checks", teaching, async (req): Promise<ClassWorkplaceView> => {
    const { id } = IdParams.parse(req.params);
    const who = whoOf(req.user);
    const rows = await rowsOf(deps, who, await copiesFor(sql, who, id), "class", req.log);
    return { rows, checkedAt: new Date().toISOString() };
  });

  // One learner's checks now.
  app.post("/v1/classes/:id/workplace/checks/:projectId", teaching, async (req): Promise<ClassWorkplaceRow> => {
    const { id, projectId } = CopyParams.parse(req.params);
    const who = whoOf(req.user);
    const copy = (await copiesFor(sql, who, id)).filter((c) => c.projectId === projectId);
    if (!copy.length) throw notFound("lab project");
    const [row] = await rowsOf(deps, who, copy, "learner", req.log);
    return row!;
  });

  app.get("/v1/classes/:id/workplace/events", teaching, async (req): Promise<ClassWorkplaceEventsView> => {
    const { id } = IdParams.parse(req.params);
    return eventsOf(deps, id, await copiesFor(sql, whoOf(req.user), id));
  });

  app.post("/v1/classes/:id/workplace/events/:name", teaching, async (req): Promise<ClassWorkplaceFireView> => {
    const parsed = EventParams.safeParse(req.params);
    if (!parsed.success) throw new HttpError(400, "workplace_event_name", "not an event name");
    const { queue } = parseBody(FireWorkplaceEventRequest, req.body ?? {});
    return sendToClass(deps, whoOf(req.user), parsed.data.id, parsed.data.name, queue);
  });

  // Cancels an event waiting for one learner's next session.
  app.delete("/v1/classes/:id/workplace/queued/:queuedId", teaching, async (req) => {
    const { id, queuedId } = QueuedParams.parse(req.params);
    const who = whoOf(req.user);
    await withTenant(sql, { tenantId: who.tid }, async (tx) => {
      if (!(await teachesClass(tx, id, who.sub))) throw notFound("class");
      const name = await cancelQueued(tx, id, queuedId);
      if (!name) throw notFound("waiting event");
      await audit(tx, {
        tenantId: who.tid,
        actorId: who.sub,
        action: "class.workplace_event_cancelled",
        target: id,
        details: { event: name, cancelled: 1 },
      });
    });
    return { ok: true };
  });
}
