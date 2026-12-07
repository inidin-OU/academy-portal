import type { FastifyInstance, RouteShorthandOptions } from "fastify";
import { z } from "zod";
import { SetClassLabSettingsRequest, type ClassLabSettings } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { notFound, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { teachesClass } from "./class-teachers.js";

const IdParams = z.object({ id: z.uuid() });

const num = (v: string | null) => (v === null ? null : Number(v));

/**
 * A class's lab settings, set by who teaches it: the lab hours each participant has for its tasks in an
 * environment (ADR 0215), and the cost limits of the workplace lab's agent per session and per learner
 * and day (ADR 0550; null: the platform's defaults).
 */
export async function classLabSettingsRoutes(
  app: FastifyInstance,
  { sql, teaching }: { sql: Sql; teaching: RouteShorthandOptions },
) {
  app.get("/v1/classes/:id/lab-settings", teaching, async (req): Promise<{ settings: ClassLabSettings }> => {
    const { id } = IdParams.parse(req.params);
    const [cls] = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      if (!(await teachesClass(tx, id, req.user.sub))) throw notFound("class");
      return tx<{ hours: string | null; session: string | null; day: string | null }[]>`
        select lab_hours_per_learner as hours, lab_ai_session_eur as session, lab_ai_day_eur as day from classes where id = ${id}`;
    });
    if (!cls) throw notFound("class");
    return { settings: { hoursPerLearner: num(cls.hours), aiSessionEur: num(cls.session), aiDayEur: num(cls.day) } };
  });

  app.put("/v1/classes/:id/lab-settings", teaching, async (req): Promise<{ settings: ClassLabSettings }> => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(SetClassLabSettingsRequest, req.body);
    const user = req.user;
    const row = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      if (!(await teachesClass(tx, id, user.sub))) throw notFound("class");
      // Settings left out keep what they were.
      const [cls] = await tx<{ hours: string | null; session: string | null; day: string | null }[]>`
        update classes set
          lab_hours_per_learner = ${body.hoursPerLearner === undefined ? tx`lab_hours_per_learner` : body.hoursPerLearner},
          lab_ai_session_eur = ${body.aiSessionEur === undefined ? tx`lab_ai_session_eur` : body.aiSessionEur},
          lab_ai_day_eur = ${body.aiDayEur === undefined ? tx`lab_ai_day_eur` : body.aiDayEur}
        where id = ${id} and archived_at is null
        returning lab_hours_per_learner as hours, lab_ai_session_eur as session, lab_ai_day_eur as day`;
      if (!cls) throw notFound("class");
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "class.lab_settings",
        target: id,
        details: { hoursPerLearner: num(cls.hours), aiSessionEur: num(cls.session), aiDayEur: num(cls.day) },
      });
      return cls;
    });
    return { settings: { hoursPerLearner: num(row.hours), aiSessionEur: num(row.session), aiDayEur: num(row.day) } };
  });
}
