import { HttpError, notFound } from "../../errors.js";
import type { Tx } from "../../db/client.js";

export interface Member {
  id: string;
  mentorId: string;
  menteeId: string;
  status: "active" | "archived";
  /** The other one of the two. */
  other: string;
}

/**
 * The workspace, if the person is one of its two members; 404 for everyone else (staff and admins
 * included). Row-level security says the same in the database; this is the check in code.
 */
export async function member(tx: Tx, userId: string, id: string): Promise<Member> {
  const [w] = await tx<Omit<Member, "other">[]>`
    select id, mentor_id, mentee_id, status from mentoring_workspaces where id = ${id} and ${userId} in (mentor_id, mentee_id)
  `;
  if (!w) throw notFound("workspace");
  return { ...w, other: w.mentorId === userId ? w.menteeId : w.mentorId };
}

/** Archived workspaces stay readable; nothing new goes in. */
export function activeOnly(w: Pick<Member, "status">): void {
  if (w.status !== "active") throw new HttpError(409, "archived", "this workspace is archived");
}

/** The active workspace of a mentor and mentee: the one they have, or a new one. */
export async function workspaceFor(tx: Tx, tenantId: string, mentorId: string, menteeId: string): Promise<string> {
  const [created] = await tx<{ id: string }[]>`
    insert into mentoring_workspaces (tenant_id, mentor_id, mentee_id) values (${tenantId}, ${mentorId}, ${menteeId})
    on conflict (tenant_id, mentor_id, mentee_id) where status = 'active' do nothing
    returning id
  `;
  if (created) {
    // Being mentored makes someone a mentee in this organisation.
    await tx`update users set roles = array_append(roles, 'mentee') where id = ${menteeId} and not 'mentee' = any(roles)`;
    return created.id;
  }
  const [existing] = await tx<{ id: string }[]>`
    select id from mentoring_workspaces where mentor_id = ${mentorId} and mentee_id = ${menteeId} and status = 'active'
  `;
  return existing!.id;
}
