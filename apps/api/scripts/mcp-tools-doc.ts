import { writeFileSync } from "node:fs";
import { TOOLS } from "../src/modules/mcp/tools.js";
import { TOOLSETS, TOOLSET_TITLES, toolsetOfTool } from "../src/modules/mcp/toolsets.js";
import type { ToolSpec } from "../src/modules/mcp/tools.js";
import { scopeOfTool } from "../src/modules/mcp/scopes.js";
import { isStable } from "../src/modules/mcp/stable.js";

/** Writes docs/mcp-tools.md: every MCP tool by toolset (ADR 0175). */
const who = (t: ToolSpec) => (typeof t.permission === "string" ? [t.permission] : t.permission).join(", ");
let out =
  "# MCP tools\n\nGenerated from `apps/api/src/modules/mcp/tools*.ts` (ADR 0175); do not edit by hand. Regenerate with `corepack pnpm --filter @academy/api mcp:tools-doc`.\n\n";
out += `${TOOLS.size} tools. \`tools/list\` shows the toolsets of the person's roles; \`search_tools\` and \`call_tool\` reach the rest; tokens that may write also get \`create_upload_link\` and \`finish_upload\` for files over about 4 MB (ADR 0504). ✱ = asks for \`confirm\` (cannot be undone, or costs money or AI budget). Scope: what an agent signed in with OAuth must have been allowed (ADR 0341; \`mcp\` allows every tool). ★ = stable: kept to the v1 promise (ADR 0347, [contract](integrations/mcp-stable-v1.json)).\n`;
for (const s of TOOLSETS) {
  const ts = [...TOOLS.values()].filter((t) => toolsetOfTool(t) === s).sort((a, b) => a.name.localeCompare(b.name));
  out += `\n## ${s} (${ts.length})\n\n${TOOLSET_TITLES[s]}.\n\n| Tool | What it does | Who | Scope |\n|---|---|---|---|\n`;
  for (const t of ts)
    out += `| \`${t.name}\`${t.dangerous ? " ✱" : ""}${isStable(t) ? " ★" : ""} | ${t.title.replace(/\|/g, "\\|")} | ${who(t)} | \`${scopeOfTool(t)}\` |\n`;
}
writeFileSync(process.argv[2] ?? new URL("../../../docs/mcp-tools.md", import.meta.url), out);
console.log(TOOLS.size);
process.exit(0);
