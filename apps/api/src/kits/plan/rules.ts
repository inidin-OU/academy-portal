/** What is wrong with a design by the rules, before any model looks at it: the lab, the learner's own environment, the structure. */
import type { KitPlanDidactics, KitPlanStructure } from "@academy/contracts";
import { currentCatalog, envBase, envBlock } from "../../labs/environments/catalog.js";
import { graphProblem, moduleOrderGaps, UNIT_FRAMEWORK } from "../rules.js";
import { Design } from "./design.js";

export const BATCH_PRACTICE = new Set(["lab-run", "lab-web"]);
export const SESSION_PRACTICE = new Set(["lab-session", "project-step"]);

/** What the lab can't check as asked: browser checks, unit and static checks outside a session, unit without its framework, pages without a web base. */
export function adapterProblems(
  where: string,
  checks: readonly string[],
  env: { base: string; blocks: readonly string[] } | null,
  session = true,
): string[] {
  const out: string[] = [];
  const base = env ? envBase(env.base) : undefined;
  const blocks = new Set(env?.blocks ?? []);
  for (const c of new Set(checks)) {
    if (c === "e2e") out.push(`${where}: browser checks (e2e) are not offered yet; use http, unit or static`);
    else if (!session && (c === "unit" || c === "static"))
      out.push(`${where}: ${c} checks run in a session (lab-session or project-step), not in a single run`);
    else if (c === "unit" && base && !(UNIT_FRAMEWORK[base.key] && blocks.has(UNIT_FRAMEWORK[base.key]!)))
      out.push(
        `${where}: unit checks need a test framework in the environment${UNIT_FRAMEWORK[base.key] ? ` (the building block ${UNIT_FRAMEWORK[base.key]})` : `, and ${base.key} has none`}`,
      );
    else if (c === "http" && base && base.preview.kind !== "web-http")
      out.push(`${where}: http checks need a web environment, ${base.key} has none`);
  }
  return out;
}

/** What a lab check sees of the design: the environment, its base and blocks, and the problems found so far. */
interface LabView {
  didactics: KitPlanDidactics;
  env: KitPlanDidactics["environment"];
  base: ReturnType<typeof envBase>;
  blocks: Set<string>;
  out: string[];
}

/** The environment against the catalogue and the topic's language; or none named though the lab is used. */
function environmentProblems(lab: LabView, milestones: string[], labLanguage: string | null): void {
  const { didactics, env, base, blocks, out } = lab;
  const inLab = didactics.blocks.filter(
    (b) => BATCH_PRACTICE.has(b.practice.kind) || SESSION_PRACTICE.has(b.practice.kind),
  );
  if (env) {
    if (!base)
      out.push(
        `the lab environment's base ${env.base} is not in the catalogue (${currentCatalog()
          .bases.map((b) => b.key)
          .join(", ")})`,
      );
    for (const key of blocks) {
      const block = envBlock(key);
      if (!block) out.push(`the lab environment's building block ${key} is not in the catalogue`);
      else if (base && !block.bases.includes(base.key))
        out.push(`the building block ${key} does not work with ${base.key}`);
    }
    if (base && labLanguage && base.language !== labLanguage)
      out.push(`the environment ${base.key} runs ${base.language}, the topic is practised in ${labLanguage}`);
  } else if (inLab.length || (milestones.length > 0 && didactics.milestones.some((m) => m.checks.length > 0))) {
    out.push(`${inLab.length} block(s) are practised in the lab, but the design names no lab environment`);
  }
}

/** A block's or milestone's checks, as the lab's test adapters take them. */
const checkable = (lab: LabView, where: string, checks: readonly string[], session: boolean) =>
  lab.out.push(...adapterProblems(where, checks, lab.env ?? null, session));

/** Each block practised in the lab: checked at all, and by what its kind of run can check. */
function practiceProblems(lab: LabView): void {
  const { didactics, out } = lab;
  for (const b of didactics.blocks) {
    const kind = b.practice.kind;
    if (BATCH_PRACTICE.has(kind) || SESSION_PRACTICE.has(kind)) {
      if (b.practice.checks.length === 0)
        out.push(`block ${b.key} is practised in the lab (${kind}) without an automatic check`);
      if (kind === "lab-run" && b.practice.checks.some((c) => c !== "io"))
        out.push(`block ${b.key}: a single run (lab-run) is checked by its output (io)`);
      if (kind === "lab-web" && b.practice.checks.some((c) => c !== "http" && c !== "io"))
        out.push(`block ${b.key}: a single web run (lab-web) is checked by its pages (http)`);
      checkable(lab, `block ${b.key}`, b.practice.checks, SESSION_PRACTICE.has(kind));
    }
  }
}

/** Each milestone with its check design, and git for the milestones' checkpoints. */
function milestoneProblems(lab: LabView, milestones: string[]): void {
  const { didactics, env, blocks, out } = lab;
  const designed = new Map(didactics.milestones.map((m) => [m.key, m]));
  for (const key of milestones) {
    const m = designed.get(key);
    if (!m) out.push(`milestone ${key} has no check design`);
    else if (env) {
      if (m.checks.length === 0) out.push(`milestone ${key} has no automatic check`);
      checkable(lab, `milestone ${key}`, m.checks, true);
    }
  }
  for (const key of designed.keys())
    if (!milestones.includes(key)) out.push(`the check design names the unknown milestone ${key}`);
  if (env && milestones.length && !blocks.has("git"))
    out.push("milestone checkpoints keep a commit and a tag: the environment needs the building block git");
}

/** What the lab can't do as designed: the environment, the blocks' checks and the milestones' (the lab's catalogue and test adapters, ADR 0183). */
export function labProblems(
  didactics: KitPlanDidactics,
  milestones: string[],
  labLanguage: string | null = null,
): string[] {
  const out: string[] = [];
  const env = didactics.environment;
  const base = env ? envBase(env.base) : undefined;
  const blocks = new Set(env?.blocks ?? []);
  const lab: LabView = { didactics, env, base, blocks, out };
  environmentProblems(lab, milestones, labLanguage);
  practiceProblems(lab);
  milestoneProblems(lab, milestones);
  out.push(...localProblems(didactics));
  return out;
}

/** The learner's own environment (ADR 0221): only with what neither lab can run, with its services, and unchecked by the lab. */
export function localProblems(didactics: KitPlanDidactics): string[] {
  const out: string[] = [];
  const local = didactics.localEnvironment ?? null;
  const practised = didactics.blocks.filter((b) => b.practice.kind === "local-lab");
  if (!local) {
    if (practised.length)
      out.push(
        `${practised.length} block(s) are practised in the learner's own environment (local-lab), but the design names none`,
      );
    return out;
  }
  if (!practised.length)
    out.push("the design names an own environment for the learner, but no block is practised in it");
  if (!local.labCannot.trim())
    out.push("the own environment must say what neither lab can run: it is only for what the lab can't do");
  if (!local.services.length) out.push("the own environment names no service");
  for (const x of local.services)
    if (!/:[\w.-]+$/.test(x.image))
      out.push(`the own environment's service ${x.name}: name its image with a tag (${x.image})`);
  if (!didactics.blocks.some((b) => b.key === local.setupBlock))
    out.push(`the own environment's setup block ${local.setupBlock} has no didactic design`);
  for (const b of practised)
    if (b.practice.checks.length)
      out.push(
        `block ${b.key} is practised in the learner's own environment: the lab doesn't check it, the task says what counts as done`,
      );
  return out;
}

/** The environment as people read it: "php-8.4 + mariadb + composer". */
export const environmentLabel = (env: { base: string; blocks: readonly string[] } | null | undefined) =>
  env ? [env.base, ...env.blocks].join(" + ") : null;

/** A design's structure as the rule checks read it, and the problems they found so far. */
interface StructureView {
  d: Partial<Design>;
  s: KitPlanStructure;
  objectives: Set<string>;
  competencies: Map<string, KitPlanStructure["competencies"][number]>;
  structural: string[];
  other: string[];
}

/** Modules, blocks and milestones: none twice, none empty, each with known objectives, competencies and module. */
function moduleProblems(v: StructureView): { moduleKeys: Set<string>; blockKeys: Set<string> } {
  const { d, s, objectives, competencies, structural, other } = v;
  const moduleKeys = new Set<string>();
  const blockKeys = new Set<string>();
  for (const m of s.modules) {
    if (moduleKeys.has(m.key)) structural.push(`module ${m.key} is given twice`);
    moduleKeys.add(m.key);
    if (m.blocks.length === 0) structural.push(`module ${m.key} has no blocks`);
    if (d.objectives)
      for (const o of m.objectives)
        if (!objectives.has(o)) other.push(`module ${m.key} names the unknown objective ${o}`);
    for (const b of m.blocks) {
      if (blockKeys.has(b.key)) structural.push(`block ${b.key} is given twice`);
      blockKeys.add(b.key);
      if (b.competencies.length === 0) structural.push(`block ${b.key} has no competency`);
      for (const c of b.competencies)
        if (!competencies.has(c.key)) structural.push(`block ${b.key} names the unknown competency ${c.key}`);
    }
  }
  for (const x of s.project.milestones) {
    for (const c of x.competencies)
      if (!competencies.has(c)) structural.push(`milestone ${x.key} names the unknown competency ${c}`);
    if (!moduleKeys.has(x.module)) other.push(`milestone ${x.key} belongs to the unknown module ${x.module}`);
  }
  return { moduleKeys, blockKeys };
}

/** Every objective served, every mandatory competency taught, nothing taught before what it needs. */
function coverageProblems(v: StructureView, graph: ReturnType<typeof graphProblem>): void {
  const { d, s, objectives, other } = v;
  if (d.objectives) {
    const served = new Set(s.competencies.map((c) => c.objective));
    for (const o of objectives) if (!served.has(o)) other.push(`learning objective ${o} is served by no competency`);
  }
  const taught = new Set(
    s.modules.flatMap((m) =>
      m.blocks.flatMap((b) => b.competencies.filter((c) => c.role === "teaches").map((c) => c.key)),
    ),
  );
  for (const c of s.competencies)
    if (c.mandatory && !taught.has(c.key)) other.push(`mandatory competency ${c.key} is taught by no block`);
  if (!graph) {
    const requires = new Map(s.competencies.map((c) => [c.key, c.requires]));
    const before = new Set<string>();
    for (const m of s.modules) {
      const blocks = m.blocks.map((b) => ({
        key: b.key,
        teaches: b.competencies.filter((c) => c.role === "teaches").map((c) => c.key),
      }));
      for (const gap of moduleOrderGaps(blocks, requires, before))
        other.push(`block ${gap.block} comes before ${gap.missing.join(", ")}, which it needs`);
      for (const b of blocks) for (const c of b.teaches) before.add(c);
    }
  }
}

/** The didactic design: every block designed, the lab, the learner's own environment set up before it is used. */
function didacticProblems(v: StructureView, blockKeys: Set<string>, labLanguage: string | null): void {
  const { d, s, other } = v;
  if (d.didactics) {
    const designed = new Set(d.didactics.blocks.map((b) => b.key));
    const missing = [...blockKeys].filter((b) => !designed.has(b));
    if (missing.length)
      other.push(`no didactic design for ${missing.length} block(s): ${missing.slice(0, 10).join(", ")}`);
    other.push(
      ...labProblems(
        d.didactics,
        s.project.milestones.map((x) => x.key),
        labLanguage,
      ),
    );
    const local = d.didactics.localEnvironment;
    if (local) {
      const order = s.modules.flatMap((m) => m.blocks.map((b) => b.key));
      const kinds = new Map(d.didactics.blocks.map((b) => [b.key, b.practice.kind]));
      const first = order.find((k) => kinds.get(k) === "local-lab" && k !== local.setupBlock);
      if (!order.includes(local.setupBlock))
        other.push(`the own environment's setup block ${local.setupBlock} is not in the structure`);
      else if (first && order.indexOf(first) < order.indexOf(local.setupBlock))
        other.push(`block ${first} uses the learner's own environment before ${local.setupBlock} sets it up`);
    }
  }
}

/**
 * What is wrong with a design by the rules, before any model looks at it. `structural` problems
 * keep it out of the kit; the others are for the critique and the revision.
 */
export function designProblems(
  d: Partial<Design>,
  hours: number,
  labLanguage: string | null = null,
): { structural: string[]; other: string[] } {
  const structural: string[] = [];
  const other: string[] = [];
  const s = d.structure;
  if (!s) return { structural, other };
  const objectives = new Set((d.objectives?.objectives ?? []).map((o) => o.key));
  const competencies = new Map(s.competencies.map((c) => [c.key, c]));
  const graph = graphProblem(s.competencies);
  if (graph) structural.push(graph);
  if (d.objectives)
    for (const c of s.competencies)
      if (!objectives.has(c.objective))
        other.push(`competency ${c.key} serves no learning objective (${c.objective} is unknown)`);

  const v: StructureView = { d, s, objectives, competencies, structural, other };
  const { blockKeys } = moduleProblems(v);
  coverageProblems(v, graph);

  const minutes = s.modules.reduce((n, m) => n + m.blocks.reduce((x, b) => x + b.minutes, 0), 0);
  if (minutes < hours * 60 * 0.8 || minutes > hours * 60 * 1.2)
    other.push(`the blocks add up to ${Math.round(minutes / 6) / 10} hours, the course aims at ${hours}`);
  didacticProblems(v, blockKeys, labLanguage);
  return { structural, other };
}
