# Agent skills

Skills that teach a person's own AI assistant (Claude, Codex) how to work in the Academy through its
MCP server. People download them under *My account → My AI agents → Skills for your assistant*,
packed for their assistant and their roles (`src/modules/mcp/skills*.ts`, ADR 0502).

- One folder per skill, in the [Agent Skills](https://agentskills.io/specification) format: `SKILL.md`
  with `name` (the folder's name) and `description` in its front matter, Markdown below.
- `{{product}}`, `{{webUrl}}` and `{{mcpUrl}}` are filled in when the package is made, from the
  installation's own data. Never write an operator's name or address here.
- Name a tool only as it is (`create_course`): `test/agent-skills.test.ts` fails when a skill names a
  tool that does not exist or that the skill's roles may not use. Prefer the stable tools (★ in
  `docs/mcp-tools.md`) where there is a choice.
- `references/tools.md` of each skill is generated into the package from the tool list; don't add one.
- Which roles get which skill is in `src/modules/mcp/skills.ts`.
- Keep a `SKILL.md` under 300 lines; longer material goes into `references/` next to it.
- English only, like the handbooks; the skills tell the assistant to answer in the person's language.
