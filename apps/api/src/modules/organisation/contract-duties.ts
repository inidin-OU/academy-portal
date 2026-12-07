/**
 * What the Terms for Organisations commit the provider to in operation (ADR 0260, 0267): telling
 * organisations of new versions, enforcing and explaining restrictions, exporting all of an
 * organisation's data and switching to another provider. The duties live in contract-duties/ by topic;
 * the routes of export and switching are registered here.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { ExportFileQuery, ExtendSwitchRequest, StartSwitchRequest } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { ObjectStore } from "../../storage/store.js";
import { fileTicket } from "../tickets/routes.js";
import { localDay } from "../../time/calendar.js";
import { insertSwitch, switchStart } from "./switch-dates.js";
import type { Deps } from "./contract-duties/common.js";

export { NOTICE_DAYS, changesSince, noticesOf, sendContractNotices } from "./contract-duties/notices.js";
export { marketplaceBlock, notifyRestriction, restricted, restrictionsOf } from "./contract-duties/restrictions.js";
export { exportsOf, sweepExports, switchingOf } from "./contract-duties/data-export.js";

const IdParams = z.object({ id: z.uuid() });

/**
 * Built once per registration: the dependencies and the access option every export and switching route reuses.
 */
function contractDutyRoutesContext(
  app: FastifyInstance,
  deps: Deps & { store: ObjectStore; view: (req: FastifyRequest) => Promise<unknown> },
) {
  const { sql, config, store, view } = deps;
  // Exporting all data and switching provider are decisions for the organisation: its global administrators.
  const owners = { preHandler: [app.authenticate, requirePermission("grantRoles")] };
  return { app, deps, sql, config, store, view, owners };
}

/** What the groups of export and switching routes are registered with. */
type ContractDutyRoutesContext = ReturnType<typeof contractDutyRoutesContext>;

/** The routes of export and switching under Admin → Organisation → Contracts; the view itself is in contracts.ts. */
export async function contractDutyRoutes(
  app: FastifyInstance,
  deps: Deps & { store: ObjectStore; view: (req: FastifyRequest) => Promise<unknown> },
) {
  const ctx = contractDutyRoutesContext(app, deps);
  registerExportRoutes(ctx);
  registerSwitchingRoutes(ctx);
}

/** Asking for an export of all the organisation's data, downloading it and the files it left out. */
function registerExportRoutes(ctx: ContractDutyRoutesContext) {
  const { app, sql, store, view, owners } = ctx;

  app.post("/v1/admin/organisation/exports", owners, async (req) => {
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [busy] = await tx`select 1 from organisation_exports where status in ('pending', 'running')`;
      if (busy) throw new HttpError(409, "export_running", "an export is being made already");
      await tx`insert into organisation_exports (tenant_id, requested_by) values (${req.user.tid}, ${req.user.sub})`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "organisation.export_requested",
        target: `tenant:${req.user.tid}`,
      });
    });
    return view(req);
  });

  app.get("/v1/admin/organisation/exports/:id/download", owners, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const [e] = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<{ objectKey: string | null; expiresAt: Date | null; requestedAt: Date }[]>`
      select object_key, expires_at, requested_at from organisation_exports where id = ${id} and status = 'ready'`,
    );
    if (!e?.objectKey || (e.expiresAt && e.expiresAt < new Date())) throw notFound("export");
    const body = await store.get(e.objectKey);
    if (!body) throw notFound("export");
    await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
      audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "organisation.export_downloaded",
        target: `export:${id}`,
      }),
    );
    return reply
      .header("content-type", "application/zip")
      .header("cache-control", "private, no-store")
      .header(
        "content-disposition",
        `attachment; filename="organisation-export-${e.requestedAt.toISOString().slice(0, 10)}.zip"`,
      )
      .send(body);
  });

  /** One file the package left out for its size, while the export lasts (ADR 0276). */
  app.get("/v1/admin/organisation/exports/:id/files", owners, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { key } = ExportFileQuery.parse(req.query);
    const [e] = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<{ leftFiles: { key: string; bytes: number }[]; expiresAt: Date | null }[]>`
      select left_files, expires_at from organisation_exports where id = ${id} and status = 'ready'`,
    );
    if (!e || (e.expiresAt && e.expiresAt < new Date()) || !e.leftFiles.some((f) => f.key === key))
      throw notFound("file");
    const body = await store.get(key);
    if (!body) throw notFound("file");
    await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
      audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "organisation.export_file_downloaded",
        target: `export:${id}`,
        details: { key },
      }),
    );
    const name = key.split("/").pop() ?? "file";
    return reply
      .header("content-type", "application/octet-stream")
      .header("cache-control", "private, no-store")
      .header("content-disposition", `attachment; filename="${name.replace(/[^\w.-]/g, "_")}"`)
      .send(body);
  });
}

/** Asking to switch provider, extending the transition once and withdrawing the request. */
function registerSwitchingRoutes(ctx: ContractDutyRoutesContext) {
  const { app, deps, sql, config, view, owners } = ctx;

  /** Asks to switch provider (Data Act Art. 25); the platform's team hears of it as a ticket. */
  app.post("/v1/admin/organisation/switching", owners, async (req) => {
    const { switchAt } = parseBody(StartSwitchRequest, req.body);
    const { at, zone } = await switchStart(sql, req.user.tid, switchAt);
    const { transitionUntil, retrieveUntil } = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [open] =
        await tx`select 1 from organisation_switch_requests where withdrawn_at is null and erased_at is null`;
      if (open) throw new HttpError(409, "switch_open", "a switch is under way already");
      const dates = await insertSwitch(tx, { tenantId: req.user.tid, userId: req.user.sub, at, zone });
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "organisation.switch_requested",
        target: `tenant:${req.user.tid}`,
        details: { switchAt },
      });
      return dates;
    });
    const [me] = await sql<
      { name: string; accountId: string | null; org: string }[]
    >`select u.name, u.account_id, t.name as org from users u join tenants t on t.id = u.tenant_id where u.id = ${req.user.sub}`;
    await fileTicket(
      { sql, mailer: deps.mailer, config, log: app.log },
      {
        tenantId: req.user.tid,
        reporterAccountId: me?.accountId ?? null,
        reporterUserId: req.user.sub,
        reporterName: me?.name ?? "",
        queue: "platform",
        subject: `Switching provider: ${me?.org ?? ""}`,
        category: "other",
        priority: "high",
        body: `The organisation asks to switch to another provider (Terms for Organisations § 11, Data Act Art. 25).\nSwitch from: ${switchAt}\nTransition until: ${localDay(zone, transitionUntil)}\nData retrievable until: ${localDay(zone, retrieveUntil)}, then to be erased and the erasure confirmed (dates in the organisation's zone, ${zone}).`,
        context: { page: "/admin/organisation#contracts" },
      },
    ).catch((err: unknown) => app.log.warn({ err }, "switch ticket not filed"));
    return view(req);
  });

  /**
   * Extends the transition once by the time the organisation needs (Data Act Art. 25(5), Terms § 11(2));
   * the 30 days to retrieve the data follow its new end.
   */
  app.post("/v1/admin/organisation/switching/extend", owners, async (req) => {
    const { days } = parseBody(ExtendSwitchRequest, req.body);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const rows = await tx`update organisation_switch_requests set extended = true,
        transition_until = transition_until + make_interval(days => ${days}), retrieve_until = retrieve_until + make_interval(days => ${days})
        where withdrawn_at is null and erased_at is null and not extended returning id`;
      if (!rows.length)
        throw new HttpError(409, "switch_not_extendable", "there is no switch to extend, or it was extended already");
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "organisation.switch_extended",
        target: `tenant:${req.user.tid}`,
        details: { days },
      });
    });
    return view(req);
  });

  app.delete("/v1/admin/organisation/switching", owners, async (req) => {
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const rows =
        await tx`update organisation_switch_requests set withdrawn_at = now() where withdrawn_at is null and erased_at is null returning id`;
      if (!rows.length) throw notFound("switch");
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "organisation.switch_withdrawn",
        target: `tenant:${req.user.tid}`,
      });
    });
    return view(req);
  });
}
