import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { SaveLiveResource, type LiveResource, type LiveResourceCalendar } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { requirePermission } from "../../auth/plugin.js";
import { lockLive, liveActor } from "./logistics-common.js";

export async function resourceIds(tx: Tx, id: string): Promise<string[]> {
  return (
    await tx<
      { resourceId: string }[]
    >`select resource_id from live_session_resources where session_id=${id} order by resource_id`
  ).map((r) => r.resourceId);
}
interface Plan {
  id: string;
  tenantId: string;
  hostId: string;
  start: string | Date;
  minutes: number;
  capacity: number | null;
  presenterIds: string[];
}
/** Called in the same transaction as session creation/update, under lockLive. */
export async function reserveResources(tx: Tx, s: Plan, ids: string[]) {
  const wanted = [...new Set(ids)];
  const resources = wanted.length
    ? await tx<LiveResource[]>`select * from live_resources where id in ${tx(wanted)} and active`
    : [];
  if (resources.length !== wanted.length) throw new HttpError(409, "resource_unavailable", "a resource is unavailable");
  const rooms = resources.filter((r) => r.kind === "room");
  if (rooms.length > 1) throw new HttpError(400, "resource_one_room", "choose one room");
  if (rooms.some((r) => r.capacity !== null && (s.capacity === null || s.capacity > r.capacity)))
    throw new HttpError(409, "resource_capacity", "the session exceeds room capacity");
  const end = new Date(new Date(s.start).getTime() + s.minutes * 60000);
  if (wanted.length) {
    const [conflict] =
      await tx`select 1 from live_session_resources r join live_sessions x on x.id=r.session_id where r.resource_id in ${tx(wanted)} and x.id<>${s.id} and x.status in ('scheduled','live') and x.scheduled_start<${end} and x.scheduled_start+make_interval(mins=>x.duration_minutes)>${s.start} limit 1`;
    if (conflict) throw new HttpError(409, "resource_conflict", "a resource is already booked at this time");
  }
  const trainers = [...new Set([s.hostId, ...s.presenterIds])];
  const [trainerBusy] =
    await tx`select 1 from live_sessions x where x.id<>${s.id} and x.status in ('scheduled','live') and x.invitees is null and x.scheduled_start<${end} and x.scheduled_start+make_interval(mins=>x.duration_minutes)>${s.start} and (${wanted.length > 0} or exists(select 1 from live_session_resources r where r.session_id=x.id)) and (x.host_id in ${tx(trainers)} or exists(select 1 from live_session_presenters p where p.session_id=x.id and p.user_id in ${tx(trainers)})) limit 1`;
  if (trainerBusy) throw new HttpError(409, "resource_trainer_busy", "a trainer is already scheduled at this time");
  await tx`delete from live_session_resources where session_id=${s.id}`;
  for (const id of wanted)
    await tx`insert into live_session_resources(tenant_id,session_id,resource_id) values(${s.tenantId},${s.id},${id})`;
}
export async function resourceRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const auth = { preHandler: [app.authenticate] };
  app.addHook("onSend", async (_req, reply) => {
    reply.header("cache-control", "no-store");
  });
  app.get("/v1/live-resources", auth, (req) =>
    withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
      await liveActor(tx, req.user, "teach");
      return {
        resources: [...(await tx<LiveResource[]>`select * from live_resources order by active desc,kind,name,id`)],
      };
    }),
  );
  app.post(
    "/v1/live-resources",
    { preHandler: [app.authenticate, requirePermission("manageOrg")] },
    async (req, reply) => {
      const b = parseBody(SaveLiveResource, req.body);
      const resource = await withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
        await lockLive(tx, req.user.tid);
        await liveActor(tx, req.user, "manageOrg");
        const [r] = await tx<
          LiveResource[]
        >`insert into live_resources(tenant_id,kind,name,location,capacity,active) values(${req.user.tid},${b.kind},${b.name},${b.location},${b.capacity},${b.active}) returning *`;
        await audit(tx, {
          tenantId: req.user.tid,
          actorId: req.user.sub,
          action: "live.resource_created",
          target: r!.id,
        });
        return r!;
      });
      return reply.status(201).send({ resource });
    },
  );
  app.put("/v1/live-resources/:id", { preHandler: [app.authenticate, requirePermission("manageOrg")] }, async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params),
      b = parseBody(SaveLiveResource, req.body);
    return withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
      await lockLive(tx, req.user.tid);
      await liveActor(tx, req.user, "manageOrg");
      const [old] = await tx<LiveResource[]>`select * from live_resources where id=${id}`;
      if (!old) throw notFound("resource");
      const [inUse] =
        await tx`select 1 from live_session_resources r join live_sessions s on s.id=r.session_id where r.resource_id=${id} and s.status in ('scheduled','live') and s.scheduled_start+make_interval(mins=>s.duration_minutes)>now() and (${!b.active || old.kind !== b.kind} or (${b.kind === "room" && b.capacity !== null} and (s.capacity is null or s.capacity>${b.capacity}))) limit 1`;
      if (inUse)
        throw new HttpError(409, "resource_in_use", "release future reservations before changing this resource");
      const [resource] = await tx<
        LiveResource[]
      >`update live_resources set kind=${b.kind},name=${b.name},location=${b.location},capacity=${b.capacity},active=${b.active} where id=${id} returning *`;
      await audit(tx, { tenantId: req.user.tid, actorId: req.user.sub, action: "live.resource_changed", target: id });
      return { resource };
    });
  });
  app.get("/v1/live-resources/calendar", auth, async (req): Promise<LiveResourceCalendar> => {
    const q = z
      .object({ from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) })
      .parse(req.query);
    if (Date.parse(q.to) <= Date.parse(q.from) || Date.parse(q.to) - Date.parse(q.from) > 93 * 86400000)
      throw new HttpError(400, "resource_range", "choose a range of up to 93 days");
    return withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
      await liveActor(tx, req.user, "teach");
      const resources = [...(await tx<LiveResource[]>`select * from live_resources order by kind,name,id`)];
      const rows = await tx<
        { sessionId: string; title: string; start: Date; end: Date; hostName: string; status: string }[]
      >`select s.id as session_id,s.title,s.scheduled_start as start,s.scheduled_start+make_interval(mins=>s.duration_minutes) as end,u.name as host_name,s.status from live_sessions s join users u on u.id=s.host_id where s.invitees is null and s.status in ('scheduled','live') and s.scheduled_start<${q.to} and s.scheduled_start+make_interval(mins=>s.duration_minutes)>${q.from} and exists(select 1 from live_session_resources r where r.session_id=s.id) order by s.scheduled_start,s.id limit 1001`;
      const bookings = await Promise.all(
        rows.slice(0, 1000).map(async (r) => ({
          ...r,
          start: r.start.toISOString(),
          end: r.end.toISOString(),
          resourceIds: await resourceIds(tx, r.sessionId),
        })),
      );
      return { resources, bookings, truncated: rows.length > 1000 };
    });
  });
}
