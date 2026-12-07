import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { granted, roles as allRoles, type Permission, type Role } from "@academy/contracts";
import {
  SKILL_IDS,
  SKILL_PERMISSIONS,
  skillFiles,
  skillSource,
  skillsFor,
  type SkillId,
} from "../src/modules/mcp/skills.js";
import { TOOLS } from "../src/modules/mcp/tools.js";
import { addUser, bearer, createTestApp, platformAccountSession, signup, type TestContext } from "./helpers.js";

/** Skills for one's own assistant (ADR 0502): the texts hold to the tool list, the packages to the roles. */

const DIR = fileURLToPath(new URL("../agent-skills", import.meta.url));
/** Names in backticks that look like tools but are something else: the MCP server's own tools, roles. */
const NOT_TOOLS = new Set(["search_tools", "call_tool", "create_upload_link", "finish_upload", ...allRoles]);
const toolLike = /`([a-z][a-z0-9]*(?:_[a-z0-9]+)+)`/g;
const perms = (p: Permission | readonly Permission[]): readonly Permission[] => (typeof p === "string" ? [p] : p);

describe("the skill texts", () => {
  it("has a folder for each skill and nothing else", () => {
    const folders = readdirSync(DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    expect(folders).toEqual([...SKILL_IDS].sort());
  });

  it.each(SKILL_IDS)("%s follows the Agent Skills format", (id) => {
    const text = readFileSync(`${DIR}/${id}/SKILL.md`, "utf8").replace(/\r\n/g, "\n");
    const front = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? "";
    expect(/^name: (.+)$/m.exec(front)?.[1]).toBe(id);
    const description = skillSource(id).description;
    expect(description.length).toBeGreaterThan(40);
    expect(description.length).toBeLessThanOrEqual(1024 - 40); // room for a long product name
    expect(description).not.toMatch(/[<>]/);
    expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(text.split("\n").length).toBeLessThanOrEqual(300);
  });

  it.each(SKILL_IDS)("%s names only tools that exist and that its roles may use", (id) => {
    const text = skillSource(id).text;
    const named = [...text.matchAll(toolLike)].map((m) => m[1]!).filter((n) => !NOT_TOOLS.has(n));
    expect(
      named.filter((n) => !TOOLS.has(n)),
      "unknown tools",
    ).toEqual([]);
    // Everyone holds `learn`; a skill's own permissions open the rest.
    const open = new Set<Permission>(["learn", ...(SKILL_PERMISSIONS[id] ?? [])]);
    const closed = named.filter((n) => !perms(TOOLS.get(n)!.permission).some((p) => open.has(p)));
    expect(closed, "tools the skill's roles may not use").toEqual([]);
  });

  it("leaves no placeholder in a package", () => {
    const ctx = { product: "Example Academy", webUrl: "https://academy.example.com", mcpUrl: "https://x/v1/mcp" };
    for (const id of SKILL_IDS)
      for (const f of skillFiles(id, ctx)) {
        expect(f.data, f.path).not.toContain("{{");
      }
  });
});

describe("who gets which skill", () => {
  const of = (r: Role[], account = false) => skillsFor(r, account);
  it("gives learners the basics and learning", () => {
    expect(of(["student"])).toEqual(["academy-basics", "academy-learner"]);
    expect(of([], true)).toEqual(["academy-basics", "academy-learner"]);
  });
  it("adds each role's own skill", () => {
    expect(of(["trainer"])).toContain("academy-trainer");
    expect(of(["mentor"])).toContain("academy-mentor");
    expect(of(["hr"])).toContain("academy-hr");
    expect(of(["accounting"])).toContain("academy-finance");
    expect(of(["student"])).not.toContain("academy-trainer");
  });
  it("keeps a plain administrator to administration", () => {
    expect(of(["org_admin"])).toEqual(["academy-basics", "academy-admin"]);
    expect(of(["org_admin", "trainer"])).toEqual([
      "academy-basics",
      "academy-learner",
      "academy-trainer",
      "academy-admin",
    ]);
  });
  it("gives the global administrator every duty", () => {
    expect(of(["global_admin"])).toEqual([
      "academy-basics",
      "academy-learner",
      "academy-admin",
      "academy-hr",
      "academy-finance",
    ]);
  });
  it("opens each skill only to roles that hold its permission", () => {
    let checked = 0;
    for (const role of allRoles)
      for (const id of of([role])) {
        const need = SKILL_PERMISSIONS[id as SkillId];
        if (!need) continue;
        checked++;
        expect(
          need.some((p) => granted[role].includes(p)),
          `${role} → ${id}`,
        ).toBe(true);
      }
    expect(checked).toBeGreaterThan(0); // a skill with a permission was there to check
  });
});

describe("the download", () => {
  let ctx: TestContext;
  let owner: Awaited<ReturnType<typeof signup>>;
  beforeAll(async () => {
    ctx = await createTestApp();
    owner = await signup(ctx.app);
  }, 60_000);
  afterAll(() => ctx.close());

  const get = (url: string, token?: string) =>
    ctx.app.inject({ method: "GET", url, ...(token ? { headers: bearer(token) } : {}) });

  it("lists a trainer's skills with the MCP address", async () => {
    const trainer = await addUser(ctx.app, owner, "trainer");
    const res = await get("/v1/me/agent-skills", trainer.token);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.skills.map((s: { id: string }) => s.id)).toEqual([
      "academy-basics",
      "academy-learner",
      "academy-trainer",
    ]);
    expect(body.mcpUrl).toBe(`${ctx.config.cell.apiUrl}/v1/mcp`);
    expect(body.version).toMatch(/^1\.0\.0-[0-9a-f]{10}$/);
    for (const s of body.skills) expect(s.description).not.toContain("{{");
  });

  it("packs a Claude plugin with the skills, the server and no credential", async () => {
    const trainer = await addUser(ctx.app, owner, "trainer");
    const res = await get("/v1/me/agent-skills/claude", trainer.token);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("application/zip");
    expect(res.headers["content-disposition"]).toContain("academy-claude.zip");
    const zip = res.rawPayload.toString("utf8"); // stored entries: names and texts are readable
    for (const name of [
      "academy/.claude-plugin/plugin.json",
      "academy/.mcp.json",
      "academy/skills/academy-basics/SKILL.md",
      "academy/skills/academy-trainer/SKILL.md",
      "academy/skills/academy-trainer/references/tools.md",
    ])
      expect(zip).toContain(name);
    expect(zip).not.toContain("academy-admin/SKILL.md");
    expect(zip).toContain(`"url": "${ctx.config.cell.apiUrl}/v1/mcp"`);
    expect(zip).not.toMatch(/acad_[A-Za-z0-9]/);
    expect(zip).not.toContain("{{");
  });

  it("packs a Codex marketplace whose skills need the MCP server", async () => {
    const admin = await addUser(ctx.app, owner, "org_admin");
    const res = await get("/v1/me/agent-skills/codex", admin.token);
    expect(res.statusCode).toBe(200);
    const zip = res.rawPayload.toString("utf8");
    for (const name of [
      "academy-codex/.agents/plugins/marketplace.json",
      "academy-codex/plugins/academy/plugin.json",
      "academy-codex/plugins/academy/mcp.json",
      "academy-codex/plugins/academy/skills/academy-admin/SKILL.md",
      "academy-codex/plugins/academy/skills/academy-admin/agents/openai.yaml",
    ])
      expect(zip).toContain(name);
    expect(zip).not.toContain("academy-learner/SKILL.md");
    expect(zip).toContain('transport: "streamable_http"');
  });

  it("gives a free learner the learner's skills", async () => {
    const learner = await platformAccountSession(ctx);
    const res = await get("/v1/me/agent-skills", learner.token);
    expect(res.statusCode).toBe(200);
    expect(res.json().skills.map((s: { id: string }) => s.id)).toEqual(["academy-basics", "academy-learner"]);
  });

  it("refuses without sign-in and for an unknown assistant", async () => {
    expect((await get("/v1/me/agent-skills")).statusCode).toBe(401);
    expect((await get("/v1/me/agent-skills/claude")).statusCode).toBe(401);
    expect((await get("/v1/me/agent-skills/other", owner.token)).statusCode).toBe(400);
  });
});
