/** Saved report definitions: one-off runs, CSV export and the owner's saved, scheduled reports. */
import type { FastifyInstance } from "fastify";
import { sessionScope } from "../../auth/plugin.js";
import { z } from "zod";
import { ReportSpec, reportTemplates, SaveReportDefinitionRequest } from "@academy/contracts";
import { isUniqueViolation, withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { reportActor } from "./reports.js";
import {
  definitionViews,
  mayReport,
  reportOptions,
  reportResultCsv,
  runReport,
  type DefinitionRow,
} from "./report-definitions.js";
import { nextDefinitionRunFor } from "./report-definition-schedule.js";

const Id = z.object({ id: z.uuid() });
const select = (tx: Tx) =>
  tx`select d.*, o.name as owner_name from report_definitions d join users o on o.id = d.owner_id`;

/** Every recipient must be an active member of this organisation who may report in it. */
async function checkRecipients(tx: Tx, ids: string[]) {
  if (!ids.length) return;
  const people = await tx<
    { id: string; roles: string[] }[]
  >`select id, roles from users where id in ${tx([...new Set(ids)])}
    and not external and erased_at is null and suspended_at is null`;
  if (people.length !== new Set(ids).size)
    throw new HttpError(400, "report_recipient_invalid", "a recipient is not in this organisation");
  for (const p of people)
    if (!(await mayReport(tx, p)))
      throw new HttpError(400, "report_recipient_no_access", "a recipient does not report in this organisation", {
        recipientId: p.id,
      });
}

/** What the route groups share: built once per registration. */
interface DefinitionRouteContext {
  sql: Sql;
  signedIn: { preHandler: FastifyInstance["authenticate"][] };
  context: (user: { tid: string; sub: string }) => { tenantId: string; userId: string };
}

/** Saved reports (ADR 0052) next to the fixed ones of ADR 0030, which stay as templates. */
export async function reportDefinitionRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const signedIn = { preHandler: [app.authenticate] };
  const context = (user: { tid: string; sub: string }) => ({ tenantId: user.tid, userId: user.sub });
  const ctx: DefinitionRouteContext = { sql, signedIn, context };
  registerRunRoutes(app, ctx);
  registerDefinitionListRoutes(app, ctx);
  registerDefinitionChangeRoutes(app, ctx);
}

/** Options, a one-off run and its CSV export. */
function registerRunRoutes(app: FastifyInstance, { sql, signedIn, context }: DefinitionRouteContext) {
  app.get("/v1/reports/options", signedIn, async (req, reply) => {
    const scope = await sessionScope(req);
    reply.header("cache-control", "no-store");
    return withTenant(sql, context(req.user), async (tx) =>
      reportOptions(tx, await reportActor(tx, req.user.sub, scope)),
    );
  });
  app.post("/v1/reports/run", signedIn, async (req, reply) => {
    const scope = await sessionScope(req);
    const spec = parseBody(ReportSpec, req.body);
    reply.header("cache-control", "no-store");
    return withTenant(sql, context(req.user), async (tx) =>
      runReport(tx, await reportActor(tx, req.user.sub, scope), spec),
    );
  });
  app.post("/v1/reports/run/export", signedIn, async (req, reply) => {
    const scope = await sessionScope(req);
    const spec = parseBody(ReportSpec, req.body);
    const csv = await withTenant(sql, context(req.user), async (tx) => {
      const actor = await reportActor(tx, req.user.sub, scope);
      const report = await runReport(tx, actor, spec);
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "report.exported",
        details: { source: spec.source, rows: report.total },
      });
      return reportResultCsv(report, actor.locale ?? "en");
    });
    return reply
      .header("cache-control", "no-store")
      .header("content-disposition", `attachment; filename="report-${spec.source}.csv"`)
      .type("text/csv; charset=utf-8")
      .send(csv);
  });
}

/** Listing and saving definitions. */
function registerDefinitionListRoutes(app: FastifyInstance, { sql, signedIn, context }: DefinitionRouteContext) {
  // Owners can still see and remove their definitions after losing reporting access.
  app.get("/v1/reports/definitions", signedIn, async (req, reply) => {
    reply.header("cache-control", "no-store");
    return withTenant(sql, context(req.user), async (tx) => {
      const rows = await tx<DefinitionRow[]>`${select(tx)} order by d.owner_id = ${req.user.sub} desc, d.name, d.id`;
      return { definitions: await definitionViews(tx, req.user.sub, rows), templates: reportTemplates };
    });
  });
  app.post("/v1/reports/definitions", signedIn, async (req, reply) => {
    const scope = await sessionScope(req);
    const body = parseBody(SaveReportDefinitionRequest, req.body);
    try {
      const view = await withTenant(sql, context(req.user), async (tx) => {
        await reportActor(tx, req.user.sub, scope);
        await checkRecipients(tx, body.recipientIds);
        await tx`select id from users where id = ${req.user.sub} for update`;
        const [count] = await tx<
          { total: number }[]
        >`select count(*)::int as total from report_definitions where owner_id = ${req.user.sub}`;
        if (count!.total >= 50)
          throw new HttpError(409, "report_definition_limit", "at most 50 saved reports per person");
        const [row] = await tx<
          { id: string }[]
        >`insert into report_definitions (tenant_id, owner_id, name, spec, shared, cadence, recipient_ids, next_run_at)
          values (${req.user.tid}, ${req.user.sub}, ${body.name}, ${tx.json(body.spec)}, ${body.shared}, ${body.cadence},
            ${body.recipientIds}::uuid[], ${await nextDefinitionRunFor(sql, body.cadence, body.recipientIds)}) returning id`;
        await audit(tx, {
          tenantId: req.user.tid,
          actorId: req.user.sub,
          action: "report.saved",
          target: `report-definition:${row!.id}`,
          details: {
            source: body.spec.source,
            cadence: body.cadence,
            recipients: body.recipientIds.length,
            shared: body.shared,
          },
        });
        const rows = await tx<DefinitionRow[]>`${select(tx)} where d.id = ${row!.id}`;
        return (await definitionViews(tx, req.user.sub, rows))[0]!;
      });
      return reply.code(201).send({ definition: view });
    } catch (err) {
      if (isUniqueViolation(err))
        throw new HttpError(409, "report_definition_exists", "a saved report with this name already exists");
      throw err;
    }
  });
}

/** Changing and removing a definition: only its owner may. */
function registerDefinitionChangeRoutes(app: FastifyInstance, { sql, signedIn, context }: DefinitionRouteContext) {
  app.put("/v1/reports/definitions/:id", signedIn, async (req) => {
    const scope = await sessionScope(req);
    const { id } = Id.parse(req.params);
    const body = parseBody(SaveReportDefinitionRequest, req.body);
    try {
      return await withTenant(sql, context(req.user), async (tx) => {
        // Read before locking: a lock needs the owner's write policy and would hide a shared report as "not found".
        const [current] = await tx<{ ownerId: string }[]>`select owner_id from report_definitions where id = ${id}`;
        if (!current) throw notFound("report");
        if (current.ownerId !== req.user.sub)
          throw new HttpError(403, "report_not_owner", "only the owner changes a saved report");
        await tx`select id from report_definitions where id = ${id} for update`;
        await reportActor(tx, req.user.sub, scope);
        await checkRecipients(tx, body.recipientIds);
        await tx`update report_definitions set name = ${body.name}, spec = ${tx.json(body.spec)}, shared = ${body.shared}, cadence = ${body.cadence},
          recipient_ids = ${body.recipientIds}::uuid[], next_run_at = ${await nextDefinitionRunFor(sql, body.cadence, body.recipientIds)},
          version = version + 1, last_error = null, updated_at = now() where id = ${id}`;
        await audit(tx, {
          tenantId: req.user.tid,
          actorId: req.user.sub,
          action: "report.changed",
          target: `report-definition:${id}`,
          details: {
            source: body.spec.source,
            cadence: body.cadence,
            recipients: body.recipientIds.length,
            shared: body.shared,
          },
        });
        const rows = await tx<DefinitionRow[]>`${select(tx)} where d.id = ${id}`;
        return { definition: (await definitionViews(tx, req.user.sub, rows))[0]! };
      });
    } catch (err) {
      if (isUniqueViolation(err))
        throw new HttpError(409, "report_definition_exists", "a saved report with this name already exists");
      throw err;
    }
  });
  app.delete("/v1/reports/definitions/:id", signedIn, async (req) => {
    const { id } = Id.parse(req.params);
    await withTenant(sql, context(req.user), async (tx) => {
      const [current] = await tx<{ ownerId: string }[]>`select owner_id from report_definitions where id = ${id}`;
      if (!current) throw notFound("report");
      if (current.ownerId !== req.user.sub)
        throw new HttpError(403, "report_not_owner", "only the owner removes a saved report");
      await tx`delete from report_definitions where id = ${id}`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "report.removed",
        target: `report-definition:${id}`,
      });
    });
    return { ok: true };
  });
}
