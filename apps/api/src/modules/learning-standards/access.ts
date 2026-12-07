import { can, type Role } from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import type { Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound } from "../../errors.js";
import { studyable } from "../learning/routes.js";

export async function currentUser(tx: Tx, claims: Claims): Promise<Claims> {
  const [u] = await tx<{ roles: Role[]; name: string; email: string }[]>`select roles,name,email from users
    where id=${claims.sub} and erased_at is null and suspended_at is null`;
  if (!u) throw forbidden();
  return { ...claims, ...u, roles: u.roles.filter((r) => claims.roles.includes(r)) };
}
export async function author(tx: Tx, claims: Claims) {
  const u = await currentUser(tx, claims);
  if (!can(u, "teach")) throw forbidden();
  return u;
}
export async function externalContext(tx: Tx, user: Claims, id: string) {
  await tx`select id from learning_objects where id=${id} for share`;
  const ctx = await studyable(tx, await currentUser(tx, user), id);
  if (ctx.learningObject.type !== "external") throw notFound("external learning item");
  return ctx;
}
export async function versionNow(tx: Tx, courseId: string): Promise<string> {
  const [r] = await tx<{ id: string | null }[]>`select course_version_now(${courseId}) as id`;
  if (!r?.id) throw new HttpError(409, "standard_publish", "publish the course before launching external content");
  return r.id;
}
export const changed = () => new HttpError(409, "standard_changed", "the learning content changed; start it again");
/** A repeated programme resets its member courses as well as direct course requirements. */
export async function roundStarted(tx: Tx, userId: string, courseId: string): Promise<Date | null> {
  const [r] = await tx<{ openedAt: Date | null }[]>`select max(r.opened_at) as opened_at from training_records r
    join training_requirements q on q.id=r.requirement_id where r.user_id=${userId} and r.status='open'
    and (q.course_id=${courseId} or q.course_id in (select b.program_id from program_blocks b
      join program_courses pc on pc.block_id=b.id where pc.course_id=${courseId}))`;
  return r?.openedAt ?? null;
}
