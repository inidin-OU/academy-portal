// The workplace lab's queue of events: events planned for a class's copies, fired when each copy is ready.
import { setTimeout as pause } from "node:timers/promises";
import type { Sql, Tx } from "../db/client.js";
import type { LabSessions, SessionRow } from "./sessions.js";
import { fireWorkplaceEvent, WORKPLACE_NAME, workplaceEvents } from "./workplace-checks.js";
import { warnIgnored } from "../logging/ignored.js";

/**
 * Class events kept for a learner's next session (ADR 0557). A trainer's class event can wait for the copies whose
 * session isn't running; right after the copy's next session start, once the workplace app answers, each waiting
 * event is fired once and marked done. A waiting event expires after 7 days (the table's default) and is dropped
 * when the learner's scenario no longer lists it as a manual event. The name is checked as at sending: the pattern
 * here and in the table, and fireWorkplaceEvent fires only a manual event of that very session's own list.
 */

const shorten = (s: string) => s.slice(0, 300);

/** Keeps the event for one copy: queued, or already waiting there. */
export async function queueEvent(
  tx: Tx,
  e: { tenantId: string; projectId: string; classId: string; name: string; title: string; by: string },
): Promise<"queued" | "already_queued"> {
  if (!WORKPLACE_NAME.test(e.name)) throw new Error("not an event name");
  // One waiting past its time no longer counts: it is marked expired first, so the new one can wait.
  await tx`
    update lab_workplace_queued_events set status = 'expired', done_at = now()
    where project_id = ${e.projectId} and name = ${e.name} and status = 'queued' and expires_at <= now()`;
  const [row] = await tx<{ id: string }[]>`
    insert into lab_workplace_queued_events (tenant_id, project_id, class_id, name, title, queued_by)
    values (${e.tenantId}, ${e.projectId}, ${e.classId}, ${e.name}, ${e.title.slice(0, 200)}, ${e.by})
    on conflict (project_id, name) where status = 'queued' do nothing
    returning id`;
  return row ? "queued" : "already_queued";
}

/** Cancels one waiting event of the class; its name when there was one, else null. */
export async function cancelQueued(tx: Tx, classId: string, id: string): Promise<string | null> {
  const [row] = await tx<{ name: string }[]>`
    update lab_workplace_queued_events set status = 'cancelled', done_at = now()
    where id = ${id} and class_id = ${classId} and status = 'queued' returning name`;
  return row?.name ?? null;
}

export interface QueueDeps {
  sql: Sql;
  sessions: LabSessions;
  log: { error(obj: unknown, msg?: string): void; info?(obj: unknown, msg?: string): void };
}

/** How long a new session's workplace app may take to answer: tries × pause. */
const TRIES = 18;
const PAUSE_MS = 5_000;

/**
 * Fires the copy's waiting events in its new session: called right after the start (not awaited by it). Waits
 * until the workplace app lists its events; when it never does, or the session ends first, they keep waiting for
 * the next start.
 */
export async function fireQueuedEvents(
  deps: QueueDeps,
  session: SessionRow,
  opts: { tries?: number; pauseMs?: number } = {},
): Promise<void> {
  const { sql, sessions } = deps;
  if (!session.spec.modelBridge) return;
  await sql`
    update lab_workplace_queued_events set status = 'expired', done_at = now()
    where project_id = ${session.projectId} and status = 'queued' and expires_at <= now()`;
  const waiting = await sql<{ id: string; name: string }[]>`
    select id, name from lab_workplace_queued_events
    where project_id = ${session.projectId} and status = 'queued' order by created_at`;
  if (!waiting.length) return;
  const exec = (argv: readonly string[], timeoutMs: number) => sessions.execArgv(session, argv, timeoutMs);
  let listed: Awaited<ReturnType<typeof workplaceEvents>> | null = null;
  for (let i = 0; i < (opts.tries ?? TRIES); i++) {
    if (i) await pause(opts.pauseMs ?? PAUSE_MS, undefined, { ref: false });
    const now = await sessions.active(session.projectId);
    if (now?.id !== session.id || now.status !== "running") return;
    listed = await workplaceEvents(exec).catch(
      warnIgnored(
        "labs.workplace-events",
        "the workplace's events couldn't be read: the session's queue waits for the next look",
        null,
      ),
    );
    if (listed?.ok) break;
  }
  if (!listed?.ok) return;
  const manual = new Set(listed.events.filter((e) => e.manual).map((e) => e.name));
  for (const w of waiting) {
    if (!manual.has(w.name)) {
      await sql`
        update lab_workplace_queued_events set status = 'dropped', done_at = now(), session_id = ${session.id},
          reason = 'the scenario no longer has this manual event'
        where id = ${w.id} and status = 'queued'`;
      continue;
    }
    // Taken first, so it goes once even if a second start or a cancel comes at the same moment.
    const [taken] = await sql<{ id: string }[]>`
      update lab_workplace_queued_events set status = 'fired', done_at = now(), session_id = ${session.id}
      where id = ${w.id} and status = 'queued' and expires_at > now() returning id`;
    if (!taken) continue;
    const r = await fireWorkplaceEvent(exec, w.name).catch((err: unknown) => ({
      ok: false,
      reason: err instanceof Error ? err.message : "the session did not answer",
    }));
    if (!r.ok)
      await sql`
        update lab_workplace_queued_events set status = 'failed', reason = ${shorten(r.reason ?? "failed")}
        where id = ${w.id}`;
  }
}

/** The start hook's part: fires in the background and never fails the start. */
export function afterStart(deps: QueueDeps, session: SessionRow): void {
  void fireQueuedEvents(deps, session).catch((err: unknown) =>
    deps.log.error({ err, session: session.id }, "firing the waiting class events failed"),
  );
}

/** A session start hook that also fires the copy's waiting class events (in the background), then does `next`. */
export const alsoQueuedEvents =
  (deps: QueueDeps, next?: (session: SessionRow) => Promise<unknown>) =>
  (session: SessionRow): Promise<unknown> => {
    afterStart(deps, session);
    return next ? next(session) : Promise.resolve();
  };

/**
 * What happens when a session is ready and before it stops: Git (ADR 0195) sets up origin and takes back what was
 * pushed, and the copy's waiting class events go in (in the background).
 */
export const sessionHooks = (
  git: { setUp(s: SessionRow): Promise<unknown>; sync(s: SessionRow): Promise<unknown> },
  deps: QueueDeps,
) => ({ started: alsoQueuedEvents(deps, (s) => git.setUp(s)), stopping: (s: SessionRow) => git.sync(s) });
