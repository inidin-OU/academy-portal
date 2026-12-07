import type { FastifyInstance } from "fastify";
import {
  SaveAgentRuleRequest,
  type AgentRule,
  type AgentRuleView,
  type MyAgentRule,
  type MyAgentRuleView,
} from "@academy/contracts";
import { requirePermission, type Claims } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";

/**
 * An organisation's rule for its members' AI agents (ADR 0503): allowed, read only, or off. It holds
 * for its members' personal access tokens and the agents they connected with OAuth on the MCP
 * endpoint. The platform's own learning app (a first-party client), the organisation's integration
 * API (its own machine clients and routes) and platform accounts without an organisation are not
 * affected. Read on every request, like the person's roles (ADR 0175): a change holds at once, and
 * tokens are never revoked by it, so switching back restores them.
 */

/** The rule and name of an organisation (owner connection: the MCP endpoint knows no tenant yet). */
async function ruleRow(sql: Sql | Tx, tenantId: string) {
  const [row] = await sql<{ rule: AgentRule; name: string }[]>`
    select agent_rule as rule, name from tenants where id = ${tenantId}`;
  return row ?? null;
}

/** Whether a token's owner falls under an organisation's rule at all. */
const ruled = (claims: Claims) => claims.kind !== "account" && !!claims.tid && !claims.app;

/** The answer for an agent of an organisation that switched agents off. */
export const agentsOffMessage = (organisation: string) =>
  `The organisation "${organisation}" has switched off AI agents: its administrators decide this in Manage → Security → AI agents. Your tokens and connections stay and work again once they allow agents.`;

/**
 * The token owner's claims under their organisation's rule: unchanged when agents are allowed (or the
 * rule doesn't apply), read-only when the organisation allows them only to read, and `{ off }` with
 * the organisation's name when it switched them off.
 */
export async function underAgentRule(sql: Sql, claims: Claims): Promise<Claims | { off: string }> {
  if (!ruled(claims)) return claims;
  const row = await ruleRow(sql, claims.tid);
  if (!row || row.rule === "allowed") return claims;
  if (row.rule === "off") return { off: row.name };
  return { ...claims, ro: true };
}

/** The rule of the organisation a session is in, for the person's own pages; null for a platform account. */
export async function myAgentRule(sql: Sql, user: Claims): Promise<MyAgentRule | null> {
  if (user.kind === "account" || !user.tid) return null;
  const row = await withTenant(sql, { tenantId: user.tid }, (tx) => ruleRow(tx, user.tid));
  return row ? { rule: row.rule, organisation: row.name } : null;
}

/**
 * A new agent while the person's organisation switched agents off: refused, with the reason. Both the
 * consent page's "Allow" and a new personal access token for one (owner, 01.12.2026; the tokens one has are
 * kept, and Git tokens, which are no agents, are still made: the caller asks only for scope `api`).
 */
export async function refuseAgentsOff(sql: Sql, user: Claims, what: "agent" | "token" = "agent"): Promise<void> {
  const mine = await myAgentRule(sql, user);
  if (mine?.rule !== "off") return;
  const message =
    what === "token"
      ? `The organisation "${mine.organisation}" has switched off AI agents, so no new access token can be made for one: its administrators decide this in Manage → Security → AI agents. Your existing tokens stay and work again once they allow agents.`
      : agentsOffMessage(mine.organisation);
  throw new HttpError(403, "agents_off", message);
}

async function view(sql: Sql, tenantId: string): Promise<AgentRuleView> {
  return withTenant(sql, { tenantId }, async (tx) => {
    const [t] = await tx<{ rule: AgentRule; at: Date | null; byName: string | null }[]>`
      select t.agent_rule as rule, t.agent_rule_changed_at as at, case when u.erased_at is null then u.name end as by_name
      from tenants t left join users u on u.id = t.agent_rule_changed_by where t.id = ${tenantId}`;
    return {
      rule: t?.rule ?? "allowed",
      changed: t?.at ? { at: t.at.toISOString(), byName: t.byName ?? null } : null,
    };
  });
}

export async function agentRuleRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  // Those who manage the organisation's security: its administrators and global administrators
  // (a global administrator's duties pause without the second step, as everywhere).
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };

  // The person's own organisation's rule, for "My AI agents" and the consent page (and an agent asking why it may only read).
  app.get("/v1/me/agent-rule", { preHandler: [app.authenticateAccount] }, async (req): Promise<MyAgentRuleView> => ({
    organisationRule: await myAgentRule(sql, req.user),
  }));

  app.get("/v1/admin/agent-rule", admins, async (req) => view(sql, req.user.tid));

  /**
   * Changes the rule; each change goes to the audit log. An agent can call this too, but only while
   * agents are allowed in full: read only refuses every change and off refuses the agent, so an agent
   * can only ever tighten the rule, never loosen it.
   */
  app.put("/v1/admin/agent-rule", admins, async (req): Promise<AgentRuleView> => {
    const { rule } = parseBody(SaveAgentRuleRequest, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    const before = await view(sql, tenantId);
    if (before.rule === rule) return before;
    await withTenant(sql, { tenantId }, async (tx) => {
      await tx`update tenants set agent_rule = ${rule}, agent_rule_changed_at = now(), agent_rule_changed_by = ${actorId}
        where id = ${tenantId}`;
      await audit(tx, {
        tenantId,
        actorId,
        action: "agent_rule.changed",
        target: `tenant:${tenantId}`,
        details: { rule, before: before.rule, ...(req.user.via ? { viaAgent: true } : {}) },
      });
    });
    return view(sql, tenantId);
  });
}
