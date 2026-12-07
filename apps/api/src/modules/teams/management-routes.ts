/** Management routes: employment data, team leads, a manager's "My team" overview and manual reminders. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  ImportEmploymentRequest,
  ManagerReminderRequest,
  TeamLeadsRequest,
  UpdateEmploymentRequest,
  type EmploymentImportResult,
  type MyTeamOverview,
  type TeamLeadView,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { Mailer } from "../../mail/mailer.js";
import {
  employmentPeople,
  managedUserIds,
  managementEnabled,
  trainingsForPeople,
  updateEmployment,
  withoutHrFields,
} from "./management.js";
import { localDay } from "../../time/calendar.js";
import { memberZoneSql } from "../../time/deadlines.js";
import { sendManualTrainingReminder } from "./management-reminders.js";

const Id = z.object({ id: z.uuid() });
const Person = z.object({ userId: z.uuid() });
const Filters = z.object({ dueBefore: z.iso.date().optional() });

/** The people a manager sees, each with their zone: their deadlines end at 24:00 there (ADR 0535 W2, Z6). */
function managedPeople(tx: Tx, ids: string[]) {
  return tx<
    {
      userId: string;
      name: string;
      email: string;
      jobTitle: string | null;
      department: string | null;
      location: string | null;
      timeZone: string;
    }[]
  >`
    select id as user_id, name, email, job_title, department, location, ${memberZoneSql(tx, tx`id`)} as time_zone
    from users where id in ${tx(ids)} order by name, id`;
}

/** What the route groups share: built once per registration. */
interface ManagementRouteContext {
  sql: Sql;
  mailer: Mailer;
  webUrl: string;
  admins: { preHandler: FastifyInstance["authenticate"][] };
  signedIn: { preHandler: FastifyInstance["authenticate"][] };
}

/** Employment data and team leads for administrators; "My team" and its reminders for managers. */
export async function managementRoutes(
  app: FastifyInstance,
  { sql, mailer, webUrl }: { sql: Sql; mailer: Mailer; webUrl: string },
) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg", "manageHr")] };
  const signedIn = { preHandler: [app.authenticate] };
  const ctx: ManagementRouteContext = { sql, mailer, webUrl, admins, signedIn };
  registerEmploymentRoutes(app, ctx);
  registerTeamLeadRoutes(app, ctx);
  registerMyTeamRoutes(app, ctx);
}

/** Employment data: the list, one person's change and the CSV import. */
function registerEmploymentRoutes(app: FastifyInstance, { sql, admins }: ManagementRouteContext) {
  app.get("/v1/admin/employment", admins, async (req) => ({
    people: await withTenant(sql, { tenantId: req.user.tid }, employmentPeople),
  }));

  app.patch("/v1/admin/employment/:id", admins, async (req) => {
    const { id } = Id.parse(req.params);
    const change = parseBody(UpdateEmploymentRequest, req.body);
    await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
      updateEmployment(tx, { tenantId: req.user.tid, actorId: req.user.sub, userId: id }, change, "manual"),
    );
    return { ok: true };
  });

  /** Update existing employees only. Preview and apply validate the complete resulting hierarchy. */
  app.post("/v1/admin/employment/import", admins, async (req): Promise<EmploymentImportResult> => {
    const body = parseBody(ImportEmploymentRequest, req.body);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await tx`select id from tenants where id = ${req.user.tid} for update`;
      const people = await employmentPeople(tx);
      const byEmail = new Map(people.map((p) => [p.email.toLowerCase(), p]));
      const graph = new Map(people.map((p) => [p.userId, p.managerId]));
      const seen = new Set<string>();
      const changes = body.rows.map(({ email, managerEmail, ...fields }, index) => {
        const key = email.toLowerCase();
        const person = byEmail.get(key);
        const manager = managerEmail ? byEmail.get(managerEmail.toLowerCase()) : undefined;
        let error = !person ? "not_found" : seen.has(key) ? "duplicate_person" : null;
        seen.add(key);
        if (managerEmail && (!manager || manager.suspended)) error = "invalid_manager";
        const change = { ...fields, ...(managerEmail === undefined ? {} : { managerId: manager?.userId ?? null }) };
        return { row: index + 1, email, person, change, error };
      });
      // Check authority against the original values, before temporarily removing
      // edges for a valid reorganisation. Preview and apply use the same check.
      for (const item of changes) {
        if (item.error || !item.person) continue;
        try {
          item.change = await withoutHrFields(tx, item.person, item.change, "manual");
          if (item.change.managerId !== undefined) graph.set(item.person.userId, item.change.managerId);
        } catch (err) {
          if (!(err instanceof HttpError)) throw err;
          item.error = err.code;
        }
      }
      for (const item of changes) {
        if (item.error || !item.person) continue;
        const path = new Set<string>();
        let id: string | null = item.person.userId;
        while (id) {
          if (path.has(id) || path.size >= 100) {
            item.error = "manager_cycle";
            break;
          }
          path.add(id);
          id = graph.get(id) ?? null;
        }
      }
      const valid = changes.every((r) => !r.error);
      if (!body.dryRun && valid) {
        // Removing the changed edges first permits valid reorganisations in any CSV row order.
        const rewired = changes
          .filter((r) => r.change.managerId !== undefined && r.change.managerId !== r.person!.managerId)
          .map((r) => r.person!.userId);
        if (rewired.length)
          await tx`update users set manager_id = null, employment_field_sources = employment_field_sources - 'managerId' where id in ${tx(rewired)}`;
        for (const item of changes)
          await updateEmployment(
            tx,
            { tenantId: req.user.tid, actorId: req.user.sub, userId: item.person!.userId },
            item.change,
            "manual",
          );
      }
      return {
        dryRun: body.dryRun,
        applied: !body.dryRun && valid,
        rows: changes.map(({ row, email, error }) => ({ row, email, error })),
      };
    });
  });
}

/** A team's leads and deputies. */
function registerTeamLeadRoutes(app: FastifyInstance, { sql, admins }: ManagementRouteContext) {
  const leadsOf = async (tenantId: string, id: string) =>
    withTenant(sql, { tenantId }, async (tx) => {
      if (!(await tx`select id from teams where id = ${id}`)[0]) throw notFound("team");
      return tx<TeamLeadView[]>`select l.user_id, u.name, l.kind from team_leads l join users u on u.id = l.user_id
      where l.team_id = ${id} and u.erased_at is null order by l.kind, u.name`;
    });
  app.get("/v1/teams/:id/leads", admins, async (req) => ({
    leads: await leadsOf(req.user.tid, Id.parse(req.params).id),
  }));
  app.put("/v1/teams/:id/leads", admins, async (req) => {
    const { id } = Id.parse(req.params);
    const { leads } = parseBody(TeamLeadsRequest, req.body);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      if (!(await tx`select id from teams where id = ${id} for update`)[0]) throw notFound("team");
      for (const lead of leads) {
        if (
          !(
            await tx`select id from users where id = ${lead.userId} and not external and erased_at is null and suspended_at is null`
          )[0]
        )
          throw notFound("user");
      }
      await tx`delete from team_leads where team_id = ${id}`;
      for (const lead of leads)
        await tx`insert into team_leads (tenant_id, team_id, user_id, kind) values (${req.user.tid}, ${id}, ${lead.userId}, ${lead.kind})`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "team.leaders_changed",
        target: `team:${id}`,
        details: { leads },
      });
    });
    return { leads: await leadsOf(req.user.tid, id) };
  });
}

/** A manager's own view: whether management applies, "My team" and a manual reminder. */
function registerMyTeamRoutes(app: FastifyInstance, { sql, mailer, webUrl, signedIn }: ManagementRouteContext) {
  app.get("/v1/me/management", signedIn, async (req) => ({
    enabled: await withTenant(sql, { tenantId: req.user.tid }, (tx) => managementEnabled(tx, req.user.sub)),
  }));

  app.get("/v1/my-team", signedIn, async (req): Promise<MyTeamOverview> => {
    const { dueBefore } = Filters.parse(req.query);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      if (!(await managementEnabled(tx, req.user.sub))) throw forbidden();
      const ids = await managedUserIds(tx, req.user.sub);
      if (!ids.length) return { enabled: true, people: [] };
      const people = await managedPeople(tx, ids);
      const trainings = await trainingsForPeople(tx, ids);
      return {
        enabled: true,
        people: people.map((p) => ({
          ...p,
          // "Due by" a day: the day the deadline falls on for the person, in their zone (ADR 0535 W2).
          trainings: (trainings.get(p.userId) ?? []).filter(
            (t) => !dueBefore || (!!t.dueAt && localDay(p.timeZone, new Date(t.dueAt)) <= dueBefore),
          ),
        })),
      };
    });
  });

  app.post("/v1/my-team/people/:userId/remind", signedIn, async (req) => {
    const { userId } = Person.parse(req.params);
    const { requirementId } = parseBody(ManagerReminderRequest, req.body);
    return {
      sent: await sendManualTrainingReminder(sql, mailer, webUrl, { actor: req.user, personId: userId, requirementId }),
    };
  });
}
