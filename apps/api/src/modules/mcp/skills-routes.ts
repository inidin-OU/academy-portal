import type { AgentSkillsInfo } from "@academy/contracts";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Sql } from "postgres";
import { z } from "zod";
import type { Config } from "../../config.js";
import { productName } from "../../operator/operator.js";
import { render, skillSource, skillsFor, skillsVersion, type SkillContext } from "./skills.js";
import { CLIENTS, claudePackage, codexPackage } from "./skill-packages.js";

/**
 * Skills for a person's own assistant (ADR 0502): which ones their roles get, and the package for
 * Claude or Codex. Signed in only; the package names the MCP server, never a credential.
 */
export async function agentSkillsRoutes(app: FastifyInstance, { sql, config }: { sql: Sql; config: Config }) {
  const authed = { preHandler: [app.authenticateAccount] };

  async function context(): Promise<SkillContext> {
    return { product: await productName(sql), webUrl: config.webUrl, mcpUrl: `${config.cell.apiUrl}/v1/mcp` };
  }
  const mine = (req: FastifyRequest) => skillsFor(req.user.roles ?? [], req.user.kind === "account");

  app.get("/v1/me/agent-skills", authed, async (req): Promise<AgentSkillsInfo> => {
    const ctx = await context();
    const ids = mine(req);
    return {
      skills: ids.map((id) => ({ id, description: render(skillSource(id).description, ctx) })),
      mcpUrl: ctx.mcpUrl,
      version: skillsVersion(ids, ctx),
    };
  });

  app.get("/v1/me/agent-skills/:client", authed, async (req, reply) => {
    const { client } = z.object({ client: z.enum(CLIENTS) }).parse(req.params);
    const ctx = await context();
    const ids = mine(req);
    const version = skillsVersion(ids, ctx);
    const body = client === "claude" ? claudePackage(ids, ctx, version) : codexPackage(ids, ctx, version);
    return reply
      .header("content-type", "application/zip")
      .header("content-disposition", `attachment; filename="academy-${client}.zip"`)
      .header("cache-control", "no-store")
      .send(body);
  });
}
