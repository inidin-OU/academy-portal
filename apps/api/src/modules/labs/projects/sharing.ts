/**
 * Sharing a project within the organisation: the owner adds or removes people, anyone shared with
 * may leave. Sharing turns the project into a collaborative document.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ShareLabProjectRequest } from "@academy/contracts";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { withActor } from "./actor.js";
import type { LabProjectContext } from "./context.js";
import { IdParams, MAX_MEMBERS, collabSnapshot, loadProject, view } from "./shared.js";

const MemberParams = z.object({ id: z.uuid(), userId: z.uuid() });

/** The project's members; open editors reconnect after each change so their rights are checked again. */
export function registerSharing(app: FastifyInstance, ctx: LabProjectContext): void {
  const { sql, collab, authed, actorOf } = ctx;
  app.post("/v1/lab-projects/:id/members", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(ShareLabProjectRequest, req.body);
    const actor = await actorOf(req.user);
    if (actor.kind === "account")
      throw new HttpError(409, "lab_share_organisation", "projects are shared within an organisation");
    const project = await withActor(sql, actor, async (tx) => {
      const project = await loadProject(tx, actor, id, true);
      if (project.role !== "owner") throw notFound("lab project");
      if (project.row.taskId)
        throw new HttpError(409, "lab_task_project", "the copy of a class task stays with its learner");
      const [person] = await tx<{ id: string }[]>`
        select id from users where lower(email) = ${body.email} and erased_at is null and suspended_at is null and id <> ${actor.claims.sub}
      `;
      if (!person) throw new HttpError(404, "lab_share_unknown", "nobody of your organisation has this email address");
      const [count] = await tx<
        { n: number }[]
      >`select count(*)::int as n from lab_project_members where project_id = ${id}`;
      if (count!.n >= MAX_MEMBERS)
        throw new HttpError(409, "lab_share_limit", `a project is shared with at most ${MAX_MEMBERS} people`);
      await tx`
        insert into lab_project_members (project_id, tenant_id, user_id, role) values (${id}, ${actor.claims.tid}, ${person.id}, ${body.role})
        on conflict (project_id, user_id) do update set role = excluded.role
      `;
      // From now on the project is edited together; its document starts from the saved files.
      await tx`
        insert into collab_docs (tenant_id, hub_id, kind, title, snapshot, created_by, lab_project_id)
        values (${actor.claims.tid}, null, 'lab', ${project.row.title}, ${collabSnapshot(project.row.files)}, ${actor.claims.sub}, ${id})
        on conflict (lab_project_id) where lab_project_id is not null do nothing
      `;
      return view(tx, await loadProject(tx, actor, id, true));
    });
    // A changed role takes effect at once: open editors reconnect and are authorised again.
    if (project.collabDocId) collab.revoke([project.collabDocId]);
    return { project };
  });

  app.delete("/v1/lab-projects/:id/members/:userId", authed, async (req, reply) => {
    const { id, userId } = MemberParams.parse(req.params);
    const actor = await actorOf(req.user);
    if (actor.kind === "account") throw notFound("lab project");
    const docId = await withActor(sql, actor, async (tx) => {
      const project = await loadProject(tx, actor, id, false);
      // The owner removes anyone; everyone else may leave.
      if (project.role !== "owner" && userId !== actor.claims.sub) throw notFound("lab project");
      await tx`delete from lab_project_members where project_id = ${id} and user_id = ${userId}`;
      return project.row.collabDocId;
    });
    if (docId) collab.revoke([docId]);
    return reply.status(204).send();
  });
}
