/** Training report routes: the report itself (options, query, CSV export) and its scheduled subscriptions. */
import type { FastifyInstance } from "fastify";
import { sessionScope } from "../../auth/plugin.js";
import { z } from "zod";
import { ReportSubscriptionRequest, TrainingReportRequest } from "@academy/contracts";
import { isUniqueViolation, withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { reportActor, trainingReport, trainingReportOptions } from "./reports.js";
import { reportCsv } from "./report-format.js";
import { nextRunFor, subscriptionView, type SubscriptionRow } from "./report-subscriptions.js";

const Id = z.object({ id: z.uuid() });

/** What both route groups share: built once per registration. */
interface ReportRouteContext {
  sql: Sql;
  signedIn: { preHandler: FastifyInstance["authenticate"][] };
  context: (user: { tid: string; sub: string }) => { tenantId: string; userId: string };
}

/** Registers the training report and report subscription routes. */
export async function trainingReportRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const signedIn = { preHandler: [app.authenticate] };
  const context = (user: { tid: string; sub: string }) => ({ tenantId: user.tid, userId: user.sub });
  const ctx: ReportRouteContext = { sql, signedIn, context };
  registerReportQueryRoutes(app, ctx);
  registerSubscriptionRoutes(app, ctx);
}

/** Options, query and CSV export of the training report. */
function registerReportQueryRoutes(app: FastifyInstance, { sql, signedIn, context }: ReportRouteContext) {
  app.get("/v1/reports/training/options", signedIn, async (req, reply) => {
    const scope = await sessionScope(req);
    reply.header("cache-control", "no-store");
    return withTenant(sql, context(req.user), async (tx) =>
      trainingReportOptions(tx, await reportActor(tx, req.user.sub, scope)),
    );
  });
  app.post("/v1/reports/training/query", signedIn, async (req, reply) => {
    const scope = await sessionScope(req);
    const settings = parseBody(TrainingReportRequest, req.body);
    reply.header("cache-control", "no-store");
    return withTenant(sql, context(req.user), async (tx) =>
      trainingReport(tx, await reportActor(tx, req.user.sub, scope), settings),
    );
  });
  app.post("/v1/reports/training/export", signedIn, async (req, reply) => {
    const scope = await sessionScope(req);
    const settings = parseBody(TrainingReportRequest, req.body);
    const csv = await withTenant(sql, context(req.user), async (tx) => {
      const actor = await reportActor(tx, req.user.sub, scope);
      const report = await trainingReport(tx, actor, settings);
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "training.report_exported",
        details: { kind: settings.kind, rows: report.rows.length },
      });
      return reportCsv(report, actor.locale ?? "en");
    });
    return reply
      .header("cache-control", "no-store")
      .header("content-disposition", `attachment; filename="training-${settings.kind}.csv"`)
      .type("text/csv; charset=utf-8")
      .send(csv);
  });
}

/** A person's own report subscriptions: list, create, change and delete. */
function registerSubscriptionRoutes(app: FastifyInstance, { sql, signedIn, context }: ReportRouteContext) {
  // An owner can still inspect/delete their subscriptions after losing reporting privileges.
  app.get("/v1/reports/training/subscriptions", signedIn, async (req, reply) => {
    reply.header("cache-control", "no-store");
    const rows = await withTenant(
      sql,
      context(req.user),
      (tx) => tx<SubscriptionRow[]>`select * from training_report_subscriptions order by name, id`,
    );
    return { subscriptions: rows.map(subscriptionView) };
  });
  app.post("/v1/reports/training/subscriptions", signedIn, async (req, reply) => {
    const scope = await sessionScope(req);
    const body = parseBody(ReportSubscriptionRequest, req.body);
    try {
      const row = await withTenant(sql, context(req.user), async (tx) => {
        await reportActor(tx, req.user.sub, scope);
        await tx`select id from users where id = ${req.user.sub} for update`;
        const [count] = await tx<{ total: number }[]>`select count(*)::int as total from training_report_subscriptions`;
        if (count!.total >= 25)
          throw new HttpError(409, "subscription_limit", "at most 25 report subscriptions per person");
        const [row] = await tx<
          SubscriptionRow[]
        >`insert into training_report_subscriptions (tenant_id, user_id, name, report, cadence, enabled, next_run_at)
          values (${req.user.tid}, ${req.user.sub}, ${body.name}, ${tx.json(body.report)}, ${body.cadence}, ${body.enabled}, ${await nextRunFor(sql, body.cadence, [req.user.sub])}) returning *`;
        await audit(tx, {
          tenantId: req.user.tid,
          actorId: req.user.sub,
          action: "training.report_subscribed",
          target: `report-subscription:${row!.id}`,
          details: { kind: body.report.kind, cadence: body.cadence },
        });
        return row!;
      });
      return reply.code(201).send({ subscription: subscriptionView(row) });
    } catch (err) {
      if (isUniqueViolation(err))
        throw new HttpError(409, "subscription_exists", "a subscription with this name already exists");
      throw err;
    }
  });
  app.put("/v1/reports/training/subscriptions/:id", signedIn, async (req) => {
    const scope = await sessionScope(req);
    const { id } = Id.parse(req.params);
    const body = parseBody(ReportSubscriptionRequest, req.body);
    try {
      const row = await withTenant(sql, context(req.user), async (tx) => {
        if (!(await tx`select id from training_report_subscriptions where id = ${id} for update`)[0])
          throw notFound("subscription");
        if (body.enabled) await reportActor(tx, req.user.sub, scope);
        const [row] = await tx<
          SubscriptionRow[]
        >`update training_report_subscriptions set name = ${body.name}, report = ${tx.json(body.report)},
          cadence = ${body.cadence}, enabled = ${body.enabled}, next_run_at = ${await nextRunFor(sql, body.cadence, [req.user.sub])},
          version = version + 1, last_error = null, updated_at = now() where id = ${id} returning *`;
        await tx`delete from training_report_deliveries where subscription_id = ${id} and sent_at is null`;
        await audit(tx, {
          tenantId: req.user.tid,
          actorId: req.user.sub,
          action: "training.report_subscription_changed",
          target: `report-subscription:${id}`,
          details: { enabled: body.enabled, cadence: body.cadence },
        });
        return row!;
      });
      return { subscription: subscriptionView(row) };
    } catch (err) {
      if (isUniqueViolation(err))
        throw new HttpError(409, "subscription_exists", "a subscription with this name already exists");
      throw err;
    }
  });
  app.delete("/v1/reports/training/subscriptions/:id", signedIn, async (req) => {
    const { id } = Id.parse(req.params);
    await withTenant(sql, context(req.user), async (tx) => {
      if (!(await tx`delete from training_report_subscriptions where id = ${id} returning id`)[0])
        throw notFound("subscription");
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "training.report_unsubscribed",
        target: `report-subscription:${id}`,
      });
    });
    return { ok: true };
  });
}
