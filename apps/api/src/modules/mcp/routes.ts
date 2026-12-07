import type { FastifyInstance } from "fastify";
import { mcpServerRoutes, type McpDeps } from "./server.js";
import { agentSkillsRoutes } from "./skills-routes.js";
import { agentRuleRoutes } from "./agent-rule.js";

/**
 * The MCP area: the server itself, the skills a person installs in their own assistant (ADR 0502), and the
 * organisation's rule for agents with the person's view of it (ADR 0503).
 */
export async function mcpRoutes(app: FastifyInstance, deps: McpDeps) {
  await app.register(mcpServerRoutes, deps);
  await app.register(agentSkillsRoutes, deps);
  await app.register(agentRuleRoutes, deps);
}
