import { AGENT_SKILL_CLIENTS, type AgentSkillClient } from "@academy/contracts";
import { zip } from "../../interop/zip.js";
import { skillFiles, skillSource, type SkillContext, type SkillId } from "./skills.js";

/**
 * The download for one assistant (ADR 0502): the person's skills and the MCP server's address,
 * never a credential. The assistant signs in with OAuth when first used.
 */
export const CLIENTS = AGENT_SKILL_CLIENTS;
type Client = AgentSkillClient;

export const SKILL_TITLES: Record<SkillId, string> = {
  "academy-basics": "Basics",
  "academy-learner": "Learning",
  "academy-trainer": "Teaching",
  "academy-mentor": "Mentoring",
  "academy-admin": "Administration",
  "academy-hr": "People development",
  "academy-finance": "Finances",
};

/** The server's name in the assistant; the skills say `academy` too. */
const SERVER = "academy";
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const describe = (ctx: SkillContext) => `Work in ${ctx.product} (${ctx.webUrl}) with your own roles.`;

function readme(client: Client, ids: readonly SkillId[], ctx: SkillContext, version: string): string {
  const list = ids.map((id) => `- \`${id}\`: ${SKILL_TITLES[id]}`).join("\n");
  const steps =
    client === "claude"
      ? [
          "## Claude (claude.ai, Claude Desktop)",
          "",
          "1. Customize → Plugins → Add → Upload plugin, and choose this zip file as it is.",
          `2. Open the plugin's Connectors tab and connect \`${SERVER}\`. Sign in to ${ctx.product} and click Allow.`,
          `   If plugins are not offered: Customize → Connectors → Add custom connector with the address ${ctx.mcpUrl}, then Customize → Skills → Upload a skill for each folder in \`skills/\` (zip the folder itself).`,
          "",
          "## Claude Code",
          "",
          "1. Unpack the zip into `~/.claude/skills/` (Windows: `%USERPROFILE%\\.claude\\skills\\`), so that `~/.claude/skills/academy/.claude-plugin/plugin.json` exists.",
          "   For one session only: `claude --plugin-dir <path to the unpacked academy folder>`.",
          `2. Start Claude Code, type \`/mcp\`, choose \`${SERVER}\` and sign in to ${ctx.product} in the browser.`,
        ]
      : [
          "## Codex CLI and IDE extension",
          "",
          "1. Copy the folders in `plugins/academy/skills/` into `~/.agents/skills/` (Windows: `%USERPROFILE%\\.agents\\skills\\`).",
          `2. Add the server: \`codex mcp add ${SERVER} --url ${ctx.mcpUrl}\``,
          `3. Sign in: \`codex mcp login ${SERVER}\`, then sign in to ${ctx.product} in the browser and click Allow.`,
          "",
          "## Codex app",
          "",
          "1. Unpack the zip and add the folder as a plugin marketplace: `codex plugin marketplace add <path to the unpacked academy-codex folder>`.",
          "2. Restart the app, open Plugins and install the plugin from that marketplace; sign in when asked.",
        ];
  return [
    `# ${ctx.product} for ${client === "claude" ? "Claude" : "Codex"}`,
    "",
    `Version ${version}. Skills for your roles:`,
    "",
    list,
    "",
    `The MCP server is ${ctx.mcpUrl}. This package holds no password or token: your assistant signs in`,
    `with your own ${ctx.product} account and can do only what you can do there.`,
    "",
    ...steps,
    "",
    "## Updates and removal",
    "",
    `Your roles or ${ctx.product} change: download the package again under My account → My AI agents and replace the old one.`,
    `To cut the assistant off, disconnect it under My account → My AI agents in ${ctx.product}.`,
    "",
  ].join("\n");
}

/** Claude: one plugin folder, for claude.ai's plugin upload and for Claude Code. */
export function claudePackage(ids: readonly SkillId[], ctx: SkillContext, version: string): Buffer {
  const root = "academy";
  const files = [
    {
      name: `${root}/.claude-plugin/plugin.json`,
      data: json({
        name: "academy",
        displayName: ctx.product,
        version,
        description: describe(ctx),
        author: { name: ctx.product, url: ctx.webUrl },
        homepage: ctx.webUrl,
      }),
    },
    { name: `${root}/.mcp.json`, data: json({ mcpServers: { [SERVER]: { type: "http", url: ctx.mcpUrl } } }) },
    { name: `${root}/README.md`, data: readme("claude", ids, ctx, version) },
    ...ids.flatMap((id) => skillFiles(id, ctx).map((f) => ({ name: `${root}/skills/${f.path}`, data: f.data }))),
  ];
  return zip(files);
}

/** Codex's own file for a skill: its name and that it needs the MCP server. */
function openaiYaml(id: SkillId, ctx: SkillContext): string {
  const q = (s: string) => JSON.stringify(s);
  return [
    "interface:",
    `  display_name: ${q(`${ctx.product}: ${SKILL_TITLES[id]}`)}`,
    `  short_description: ${q(
      skillSource(id)
        .description.replace(/\{\{product\}\}/g, ctx.product)
        .slice(0, 120),
    )}`,
    "dependencies:",
    "  tools:",
    `    - type: "mcp"`,
    `      value: ${q(SERVER)}`,
    `      description: ${q(`${ctx.product} MCP server`)}`,
    `      transport: "streamable_http"`,
    `      url: ${q(ctx.mcpUrl)}`,
    "",
  ].join("\n");
}

/** Codex: a local plugin marketplace with one plugin, whose skills also work copied on their own. */
export function codexPackage(ids: readonly SkillId[], ctx: SkillContext, version: string): Buffer {
  const root = "academy-codex";
  const plugin = `${root}/plugins/academy`;
  const files = [
    { name: `${root}/README.md`, data: readme("codex", ids, ctx, version) },
    {
      name: `${root}/.agents/plugins/marketplace.json`,
      data: json({
        name: "academy",
        interface: { displayName: ctx.product },
        plugins: [
          {
            name: "academy",
            source: { source: "local", path: "./plugins/academy" },
            policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
            category: "Productivity",
          },
        ],
      }),
    },
    {
      name: `${plugin}/plugin.json`,
      data: json({
        $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
        name: "academy",
        version,
        description: describe(ctx),
        author: { name: ctx.product, url: ctx.webUrl },
        homepage: ctx.webUrl,
      }),
    },
    {
      name: `${plugin}/mcp.json`,
      data: json({
        $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
        mcpServers: { [SERVER]: { type: "streamable-http", url: ctx.mcpUrl } },
      }),
    },
    ...ids.flatMap((id) => [
      ...skillFiles(id, ctx).map((f) => ({ name: `${plugin}/skills/${f.path}`, data: f.data })),
      { name: `${plugin}/skills/${id}/agents/openai.yaml`, data: openaiYaml(id, ctx) },
    ]),
  ];
  return zip(files);
}
