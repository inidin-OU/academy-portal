/**
 * The learning path: the courses on a person's path, in order, with their progress, and courses of
 * other organisations on a free learner's path. Its reasons are sealed in the person's vault.
 */
import type { PathStep } from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import type { PersonKeyring } from "../../crypto/person-keys.js";
import { watch, type Person } from "../memory.js";

const F_REASON = "companion_path_steps.reason";

/**
 * Courses on a free learner's one path that are another organisation's (ADR 0352): their path holds
 * courses of every organisation they learn with. Title and progress are read on the owner
 * connection, only for a course the account learns in through its own membership there, or one
 * listed publicly; progress is that membership's.
 */
export async function coursesElsewhere(
  sql: Sql,
  accountId: string,
  ids: string[],
): Promise<Map<string, { title: string; total: number; done: number }>> {
  if (!ids.length) return new Map();
  const rows = await sql<{ id: string; title: string; total: number; done: number }[]>`
    select c.id, c.title, t.total, t.done
    from courses c
    -- The account's own membership there that may learn in it; progress is that membership's.
    left join lateral (select u.id from users u where u.account_id = ${accountId} and u.tenant_id = c.tenant_id
      and u.erased_at is null and course_access(c.id, u.id) limit 1) me on true
    cross join lateral course_counted_progress(c.id, me.id) t -- what counts for them (ADR 0559)
    where c.id = any(${ids}::uuid[]) and c.status <> 'archived' and c.trashed_at is null -- a course in the trash is gone (ADR 0566)
      and (c.listed_publicly or exists (
        select 1 from users u where u.account_id = ${accountId} and u.tenant_id = c.tenant_id and u.erased_at is null and course_access(c.id, u.id)))
  `;
  return new Map(rows.map((r) => [r.id, { title: r.title, total: r.total, done: r.done }]));
}

/** `elsewhere`: for a free learner's path, the courses of other organisations (`coursesElsewhere`). */
export async function pathOf(
  tx: Tx,
  keys: PersonKeyring,
  p: Person,
  elsewhere?: (ids: string[]) => Promise<Map<string, { title: string; total: number; done: number }>>,
): Promise<PathStep[]> {
  const found = await tx<
    {
      id: string;
      courseId: string;
      title: string | null;
      reason: string | null;
      position: number;
      addedAt: Date;
      doneAt: Date | null;
      total: number;
      done: number;
    }[]
  >`
    select s.id, s.course_id, c.title, s.reason, s.position, s.added_at, s.done_at,
      t.total, t.done
    from companion_path_steps s left join courses c on c.id = s.course_id
    cross join lateral course_counted_progress(s.course_id, ${p.userId}) t -- what counts for them (ADR 0559)
    where s.user_id = ${p.userId} order by s.position
  `;
  // A step whose course isn't here is another organisation's (ADR 0352); without `elsewhere` it isn't shown, as before.
  const away = found.filter((r) => r.title === null).map((r) => r.courseId);
  const there =
    elsewhere && away.length
      ? await elsewhere(away)
      : new Map<string, { title: string; total: number; done: number }>();
  const rows = found.flatMap((r) =>
    r.title !== null ? [{ ...r, title: r.title }] : there.has(r.courseId) ? [{ ...r, ...there.get(r.courseId)! }] : [],
  );
  const out: PathStep[] = [];
  for (const r of rows) {
    out.push({
      id: r.id,
      courseId: r.courseId,
      title: r.title,
      reason: r.reason
        ? (await keys.decryptOr(tx, { tenantId: p.tenantId, userId: p.userId, field: F_REASON }, r.reason, "")) || null
        : null,
      position: r.position,
      progress: r.total ? Math.min(1, r.done / r.total) : 0,
      addedAt: r.addedAt.toISOString(),
      doneAt: r.doneAt?.toISOString() ?? null,
    });
  }
  return out;
}

/**
 * Puts a course on the person's path, at the end. Only a course they can reach in their organisation;
 * `reachable`: already checked where the course is (a free learner's course of an organisation, ADR 0352).
 */
export async function addStep(
  tx: Tx,
  keys: PersonKeyring,
  p: Person,
  step: { courseId: string; wishId?: string; reason?: string },
  reachable?: boolean,
): Promise<boolean> {
  if (reachable === false) return false;
  if (reachable === undefined) {
    const [c] = await tx<{ ok: boolean }[]>`
      select (course_access(c.id, ${p.userId}) or c.listed_publicly) as ok from courses c where c.id = ${step.courseId} and c.status = 'published'
    `;
    if (!c?.ok) return false;
  }
  const reason = step.reason ? await keys.encrypt(tx, p.userId, F_REASON, step.reason) : null;
  await tx`
    insert into companion_path_steps (tenant_id, user_id, wish_id, course_id, position, reason)
    values (${p.tenantId}, ${p.userId}, ${step.wishId ?? null}, ${step.courseId},
            (select coalesce(max(position), 0) + 1 from companion_path_steps where user_id = ${p.userId}), ${reason})
    on conflict (user_id, course_id) do nothing
  `;
  await watch(tx, p);
  return true;
}
