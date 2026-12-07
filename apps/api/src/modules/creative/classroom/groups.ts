/** The groups of a project in a room: read by its members, set all at once by the trainer. */
import type { FastifyInstance } from "fastify";
import { SetCreativeGroups, emptyCreativeBoard, type CreativeGroup } from "@academy/contracts";
import type postgres from "postgres";
import type { Tx } from "../../../db/client.js";
import { HttpError, parseBody } from "../../../errors.js";
import { creativeActor, creativeEvent, withCreative } from "../access.js";
import { ProjectId, project, type ClassroomContext } from "./shared.js";

async function groups(tx: Tx, projectId: string): Promise<CreativeGroup[]> {
  const rows = await tx<{ id: string; name: string; memberId: string | null; memberName: string | null }[]>`
      select g.id, g.name, gm.member_id, creative_member_name(gm.member_id) as member_name
      from creative_project_groups g left join creative_project_group_members gm on gm.group_id = g.id
      where g.project_id = ${projectId} order by g.name, member_name`;
  const out = new Map<string, CreativeGroup>();
  for (const r of rows) {
    const g = out.get(r.id) ?? { id: r.id, name: r.name, members: [] };
    if (r.memberId) g.members.push({ memberId: r.memberId, name: r.memberName });
    out.set(r.id, g);
  }
  return [...out.values()];
}

export function registerGroups(app: FastifyInstance, { sql, authed }: ClassroomContext) {
  app.get("/v1/creative/spaces/:id/projects/:projectId/groups", authed, async (req) => {
    const { id, projectId } = ProjectId.parse(req.params);
    const actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      await project(tx, id, projectId);
      return { groups: await groups(tx, projectId) };
    });
  });
  /** The trainer sets all groups of a project at once; each participant is in at most one. */
  app.put("/v1/creative/spaces/:id/projects/:projectId/groups", authed, async (req) => {
    const { id, projectId } = ProjectId.parse(req.params);
    const body = parseBody(SetCreativeGroups, req.body);
    const actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      const { space } = await project(tx, id, projectId, true);
      const ids = body.groups.flatMap((g) => g.memberIds);
      if (new Set(ids).size !== ids.length)
        throw new HttpError(400, "creative_group_twice", "a participant can be in one group only");
      if (new Set(body.groups.map((g) => g.name)).size !== body.groups.length)
        throw new HttpError(400, "creative_group_name", "group names must differ");
      const members = ids.length
        ? await tx<{ id: string }[]>`
        select id from creative_members where space_id = ${id} and status = 'active' and role in ('student', 'trainer', 'owner') and id in ${tx(ids)}`
        : [];
      if (members.length !== ids.length)
        throw new HttpError(400, "creative_group_member", "some of these people are not in the room");
      // Groups keep their identity by name, so their canvases stay with them (ADR 0097).
      const names = body.groups.map((g) => g.name);
      await tx`delete from creative_project_group_members where project_id = ${projectId}`;
      await tx`delete from creative_project_groups where project_id = ${projectId} and not (name = any(${names}::text[]))`;
      const [owner] = await tx<{ id: string }[]>`select creative_current_member_id(${id}) as id`;
      const [proj] = await tx<{ title: string }[]>`select title from creative_projects where id = ${projectId}`;
      for (const g of body.groups) {
        const [row] = await tx<
          { id: string }[]
        >`insert into creative_project_groups (project_id, name) values (${projectId}, ${g.name})
          on conflict (project_id, name) do update set name = excluded.name returning id`;
        if (g.memberIds.length)
          await tx`insert into creative_project_group_members ${tx(g.memberIds.map((memberId) => ({ projectId, groupId: row!.id, memberId })))}`;
        await tx`insert into creative_artifacts (space_id, owner_id, kind, title, content, canvas_role, canvas_group_id)
          values (${id}, ${owner!.id}, 'whiteboard', ${(proj!.title + " · " + g.name).slice(0, 200)}, ${tx.json(emptyCreativeBoard() as unknown as postgres.JSONValue)}, 'group', ${row!.id})
          on conflict (canvas_group_id) where canvas_role = 'group' do nothing`;
      }
      await creativeEvent(tx, actor, space, "project.groups", projectId);
      return { groups: await groups(tx, projectId) };
    });
  });
}
