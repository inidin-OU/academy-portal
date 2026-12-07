import { z } from "zod";
import { SaveAgentRuleRequest } from "@academy/contracts";
import type { ToolSpec } from "./tools.js";

/**
 * The organisation's rule for AI agents (ADR 0503): the person's view of it, and the administrators'
 * setting. An agent can tighten the rule but never loosen it: read only refuses every change, and off
 * refuses the agent itself.
 */
export const agentRuleTools: ToolSpec[] = [
  {
    name: "my_agent_rule",
    title: "My organisation's rule for AI agents",
    description:
      "Whether the organisation I'm signed in to allows AI agents (allowed), lets them only read (read_only) or switched them off (off), and its name; null for a platform account without an organisation. Explains why changing tools are refused.",
    permission: "learn",
    method: "GET",
    path: "/v1/me/agent-rule",
    input: z.object({}),
  },
  {
    name: "agent_rule",
    title: "AI agents in the organisation",
    description:
      "The organisation's rule for its members' AI agents (personal access tokens and agents connected with OAuth): allowed, read_only or off, and who changed it last. The learning app and the integration API are not affected.",
    permission: "manageOrg",
    method: "GET",
    path: "/v1/admin/agent-rule",
    input: z.object({}),
  },
  {
    name: "set_agent_rule",
    title: "Set the rule for AI agents",
    description:
      "Set the organisation's rule for its members' AI agents: allowed, read_only (agents only read) or off (agents are refused, this one too). It holds at once for everyone in the organisation and goes to the audit log; tokens stay and work again when allowed. Ask the user first. Only an administrator can loosen it again, in the portal.",
    permission: "manageOrg",
    method: "PUT",
    path: "/v1/admin/agent-rule",
    input: SaveAgentRuleRequest,
    dangerous: true,
  },
];
