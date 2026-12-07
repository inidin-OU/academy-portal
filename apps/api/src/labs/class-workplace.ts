import type { ClassWorkplaceFireView, ClassWorkplaceRow } from "@academy/contracts";
import type { Tx } from "../db/client.js";
import type { LabSessions, SessionRow } from "./sessions.js";
import { fireWorkplaceEvent, workplaceChecks, workplaceEvents } from "./workplace-checks.js";
import type { ChecksRead } from "./workplace-history.js";

/**
 * A class's workplace lab for its trainers (ADR 0554): the learners' copies of its workplace tasks, their
 * scenario checks read now from the running sessions, and one manual event fired in all of them. Read inside
 * the organisation's transaction, so nothing of another organisation is ever in reach.
 */

export interface WorkplaceCopy {
  projectId: string;
  taskId: string;
  taskTitle: string;
  learnerName: string;
}

/** How many sessions are asked at once. */
const AT_ONCE = 4;

/** The class's learners' copies of its tasks in an environment with the model bridge (the workplace lab). */
export function workplaceCopies(tx: Tx, classId: string): Promise<WorkplaceCopy[]> {
  return tx<WorkplaceCopy[]>`
    select p.id as project_id, t.id as task_id, t.title as task_title, u.name as learner_name
    from lab_class_tasks t
    join lab_projects p on p.task_id = t.id and p.trashed_at is null
    join users u on u.id = p.owner_id
    join lab_environment_versions v on v.id = coalesce(p.environment_version_id, t.environment_version_id)
    where t.class_id = ${classId} and t.archived_at is null
      and (v.resolution #>> '{devcontainer,customizations,academy,modelBridge}') = 'true'
    order by t.title, u.name`;
}

/** Runs `fn` over the items, a few at a time. */
async function inTurns<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < items.length; i = next++) out[i] = await fn(items[i] as T);
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, worker));
  return out;
}

const running = async (sessions: LabSessions, projectId: string) => {
  const s = await sessions.active(projectId);
  return s?.status === "running" ? s : null;
};

const execIn = (sessions: LabSessions, s: SessionRow) => (argv: readonly string[], timeoutMs: number) =>
  sessions.execArgv(s, argv, timeoutMs);

/** What one read of a session's checks gave, for the history (ADR 0557). */
export type OnChecksRead = (copy: WorkplaceCopy, session: SessionRow, read: ChecksRead) => Promise<unknown>;

/** The rows of the overview; with `check`, each running session's checks read now (and handed to `onRead`). */
export function workplaceRows(
  sessions: LabSessions,
  copies: WorkplaceCopy[],
  check: boolean,
  onRead?: OnChecksRead,
): Promise<ClassWorkplaceRow[]> {
  return inTurns(copies, async (c) => {
    const s = await running(sessions, c.projectId);
    const row: ClassWorkplaceRow = { ...c, running: !!s, checks: null, checkError: null, last: null, queued: 0 };
    if (!s || !check) return row;
    const got: ChecksRead = await workplaceChecks(execIn(sessions, s)).catch((err: unknown) => ({
      ok: false as const,
      reason: err instanceof Error ? err.message.slice(0, 300) : "the session did not answer",
    }));
    await onRead?.(c, s, got);
    return got.ok ? { ...row, checks: got.checks } : { ...row, checkError: got.reason };
  });
}

/** The scenario's manual events, from the first running session of the class. */
export async function classEvents(sessions: LabSessions, copies: WorkplaceCopy[]) {
  const live = (await inTurns(copies, (c) => running(sessions, c.projectId))).filter((s): s is SessionRow => !!s);
  if (!live.length) return { events: [], sessions: 0, reason: "no workplace session of the class is running" };
  const [first] = live as [SessionRow, ...SessionRow[]];
  const got = await workplaceEvents(execIn(sessions, first)).catch((err: unknown) => ({
    ok: false as const,
    reason: err instanceof Error ? err.message.slice(0, 300) : "the session did not answer",
  }));
  if (!got.ok) return { events: [], sessions: live.length, reason: got.reason };
  const events = got.events.filter((e) => e.manual).map((e) => ({ name: e.name, title: e.title }));
  return { events, sessions: live.length, reason: null };
}

/** Fires the event in every running session of the class: fired, no session, or failed with why. */
export function fireInClass(
  sessions: LabSessions,
  copies: WorkplaceCopy[],
  name: string,
): Promise<ClassWorkplaceFireView["results"]> {
  return inTurns(copies, async (c) => {
    const base = { projectId: c.projectId, learnerName: c.learnerName, taskTitle: c.taskTitle };
    const s = await running(sessions, c.projectId);
    if (!s) return { ...base, outcome: "no_session" as const, reason: null };
    const r = await fireWorkplaceEvent(execIn(sessions, s), name).catch((err: unknown) => ({
      ok: false,
      reason: err instanceof Error ? err.message.slice(0, 300) : "the session did not answer",
    }));
    return r.ok
      ? { ...base, outcome: "fired" as const, reason: null }
      : { ...base, outcome: "failed" as const, reason: r.reason };
  });
}
