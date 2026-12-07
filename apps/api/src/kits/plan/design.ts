/** The plan's state and shapes: stages, the design, its issues and verdicts, and how a design is tidied. */
import { z } from "zod";
import {
  KitPlanDidactics,
  KitPlanObjectives,
  KitPlanStructure,
  KitPlanUnderstanding,
  type KitLevel,
  type KitPlanCheck,
  type KitPlanCheckEvent,
} from "@academy/contracts";
import type { JobRow } from "../factory.js";
import { sourceRule } from "../paths.js";
import { type ResearchAnswer } from "../research.js";

export type PlanStage = "understand" | "objectives" | "structure" | "didactics" | "critique" | "revise" | "apply";

export interface PlanState {
  brief?: { goal: string; audience: string; targetLevel: KitLevel; hours: number };
  understanding?: KitPlanUnderstanding;
  objectives?: KitPlanObjectives;
  structure?: KitPlanStructure;
  didactics?: KitPlanDidactics;
  /** The design's checks in the order it is checked, with what each found (ADR 0224). */
  checks?: KitPlanCheck[];
  /** Each check's history by its key, kept when the check starts over (ADR 0226). */
  checkLog?: Record<string, KitPlanCheckEvent[]>;
  /** A stage that makes its piece anew: after a check's finding, or planned anew from there by a person (`fresh`). */
  redo?: { stage: PlanStage; fresh?: boolean };
  /** The modules the revision works through, one per run, and a person's words for them. */
  reviseQueue?: string[];
  reviseFeedback?: string;
  /** What the checks looked up: on the subject (what is asked, the goal) and on the field (the rest). */
  checkResearch?: { subject?: Looked; field?: Looked };
  /** What each step's research found, shown when the step is done. */
  shown?: Partial<Record<PlanStage, ReturnType<typeof shownResearch>>>;
  /** Set when a check has run out of revisions: the job stops for a person even outside step mode (ADR 0221). */
  decide?: boolean;
  /** The planner's provider: the checks come from another. */
  planner?: string;
}

export type Looked = { text: string; shown: ReturnType<typeof shownResearch> };

/** How often a check sends its stage back before a person decides (ADR 0221, per check since ADR 0224). */
export const MAX_REVISIONS = 3;
/** The design's stages in order; what a stage makes anew drops what the later ones made. */
export const STAGE_ORDER: PlanStage[] = [
  "understand",
  "objectives",
  "structure",
  "didactics",
  "critique",
  "revise",
  "apply",
];

export const DESIGNER = [
  "You are a senior instructional designer planning a professional, paid course that must stand beside the best courses on the market: deep, complex, building up step by step, and current.",
  "Work by backward design and constructive alignment: the learning objectives decide the final assessment; objectives and assessment decide the content; every block serves objectives, and every objective is practised and proven.",
  "Plan at training level, not a list of bullet points: real depth per topic, increasing difficulty, repetition where it is needed, a project that grows through the course, and the current state of the field (newest versions, security practice). Where the field changes fast (versions, security advisories), plan for it: name what the authors must research when they write.",
].join("\n\n");
/** The designer, with what it is told about sources by the topic's work path (ADR 0244, 0245). */
export const designer = (job: JobRow) => `${DESIGNER}\n\n${sourceRule(job.workPath)}`;

export const Issue = z.object({
  severity: z.enum(["high", "low"]),
  where: z.string().describe("The part it concerns: a block's, module's or milestone's key, or the part's name"),
  problem: z.string(),
  fix: z.string().describe("What to change, concretely"),
});
export type Issue = z.infer<typeof Issue>;
/** A check's verdict (ADR 0224): what is open now, and which of its earlier findings are fixed. */
export const Verdict = z.object({
  score: z.number().int().describe("0 to 100: how close this comes to a professional course's"),
  summary: z.string(),
  strengths: z.array(z.string()).describe("What is good and must stay"),
  fixed: z.array(z.string()).describe("Your earlier findings that are fixed now, in short; empty on a first check"),
  issues: z.array(Issue).describe("Everything open now: earlier findings not fixed, and what is new"),
});

export const StructureModule = KitPlanStructure.shape.modules.element;
export const DidacticBlock = KitPlanDidactics.shape.blocks.element;
/** A module's revision: the whole module, its blocks' didactic design and its closing check. */
export const ModuleRevision = z.object({
  module: StructureModule.describe("The whole module: keep a block's key when it stays, a new key for a new block"),
  didactics: z.array(DidacticBlock).describe("The didactic design of every block of the module"),
  assessment: KitPlanDidactics.shape.modules.element,
  competencies: KitPlanStructure.shape.competencies.describe(
    "Competencies the module needs that the course's graph lacks; empty when it has them all",
  ),
});
export type ModuleRevision = z.infer<typeof ModuleRevision>;
export const Design = z.object({
  objectives: KitPlanObjectives,
  structure: KitPlanStructure,
  didactics: KitPlanDidactics,
});
/** The first step's result: what is asked, understood. */
export const Understood = KitPlanUnderstanding;
export type Design = z.infer<typeof Design>;

export const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "item";

/** Makes every key usable and every reference follow it, so the rules and the kit can take the design. */
export function normaliseDesign(d: Design): Design {
  const k = (s: string) => slug(s);
  return {
    objectives: { ...d.objectives, objectives: d.objectives.objectives.map((o) => ({ ...o, key: k(o.key) })) },
    structure: {
      ...d.structure,
      competencies: d.structure.competencies.map((c) => ({
        ...c,
        key: k(c.key),
        requires: c.requires.map(k),
        objective: k(c.objective),
      })),
      modules: d.structure.modules.map((m) => ({
        ...m,
        key: k(m.key),
        objectives: m.objectives.map(k),
        blocks: m.blocks.map((b) => ({
          ...b,
          key: k(b.key),
          competencies: b.competencies.map((c) => ({ ...c, key: k(c.key) })),
        })),
      })),
      project: {
        ...d.structure.project,
        key: k(d.structure.project.key),
        milestones: d.structure.project.milestones.map((x) => ({
          ...x,
          key: k(x.key),
          module: k(x.module),
          competencies: x.competencies.map(k),
        })),
      },
    },
    didactics: {
      ...d.didactics,
      blocks: d.didactics.blocks.map((b) => ({ ...b, key: k(b.key) })),
      modules: d.didactics.modules.map((m) => ({ ...m, key: k(m.key) })),
      milestones: d.didactics.milestones.map((x) => ({ ...x, key: k(x.key) })),
      environment: d.didactics.environment
        ? {
            ...d.didactics.environment,
            base: d.didactics.environment.base.trim().toLowerCase(),
            blocks: d.didactics.environment.blocks.map((b) => b.trim().toLowerCase()),
          }
        : null,
      // Designs from before ADR 0221 have no own environment.
      localEnvironment: d.didactics.localEnvironment
        ? { ...d.didactics.localEnvironment, setupBlock: k(d.didactics.localEnvironment.setupBlock) }
        : null,
    },
  };
}

/** What the person sees of the research at a step: questions, answers, sources. */
export const shownResearch = (answers: ResearchAnswer[]) =>
  answers.map((a) => ({ question: a.question, answer: a.answer, sources: a.sources.map((s) => s.url) }));
