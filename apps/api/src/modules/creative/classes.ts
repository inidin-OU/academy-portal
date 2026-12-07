import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Sql } from "../../db/client.js";
import { forbidden, HttpError, parseBody } from "../../errors.js";
import { creativeActor, creativeEvent, requireCreativeMember, withCreative } from "./access.js";

const Params = z.object({ id: z.uuid() });
export async function creativeClassRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const auth = { preHandler: [app.authenticateAccount] };
  app.get("/v1/creative/spaces/:id/class-source", auth, async (req, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { id } = Params.parse(req.params),
      actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      await requireCreativeMember(tx, id, true);
      const classes =
        actor.tenantId && !actor.external && actor.roles.includes("trainer")
          ? await tx<{ id: string; name: string }[]>`
        select id,name from classes c where creative_can_link_class(${id},c.id) order by name limit 200`
          : [];
      const [source] = await tx<{ classId: string; name: string }[]>`
        select l.class_id,c.name from creative_class_links l join classes c on c.id=l.class_id where l.space_id=${id}`;
      return { classes, source: source ?? null };
    });
  });
  app.put("/v1/creative/spaces/:id/class-source", auth, async (req, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { id } = Params.parse(req.params),
      { classId } = parseBody(z.object({ classId: z.uuid().nullable() }), req.body);
    const actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      const space = await requireCreativeMember(tx, id, true);
      if (space.scope !== "organisation") throw forbidden();
      await tx`select id from creative_spaces where id=${id} for update`;
      if (classId === null) {
        await tx`delete from creative_class_links where space_id=${id}`;
        await creativeEvent(tx, actor, space, "class.unlinked");
        return { invited: 0 };
      }
      await requireCreativeMember(tx, id, true, true);
      const [allowed] = await tx<{ ok: boolean }[]>`select creative_can_link_class(${id},${classId}) as ok`;
      if (!allowed?.ok) throw forbidden();
      const [existing] = await tx<
        { classId: string }[]
      >`select class_id from creative_class_links where space_id=${id}`;
      if (existing && existing.classId !== classId)
        throw new HttpError(409, "creative_class_linked", "unlink the current class first");
      const [other] = await tx<{ spaceId: string | null }[]>`select class_creative_space(${classId}) as space_id`;
      if (other?.spaceId && other.spaceId !== id)
        throw new HttpError(409, "creative_class_room", "this class already has a room");
      if (!existing)
        await tx`insert into creative_class_links(space_id,class_id,linked_by) values(${id},${classId},${actor.userId!})`;
      // Everyone in the class is a member at once (ADR 0084); the class decides, not an invitation.
      const [count] = await tx<{ n: number }[]>`select count(*)::int as n from class_members where class_id=${classId}`;
      if (count!.n > 200) throw new HttpError(409, "creative_limit", "at most 200 members per room");
      const [synced] = await tx<{ n: number }[]>`select creative_sync_class(${id}) as n`;
      await creativeEvent(tx, actor, space, "class.synced", classId);
      return { invited: synced!.n };
    });
  });
}
