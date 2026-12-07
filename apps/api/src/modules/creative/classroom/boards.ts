/** Boards a trainer sets up in a room (ADR 0103): their list, who may add to them, and their routes. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  CreateCreativeBoard,
  UpdateCreativeBoard,
  emptyCreativeBoard,
  type CreativeBoardInfo,
} from "@academy/contracts";
import type postgres from "postgres";
import type { Tx } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { creativeActor, creativeEvent, requireCreativeMember, withCreative } from "../access.js";
import { SpaceId, type ClassroomContext } from "./shared.js";

const BoardId = SpaceId.extend({ boardId: z.uuid() });
/** The room's boards; who was chosen to add to a presentation board is told to the trainers only. */
export async function boardList(tx: Tx, id: string, manages: boolean): Promise<CreativeBoardInfo[]> {
  const rows = await tx<(Omit<CreativeBoardInfo, "writerIds"> & { writerIds: string[] | null })[]>`
      select b.id, b.title, b.kind, b.everyone_adds, array(select w.member_id from creative_board_writers w where w.board_id = b.id order by w.member_id) as writer_ids
      from creative_boards b where b.space_id = ${id} and not b.archived order by b.created_at, b.id limit 100`;
  return rows.map((b) => ({ ...b, writerIds: manages ? (b.writerIds ?? []) : [] }));
}
async function boardWriters(tx: Tx, id: string, boardId: string, writerIds: string[]) {
  const unique = [...new Set(writerIds)];
  const members = unique.length
    ? await tx<{ id: string }[]>`
      select id from creative_members where space_id = ${id} and status = 'active' and role in ('student', 'trainer', 'owner') and id in ${tx(unique)}`
    : [];
  if (members.length !== unique.length)
    throw new HttpError(400, "creative_board_member", "some of these people are not in the room");
  await tx`delete from creative_board_writers where board_id = ${boardId}`;
  if (unique.length)
    await tx`insert into creative_board_writers ${tx(unique.map((memberId) => ({ boardId, memberId })))}`;
}

export function registerBoards(app: FastifyInstance, { sql, authed }: ClassroomContext) {
  app.post("/v1/creative/spaces/:id/boards", authed, async (req, reply) => {
    const { id } = SpaceId.parse(req.params);
    const body = parseBody(CreateCreativeBoard, req.body);
    const actor = await creativeActor(sql, req.user);
    const board = await withCreative(sql, actor, async (tx) => {
      const space = await requireCreativeMember(tx, id, true, true);
      const [n] = await tx<
        { n: number }[]
      >`select count(*)::int as n from creative_boards where space_id = ${id} and not archived`;
      if (n!.n >= 100) throw new HttpError(409, "creative_limit", "at most 100 boards per room");
      const [me] = await tx<{ id: string }[]>`select creative_current_member_id(${id}) as id`;
      const [row] = await tx<
        { id: string }[]
      >`insert into creative_boards (space_id, title, kind, everyone_adds, created_by)
        values (${id}, ${body.title}, ${body.kind}, ${body.kind === "presentation" && body.everyoneAdds}, ${me!.id}) returning id`;
      if (body.kind === "presentation") await boardWriters(tx, id, row!.id, body.writerIds);
      // A board for the class or a presentation has one canvas; a personal board makes one per person on their first visit.
      if (body.kind !== "person")
        await tx`insert into creative_artifacts (space_id, owner_id, kind, title, content, canvas_role, board_id)
        values (${id}, ${me!.id}, 'whiteboard', ${body.title}, ${tx.json(emptyCreativeBoard() as unknown as postgres.JSONValue)}, 'class', ${row!.id})`;
      await creativeEvent(tx, actor, space, "board.created", row!.id);
      return (await boardList(tx, id, true)).find((b) => b.id === row!.id)!;
    });
    return reply.code(201).send({ board });
  });
  app.patch("/v1/creative/spaces/:id/boards/:boardId", authed, async (req) => {
    const { id, boardId } = BoardId.parse(req.params);
    const body = parseBody(UpdateCreativeBoard, req.body);
    const actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      const space = await requireCreativeMember(tx, id, true, true);
      const [b] = await tx<
        { kind: string }[]
      >`select kind from creative_boards where id = ${boardId} and space_id = ${id} and not archived for update`;
      if (!b) throw notFound("creative board");
      if (body.title !== undefined) await tx`update creative_boards set title = ${body.title} where id = ${boardId}`;
      if (body.everyoneAdds !== undefined && b.kind === "presentation")
        await tx`update creative_boards set everyone_adds = ${body.everyoneAdds} where id = ${boardId}`;
      if (body.writerIds !== undefined && b.kind === "presentation")
        await boardWriters(tx, id, boardId, body.writerIds);
      // Removing a board keeps its canvases for the record; nobody draws on them any more.
      if (body.archived) await tx`update creative_boards set archived = true where id = ${boardId}`;
      await creativeEvent(tx, actor, space, body.archived ? "board.removed" : "board.changed", boardId);
      return { board: (await boardList(tx, id, true)).find((x) => x.id === boardId) ?? null };
    });
  });
}
