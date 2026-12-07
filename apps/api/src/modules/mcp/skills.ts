import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { granted, type Permission, type Role } from "@academy/contracts";
import { TOOLS, type ToolSpec } from "./tools.js";

/**
 * The skills a person's own assistant can install (ADR 0502): one folder per skill under
 * `apps/api/agent-skills`, picked by the person's roles. The texts name tools; a test holds them to
 * the tool list.
 */
export const SKILL_IDS = [
  "academy-basics",
  "academy-learner",
  "academy-trainer",
  "academy-mentor",
  "academy-admin",
  "academy-hr",
  "academy-finance",
] as const;
export type SkillId = (typeof SKILL_IDS)[number];

/** Who gets a skill: the permissions that open it (any of them); null = everyone. */
export const SKILL_PERMISSIONS: Record<SkillId, readonly Permission[] | null> = {
  "academy-basics": null,
  "academy-learner": ["learn"],
  "academy-trainer": ["teach"],
  "academy-mentor": ["mentor"],
  "academy-admin": ["manageOrg", "manageKeys"],
  "academy-hr": ["manageHr"],
  "academy-finance": ["manageFinance"],
};

/** The folder of the skill sources: from source two levels up, one level up from dist/. */
const SKILLS_DIR =
  ["../../../agent-skills", "../agent-skills"]
    .map((rel) => fileURLToPath(new URL(rel, import.meta.url)))
    .find((dir) => existsSync(join(dir, "academy-basics", "SKILL.md"))) ??
  fileURLToPath(new URL("../../../agent-skills", import.meta.url));

/** What a person who holds these roles may do; a platform account (no organisation) learns only. */
export function permissionsOf(roles: readonly Role[], account: boolean): Set<Permission> {
  if (account) return new Set(["learn"]);
  return new Set(roles.flatMap((r) => granted[r]));
}

/**
 * The skills for a person. A pure administrator gets no learner skill: their area is the
 * administration (roles apart, ADR 0028), though `learn` lets them read courses.
 */
export function skillsFor(roles: readonly Role[], account: boolean): SkillId[] {
  const perms = permissionsOf(roles, account);
  const adminOnly = !account && roles.length > 0 && roles.every((r) => r === "org_admin");
  return SKILL_IDS.filter((id) => {
    if (id === "academy-learner" && adminOnly) return false;
    const need = SKILL_PERMISSIONS[id];
    return !need || need.some((p) => perms.has(p));
  });
}

export interface SkillSource {
  id: SkillId;
  /** SKILL.md as written, with its placeholders. */
  text: string;
  description: string;
}

const cache = new Map<SkillId, SkillSource>();

/** Reads a skill's SKILL.md (once per process). */
export function skillSource(id: SkillId): SkillSource {
  const hit = cache.get(id);
  if (hit) return hit;
  const text = readFileSync(join(SKILLS_DIR, id, "SKILL.md"), "utf8").replace(/\r\n/g, "\n");
  const description = /^description:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? "";
  const source = { id, text, description };
  cache.set(id, source);
  return source;
}

export interface SkillContext {
  product: string;
  webUrl: string;
  mcpUrl: string;
}

/** Fills the placeholders with the installation's own name and addresses. */
export const render = (text: string, ctx: SkillContext): string =>
  text.replace(/\{\{(product|webUrl|mcpUrl)\}\}/g, (_, key: keyof SkillContext) => ctx[key]);

const permissionList = (t: ToolSpec): readonly Permission[] =>
  typeof t.permission === "string" ? [t.permission] : t.permission;

/** The tools a skill is about: those its permissions open (the learner's: those everyone may use). */
export function toolsOfSkill(id: SkillId): ToolSpec[] {
  const need = SKILL_PERMISSIONS[id];
  if (!need) return [];
  return [...TOOLS.values()]
    .filter((t) => permissionList(t).some((p) => need.includes(p)))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** `references/tools.md` of a skill: its tools by name and title, marked where they ask first. */
export function toolsReference(id: SkillId): string {
  const tools = toolsOfSkill(id);
  const rows = tools.map((t) => `| \`${t.name}\`${t.dangerous ? " ✱" : ""} | ${t.title.replace(/\|/g, "\\|")} |`);
  return [
    `# Tools of ${id}`,
    "",
    `${tools.length} tools. ✱ = needs \`confirm: true\`: it cannot be undone or it costs money or AI budget, so ask the person first. Every tool's input is described in the MCP server's tool list; tools not listed there are reached with \`search_tools\` and \`call_tool\`.`,
    "",
    "| Tool | What it does |",
    "|---|---|",
    ...rows,
    "",
  ].join("\n");
}

/** The files of one skill folder, rendered. */
export function skillFiles(id: SkillId, ctx: SkillContext): { path: string; data: string }[] {
  const files = [{ path: `${id}/SKILL.md`, data: render(skillSource(id).text, ctx) }];
  if (SKILL_PERMISSIONS[id]) files.push({ path: `${id}/references/tools.md`, data: toolsReference(id) });
  return files;
}

/**
 * A short version of what the person would download: changes with the texts, the tool list and the
 * installation's addresses, so the page can say when a download is out of date.
 */
export function skillsVersion(ids: readonly SkillId[], ctx: SkillContext): string {
  const h = createHash("sha256");
  for (const id of ids) for (const f of skillFiles(id, ctx)) h.update(f.path).update("\0").update(f.data).update("\0");
  return `1.0.0-${h.digest("hex").slice(0, 10)}`;
}
