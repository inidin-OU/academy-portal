/** The routes of rules, escalations and rule teams, for the organisation's administrators. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  EscalationSettings,
  RuleCondition,
  SaveRuleRequest,
  SaveRuleTeamRequest,
  ruleFields,
  type RuleRunView,
  type RuleTeamView,
  type RuleView,
  type RulesOverview,
} from "@academy/contracts";
import { isUniqueViolation, withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { can, requirePermission, revokeTokens, type Claims } from "../../auth/plugin.js";
import type { Mailer } from "../../mail/mailer.js";
import { previewRule, runRule, storedRule, syncRuleTeams } from "./engine.js";
import { escalationSettings } from "./escalation.js";
import { requireOpenCourse } from "../catalog/lifecycle.js";

const Id = z.object({ id: z.uuid() });
interface RuleRow {
  id: string;
  tenantId: string;
  name: string;
  enabled: boolean;
  trigger: unknown;
  conditions: unknown;
  actions: unknown;
  activeSince: Date;
  createdAt: Date;
  updatedAt: Date;
  lastRunAt: Date | null;
  runs: number;
}
const view = (r: RuleRow): RuleView => {
  const s = storedRule(r);
  return {
    id: r.id,
    name: r.name,
    enabled: r.enabled,
    trigger: s.trigger,
    conditions: s.conditions,
    actions: s.actions,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    lastRunAt: r.lastRunAt?.toISOString() ?? null,
    runs: r.runs,
  };
};
const rules = (tx: Tx, id?: string) => tx<
  RuleRow[]
>`select r.*, (select count(*)::int from automation_rule_runs x where x.rule_id = r.id) as runs
  from automation_rules r ${id ? tx`where r.id = ${id}` : tx``} order by r.name, r.id`;

/** Rules and escalations (ADR 0053), for administrators of the organisation. */
export async function ruleRoutes(app: FastifyInstance, deps: RulesDeps) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageHr")] };
  const revoke = async (ids: string[]) => {
    for (const id of ids) await revokeTokens(deps.redis, id);
  };

  const ctx: RulesCtx = { deps, admins, revoke };
  registerRuleOverview(app, ctx);
  registerRuleEdits(app, ctx);
  registerRuleRunsAndEscalation(app, ctx);
  registerRuleTeams(app, ctx);
}

type RulesDeps = { sql: Sql; redis: Parameters<typeof revokeTokens>[0]; mailer: Mailer; webUrl: string };

/** What the rule routes share, built once per registration: the guard and the sessions' revocation. */
interface RulesCtx {
  deps: RulesDeps;
  admins: { preHandler: FastifyInstance["authenticate"][] };
  revoke: (ids: string[]) => Promise<void>;
}

/**
 * Teams must be manual (others follow their source) and courses this organisation's. A team that
 * gives a role (up to organisation administrator) is filled by a rule only from someone who could
 * give that role themselves: HR alone would otherwise hand roles to others and to themselves
 * (ADR 0053, 0135).
 */
async function checkTargets(tx: Tx, body: z.output<typeof SaveRuleRequest>, user: Claims) {
  for (const a of body.actions) {
    const [team] =
      a.type === "add_to_team"
        ? await tx<
            { grantsRole: string | null }[]
          >`select grants_role from teams where id = ${a.teamId} and source = 'manual'`
        : [];
    if (a.type === "add_to_team" && !team)
      throw new HttpError(400, "rule_team_invalid", "only manual teams can be filled by a rule");
    if (team?.grantsRole && !can(user, "manageOrg"))
      throw new HttpError(
        403,
        "rule_team_grants_role",
        "this team gives a role: only the organisation's administrators let a rule fill it",
      );
    if (a.type === "assign_course") await requireOpenCourse(tx, a.courseId);
  }
}

/** The rules with their options, and what a rule would do now. */
function registerRuleOverview(app: FastifyInstance, ctx: RulesCtx) {
  const { deps, admins } = ctx;
  const { sql } = deps;
  app.get("/v1/rules", admins, async (req): Promise<RulesOverview> =>
    withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const teams = await tx<
        { id: string; name: string; ruleConditions: unknown; members: number }[]
      >`select t.id, t.name, t.rule_conditions,
      (select count(*)::int from team_members m where m.team_id = t.id) as members from teams t where t.source = 'rule' order by t.name, t.id`;
      const values = await tx<
        { department: string | null; location: string | null; jobTitle: string | null }[]
      >`select distinct department, location, job_title
      from users where not external and erased_at is null limit 5000`;
      const distinct = (pick: (v: (typeof values)[number]) => string | null) =>
        [...new Set(values.map(pick).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
      return {
        rules: (await rules(tx)).map(view),
        escalation: await escalationSettings(tx),
        teams: teams.map((t): RuleTeamView => ({
          id: t.id,
          name: t.name,
          conditions: z.array(RuleCondition).parse(t.ruleConditions),
          members: t.members,
        })),
        options: {
          teams: await tx<
            { id: string; name: string; source: string }[]
          >`select id, name, source from teams order by name, id`,
          courses: await tx<
            { id: string; name: string; kind: "course" | "program" }[]
          >`select id, title as name, kind from courses order by title, id`,
          values: Object.fromEntries(
            ruleFields.map((f) => [f, distinct((v) => (f === "jobTitle" ? v.jobTitle : v[f]))]),
          ) as RulesOverview["options"]["values"],
        },
      };
    }),
  );

  app.post("/v1/rules/preview", admins, async (req) => {
    const body = parseBody(SaveRuleRequest, req.body);
    return withTenant(sql, { tenantId: req.user.tid }, (tx) => previewRule(tx, body));
  });
}

/** Creating, changing and removing a rule. */
function registerRuleEdits(app: FastifyInstance, ctx: RulesCtx) {
  const { deps, admins } = ctx;
  const { sql } = deps;
  app.post("/v1/rules", admins, async (req, reply) => {
    const body = parseBody(SaveRuleRequest, req.body);
    try {
      const rule = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
        await checkTargets(tx, body, req.user);
        const [count] = await tx<{ total: number }[]>`select count(*)::int as total from automation_rules`;
        if (count!.total >= 100) throw new HttpError(409, "rule_limit", "at most 100 rules per organisation");
        const [row] = await tx<
          { id: string }[]
        >`insert into automation_rules (tenant_id, name, enabled, trigger, conditions, actions, created_by)
          values (${req.user.tid}, ${body.name}, ${body.enabled}, ${tx.json(body.trigger)}, ${tx.json(body.conditions)}, ${tx.json(body.actions)}, ${req.user.sub}) returning id`;
        await audit(tx, {
          tenantId: req.user.tid,
          actorId: req.user.sub,
          action: "rule.created",
          target: `rule:${row!.id}`,
          details: { trigger: body.trigger.type, actions: body.actions.map((a) => a.type) },
        });
        return view((await rules(tx, row!.id))[0]!);
      });
      return reply.code(201).send({ rule });
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, "rule_exists", "a rule with this name already exists");
      throw err;
    }
  });

  app.put("/v1/rules/:id", admins, async (req) => {
    const { id } = Id.parse(req.params);
    const body = parseBody(SaveRuleRequest, req.body);
    try {
      return await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
        const [current] = await tx<
          { enabled: boolean }[]
        >`select enabled from automation_rules where id = ${id} for update`;
        if (!current) throw notFound("rule");
        await checkTargets(tx, body, req.user);
        // Switching a rule on again starts afresh: people and changes from the pause do not count.
        await tx`update automation_rules set name = ${body.name}, enabled = ${body.enabled}, trigger = ${tx.json(body.trigger)},
          conditions = ${tx.json(body.conditions)}, actions = ${tx.json(body.actions)}, updated_at = now(),
          active_since = case when ${body.enabled && !current.enabled} then now() else active_since end where id = ${id}`;
        await audit(tx, {
          tenantId: req.user.tid,
          actorId: req.user.sub,
          action: "rule.changed",
          target: `rule:${id}`,
          details: { enabled: body.enabled, trigger: body.trigger.type },
        });
        return { rule: view((await rules(tx, id))[0]!) };
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, "rule_exists", "a rule with this name already exists");
      throw err;
    }
  });

  app.delete("/v1/rules/:id", admins, async (req) => {
    const { id } = Id.parse(req.params);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      if (!(await tx`delete from automation_rules where id = ${id} returning id`)[0]) throw notFound("rule");
      await audit(tx, { tenantId: req.user.tid, actorId: req.user.sub, action: "rule.removed", target: `rule:${id}` });
    });
    return { ok: true };
  });
}

/** Running a rule now, what its runs did, and the escalation settings. */
function registerRuleRunsAndEscalation(app: FastifyInstance, ctx: RulesCtx) {
  const { deps, admins, revoke } = ctx;
  const { sql } = deps;
  /** Runs a rule now instead of at the next hourly sweep. */
  app.post("/v1/rules/:id/run", admins, async (req) => {
    const { id } = Id.parse(req.params);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      if (!(await tx`select 1 from automation_rules where id = ${id}`)[0]) throw notFound("rule");
    });
    return { subjects: await runRule({ sql, mailer: deps.mailer, webUrl: deps.webUrl, revoke }, req.user.tid, id) };
  });

  app.get("/v1/rules/:id/runs", admins, async (req) => {
    const { id } = Id.parse(req.params);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      if (!(await tx`select 1 from automation_rules where id = ${id}`)[0]) throw notFound("rule");
      const rows = await tx<
        {
          id: string;
          userId: string | null;
          name: string | null;
          subjectKey: string;
          outcome: RuleRunView["outcome"];
          details: RuleRunView["details"];
          createdAt: Date;
        }[]
      >`
        select x.id, x.user_id, u.name, x.subject_key, x.outcome, x.details, x.created_at from automation_rule_runs x
        left join users u on u.id = x.user_id and u.erased_at is null where x.rule_id = ${id} order by x.created_at desc, x.id limit 200`;
      return {
        runs: rows.map((r): RuleRunView => ({
          id: r.id,
          person: r.userId && r.name ? { id: r.userId, name: r.name } : null,
          subject: r.subjectKey.split(":")[0]!,
          outcome: r.outcome,
          details: r.details,
          at: r.createdAt.toISOString(),
        })),
      };
    });
  });

  app.put("/v1/rules/escalation", admins, async (req) => {
    const body = parseBody(EscalationSettings, req.body);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await tx`insert into escalation_settings (tenant_id, enabled, lead_days, line_days) values (${req.user.tid}, ${body.enabled}, ${body.leadDays}, ${body.lineDays})
        on conflict (tenant_id) do update set enabled = excluded.enabled, lead_days = excluded.lead_days, line_days = excluded.line_days, updated_at = now()`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "rule.escalation_changed",
        details: body,
      });
      return { escalation: await escalationSettings(tx) };
    });
  });
}

/** Teams that follow conditions. */
function registerRuleTeams(app: FastifyInstance, ctx: RulesCtx) {
  const { deps, admins, revoke } = ctx;
  const { sql } = deps;
  // Teams that follow conditions: created here, members kept in step at once and every hour.
  const saveTeam = async (user: Claims, body: z.output<typeof SaveRuleTeamRequest>, id?: string) => {
    const tenantId = user.tid;
    const actorId = user.sub;
    try {
      const { team, changed } = await withTenant(sql, { tenantId }, async (tx) => {
        let teamId = id;
        if (teamId) {
          // Its conditions decide who holds the team's role: for a team that gives one, that is an
          // administrator's decision, as filling it by a rule is.
          const [current] = await tx<
            { grantsRole: string | null }[]
          >`select grants_role from teams where id = ${teamId} and source = 'rule'`;
          if (current?.grantsRole && !can(user, "manageOrg"))
            throw new HttpError(
              403,
              "rule_team_grants_role",
              "this team gives a role: only the organisation's administrators change who is in it",
            );
          const [t] =
            await tx`update teams set name = ${body.name}, rule_conditions = ${tx.json(body.conditions)} where id = ${teamId} and source = 'rule' returning id`;
          if (!t) throw notFound("team");
        } else {
          const [t] = await tx<
            { id: string }[]
          >`insert into teams (tenant_id, name, created_by, source, rule_conditions)
            values (${tenantId}, ${body.name}, ${actorId}, 'rule', ${tx.json(body.conditions)}) returning id`;
          teamId = t!.id;
        }
        const changed = await syncRuleTeams(tx, tenantId, teamId);
        await audit(tx, {
          tenantId,
          actorId,
          action: id ? "team.changed" : "team.created",
          target: `team:${teamId}`,
          details: { rule: true },
        });
        const [team] = await tx<
          { members: number }[]
        >`select count(*)::int as members from team_members where team_id = ${teamId}`;
        return {
          team: {
            id: teamId,
            name: body.name,
            conditions: body.conditions,
            members: team!.members,
          } satisfies RuleTeamView,
          changed,
        };
      });
      await revoke(changed);
      return team;
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, "team_exists", "a team with this name already exists");
      throw err;
    }
  };
  app.post("/v1/rules/teams", admins, async (req, reply) =>
    reply.code(201).send({ team: await saveTeam(req.user, parseBody(SaveRuleTeamRequest, req.body)) }),
  );
  app.put("/v1/rules/teams/:id", admins, async (req) => ({
    team: await saveTeam(req.user, parseBody(SaveRuleTeamRequest, req.body), Id.parse(req.params).id),
  }));
}
