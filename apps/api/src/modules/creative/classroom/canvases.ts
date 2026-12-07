/** The canvases a person may open in a room; the ones they need are made on their first visit. */
import type { FastifyInstance } from "fastify";
import { emptyCreativeBoard, type CreativeCanvases } from "@academy/contracts";
import type postgres from "postgres";
import { creativeActor, requireCreativeMember, withCreative } from "../access.js";
import { artifactJson, type ArtifactRow } from "../artifact-access.js";
import { boardList } from "./boards.js";
import { SpaceId, type ClassroomContext } from "./shared.js";

export function registerCanvases(app: FastifyInstance, { sql, authed }: ClassroomContext) {
  /**
   * The canvases of a room this person may open (ADR 0097, 0103): their own sketchbook (made on first
   * visit), the class canvas (made on a trainer's first visit), their groups' canvases, the trainer's
   * boards (their own copy of a personal board, made on first visit; the shared canvas of a class or
   * presentation board), and other people's canvases they may see (trainers all; in an open room, everyone).
   */
  app.get("/v1/creative/spaces/:id/canvases", authed, async (req): Promise<CreativeCanvases> => {
    const { id } = SpaceId.parse(req.params);
    const actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      const space = await requireCreativeMember(tx, id);
      const [me] = await tx<{ id: string | null }[]>`select creative_current_member_id(${id}) as id`;
      const active = space.status === "active",
        author = ["owner", "trainer", "student"].includes(space.role),
        manages = ["owner", "trainer"].includes(space.role);
      const empty = tx.json(emptyCreativeBoard() as unknown as postgres.JSONValue);
      if (active && author && me?.id)
        await tx`insert into creative_artifacts (space_id, owner_id, kind, title, content, canvas_role)
        values (${id}, ${me.id}, 'whiteboard', ${"Canvas"}, ${empty}, 'person') on conflict (space_id, owner_id) where canvas_role = 'person' and board_id is null do nothing`;
      if (active && manages && me?.id)
        await tx`insert into creative_artifacts (space_id, owner_id, kind, title, content, canvas_role)
        values (${id}, ${me.id}, 'whiteboard', ${"Class canvas"}, ${empty}, 'class') on conflict (space_id) where canvas_role = 'class' and board_id is null do nothing`;
      const boards = await boardList(tx, id, manages);
      if (active && author && me?.id)
        for (const b of boards.filter((x) => x.kind === "person"))
          await tx`
        insert into creative_artifacts (space_id, owner_id, kind, title, content, canvas_role, board_id)
        values (${id}, ${me.id}, 'whiteboard', ${b.title}, ${empty}, 'person', ${b.id})
        on conflict (board_id, owner_id) where canvas_role = 'person' and board_id is not null do nothing`;
      const rows = await tx<(ArtifactRow & { groupName: string | null; projectTitle: string | null })[]>`
        select a.*, creative_member_name(a.owner_id) as owner_name, coalesce(a.owner_id = creative_current_member_id(a.space_id), false) as mine,
          creative_artifact_permission(a, true) as editable, g.name as group_name, p.title as project_title
        from creative_artifacts a left join creative_project_groups g on g.id = a.canvas_group_id left join creative_projects p on p.id = g.project_id
          left join creative_boards b on b.id = a.board_id
        where a.space_id = ${id} and a.canvas_role is not null and not a.archived and (b.id is null or not b.archived)
        order by a.canvas_role, owner_name, g.name limit 1000`;
      const json = (r: (typeof rows)[number]) => artifactJson(r);
      const own = rows.filter((r) => !r.boardId);
      return {
        mine: own.find((r) => r.canvasRole === "person" && r.mine)
          ? json(own.find((r) => r.canvasRole === "person" && r.mine)!)
          : null,
        classCanvas: own.find((r) => r.canvasRole === "class")
          ? json(own.find((r) => r.canvasRole === "class")!)
          : null,
        groups: own
          .filter((r) => r.canvasRole === "group")
          .map((r) => ({ groupName: r.groupName, projectTitle: r.projectTitle, canvas: json(r) })),
        people: own
          .filter((r) => r.canvasRole === "person" && !r.mine)
          .map((r) => ({ name: r.ownerName, canvas: json(r) })),
        boards: boards.map((board) => {
          const here = rows.filter((r) => r.boardId === board.id);
          const mine = here.find((r) => r.canvasRole === "person" && r.mine),
            shared = here.find((r) => r.canvasRole === "class");
          return {
            board,
            mine: mine ? json(mine) : null,
            canvas: shared ? json(shared) : null,
            people: here
              .filter((r) => r.canvasRole === "person" && !r.mine)
              .map((r) => ({ name: r.ownerName, canvas: json(r) })),
          };
        }),
      };
    });
  });
}
