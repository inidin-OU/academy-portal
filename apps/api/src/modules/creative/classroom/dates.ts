/** A room's dates (consultations, walkthroughs, deadlines and others), each perhaps tied to one of its projects. */
import type { FastifyInstance } from "fastify";
import { CreativeDateInput, type CreativeDate } from "@academy/contracts";
import type { Tx } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { creativeActor, creativeEvent, requireCreativeMember, withCreative } from "../access.js";
import { DateId, SpaceId, type ClassroomContext } from "./shared.js";

type DateRow = Omit<CreativeDate, "startsAt" | "endsAt"> & { startsAt: Date; endsAt: Date | null };
const dateJson = (d: DateRow): CreativeDate => ({
  ...d,
  startsAt: d.startsAt.toISOString(),
  endsAt: d.endsAt?.toISOString() ?? null,
});
const DATE_COLUMNS = (tx: Tx) => tx`id, kind, title, starts_at, ends_at, link, note, project_id`;

const dateProject = async (tx: Tx, id: string, projectId: string | null) => {
  if (!projectId) return;
  const [p] = await tx`select id from creative_projects where id = ${projectId} and space_id = ${id}`;
  if (!p) throw notFound("creative project");
};

export function registerDates(app: FastifyInstance, { sql, authed }: ClassroomContext) {
  app.get("/v1/creative/spaces/:id/dates", authed, async (req) => {
    const { id } = SpaceId.parse(req.params);
    const actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      await requireCreativeMember(tx, id);
      const rows = await tx<
        DateRow[]
      >`select ${DATE_COLUMNS(tx)} from creative_dates where space_id = ${id} order by starts_at, id limit 300`;
      return { dates: rows.map(dateJson) };
    });
  });
  app.post("/v1/creative/spaces/:id/dates", authed, async (req, reply) => {
    const { id } = SpaceId.parse(req.params);
    const body = parseBody(CreativeDateInput, req.body);
    const actor = await creativeActor(sql, req.user);
    const date = await withCreative(sql, actor, async (tx) => {
      const space = await requireCreativeMember(tx, id, true, true);
      const [n] = await tx<{ n: number }[]>`select count(*)::int as n from creative_dates where space_id = ${id}`;
      if (n!.n >= 300) throw new HttpError(409, "creative_limit", "at most 300 dates per room");
      if (body.endsAt && body.endsAt < body.startsAt)
        throw new HttpError(400, "creative_date_order", "the end comes before the start");
      await dateProject(tx, id, body.projectId);
      const [row] = await tx<DateRow[]>`
        insert into creative_dates (space_id, project_id, kind, title, starts_at, ends_at, link, note)
        values (${id}, ${body.projectId}, ${body.kind}, ${body.title}, ${body.startsAt}, ${body.endsAt}, ${body.link}, ${body.note})
        returning ${DATE_COLUMNS(tx)}`;
      await creativeEvent(tx, actor, space, "date.created", row!.id);
      return dateJson(row!);
    });
    return reply.status(201).send({ date });
  });
  app.put("/v1/creative/spaces/:id/dates/:dateId", authed, async (req) => {
    const { id, dateId } = DateId.parse(req.params);
    const body = parseBody(CreativeDateInput, req.body);
    const actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      const space = await requireCreativeMember(tx, id, true, true);
      if (body.endsAt && body.endsAt < body.startsAt)
        throw new HttpError(400, "creative_date_order", "the end comes before the start");
      await dateProject(tx, id, body.projectId);
      const [row] = await tx<DateRow[]>`
        update creative_dates set project_id = ${body.projectId}, kind = ${body.kind}, title = ${body.title}, starts_at = ${body.startsAt},
          ends_at = ${body.endsAt}, link = ${body.link}, note = ${body.note}
        where id = ${dateId} and space_id = ${id} returning ${DATE_COLUMNS(tx)}`;
      if (!row) throw notFound("date");
      await creativeEvent(tx, actor, space, "date.updated", dateId);
      return { date: dateJson(row) };
    });
  });
  app.delete("/v1/creative/spaces/:id/dates/:dateId", authed, async (req) => {
    const { id, dateId } = DateId.parse(req.params);
    const actor = await creativeActor(sql, req.user);
    await withCreative(sql, actor, async (tx) => {
      const space = await requireCreativeMember(tx, id, true, true);
      const rows = await tx`delete from creative_dates where id = ${dateId} and space_id = ${id}`;
      if (!rows.count) throw notFound("date");
      await creativeEvent(tx, actor, space, "date.deleted", dateId);
    });
    return { ok: true };
  });
}
