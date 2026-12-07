/** The HR runs: a preview of what a run would do, running now, and the items of a past run. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { RunHrSyncRequest, type HrRunItemView } from "@academy/contracts";
import { documented } from "../../integration-api/openapi.js";
import { withTenant } from "../../../db/client.js";
import { notFound, parseBody } from "../../../errors.js";
import { runHrSync } from "../../../hr/sync.js";
import type { HrRouteContext } from "./context.js";

const RunParams = z.object({ id: z.uuid() });

/** Registers the preview, the manual run and the list of a run's items. */
export function registerRuns(app: FastifyInstance, ctx: HrRouteContext) {
  const { deps, sql, admins } = ctx;
  /** What a run would do now, without writing. */
  app.post("/v1/admin/hr/preview", admins, async (req) => {
    const run = await runHrSync(deps, req.user.tid, { mode: "preview", trigger: "manual", actorId: req.user.sub });
    return { run };
  });

  /** Runs now; the first one also confirms the connection, so the daily runs start. */
  app.post(
    "/v1/admin/hr/run",
    {
      ...admins,
      ...documented("Apply HR changes; first run requires the current preview", { body: RunHrSyncRequest }),
    },
    async (req) => {
      const body = parseBody(RunHrSyncRequest, req.body ?? {});
      const run = await runHrSync(deps, req.user.tid, {
        mode: "apply",
        trigger: "manual",
        actorId: req.user.sub,
        ...body,
      });
      return { run };
    },
  );

  app.get("/v1/admin/hr/runs/:id/items", admins, async (req) => {
    const { id } = RunParams.parse(req.params);
    const items = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [run] = await tx`select id from hr_runs where id = ${id}`;
      if (!run) throw notFound("run");
      return tx<HrRunItemView[]>`
        select external_id, email, user_id, action, fields, message from hr_run_items where run_id = ${id}
        order by case action when 'error' then 0 when 'deactivate' then 1 when 'create' then 2 when 'update' then 3 when 'reactivate' then 4 when 'skip' then 5 else 6 end, email
        limit 2000
      `;
    });
    return { items };
  });
}
