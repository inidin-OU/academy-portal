/**
 * A mentor's own side: their profile and their free slots. Only people with the mentor permission reach these
 * routes, so they form their own group.
 */
import type { FastifyInstance } from "fastify";
import {
  CreateSlotsRequest,
  UpdateMentorProfileRequest,
  type MentorProfile,
  type MentorSlot,
} from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import type { MentoringContext } from "./context.js";
import { IdParams, SLOT_SELECT, isExclusionViolation, scoped, toSlot, type SlotRow } from "./shared.js";

/** Registers GET and PUT /v1/mentors/me and adding and deleting the mentor's slots. */
export function registerMentorProfile(app: FastifyInstance, { sql, mentors }: MentoringContext) {
  app.get("/v1/mentors/me", mentors, async (req) => {
    const user = req.user;
    return withTenant(sql, scoped(user), async (tx) => {
      const [p] = await tx<MentorProfile[]>`
        select p.user_id, u.name, p.headline, p.bio, p.expertise, p.active, p.requires_package
        from mentor_profiles p join users u on u.id = p.user_id where p.user_id = ${user.sub}
      `;
      const slots = await tx<
        SlotRow[]
      >`${SLOT_SELECT(tx)} where s.mentor_id = ${user.sub} and upper(s.during) > now() order by lower(s.during)`;
      return { profile: p ?? null, slots: slots.map(toSlot) };
    });
  });

  app.put("/v1/mentors/me", mentors, async (req) => {
    const body = parseBody(UpdateMentorProfileRequest, req.body);
    const user = req.user;
    const profile = await withTenant(sql, scoped(user), async (tx) => {
      await tx`
        insert into mentor_profiles (user_id, tenant_id, headline, bio, expertise, active, requires_package, updated_at)
        values (${user.sub}, ${user.tid}, ${body.headline}, ${body.bio}, ${tx.array(body.expertise)}, ${body.active}, ${body.requiresPackage}, now())
        on conflict (user_id) do update set headline = excluded.headline, bio = excluded.bio,
          expertise = excluded.expertise, active = excluded.active, requires_package = excluded.requires_package, updated_at = now()
      `;
      return { userId: user.sub, name: user.name, ...body } satisfies MentorProfile;
    });
    return { profile };
  });

  app.post("/v1/mentors/me/slots", mentors, async (req, reply) => {
    const body = parseBody(CreateSlotsRequest, req.body);
    const user = req.user;
    const start = new Date(body.startsAt).getTime();
    if (start < Date.now()) throw new HttpError(400, "past_slot", "slots must be in the future");
    const ms = body.durationMinutes * 60_000;
    try {
      const slots = await withTenant(sql, scoped(user), async (tx) => {
        const rows = [];
        for (let i = 0; i < body.count; i++) {
          const from = new Date(start + i * ms).toISOString();
          const to = new Date(start + (i + 1) * ms).toISOString();
          const [row] = await tx<{ id: string }[]>`
            insert into mentor_slots (tenant_id, mentor_id, during) values (${user.tid}, ${user.sub}, tstzrange(${from}, ${to}, '[)'))
            returning id
          `;
          rows.push({ id: row!.id, startsAt: from, endsAt: to, booked: false } satisfies MentorSlot);
        }
        return rows;
      });
      return reply.status(201).send({ slots });
    } catch (err) {
      if (isExclusionViolation(err))
        throw new HttpError(409, "overlap", "that time overlaps one of your existing slots");
      throw err;
    }
  });

  app.delete("/v1/mentors/me/slots/:id", mentors, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, scoped(user), async (tx) => {
      const [slot] = await tx<SlotRow[]>`${SLOT_SELECT(tx)} where s.id = ${id} and s.mentor_id = ${user.sub}`;
      if (!slot) throw notFound("slot");
      if (slot.booked) throw new HttpError(409, "booked", "cancel the booking first");
      await tx`delete from mentor_slots where id = ${id}`;
    });
    return reply.status(204).send();
  });
}
