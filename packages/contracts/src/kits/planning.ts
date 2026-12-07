/** Course planning (ADR 0185): the plan's stages, checks and summary. */
import { z } from "zod";
import { text } from "./common";
import { KitLevel, kitBlockRoles, kitLevels } from "./base";

// ── Course planning (ADR 0185) ──
// A course is designed before anything is written: goal and audience give the learning objectives
// and how they are proven; they give the structure; the structure gets its didactic design. Research
// and validation come later, when the blocks are written (the block factory).

export const StartKitPlanRequest = z.object({
  /** What the course leads to, e.g. "Dynamische Webanwendungen mit PHP und Datenbank sicher bauen". */
  goal: text(1000),
  /** Who it is for: prior knowledge, experience, what they want it for. */
  audience: text(2000),
  targetLevel: z.enum(kitLevels).default("advanced"),
  /** The learning time it aims at, exercises included. */
  hours: z.number().int().min(4).max(200).default(30),
  notes: z.string().trim().max(4000).default(""),
  /** Stop after every step for a person (default for plans). */
  stepwise: z.boolean().default(true),
  costCap: z.number().min(0).max(50).default(0),
});

/** Send the last step back with what to change; the job does it again with this. */
export const ReturnKitStepRequest = z.object({ feedback: text(4000) });

/** Levels of a learning objective (Bloom, revised). */
export const kitObjectiveLevels = ["remember", "understand", "apply", "analyse", "evaluate", "create"] as const;
/**
 * How a block is practised: nothing, questions, a written answer, the light lab (one run: program
 * output or pages), the container lab (a session with services), a project step, or the learner's
 * own environment (local-lab: a Docker Compose setup on their computer, only where neither lab can).
 */
export const kitPracticeKinds = [
  "none",
  "quiz",
  "written",
  "lab-run",
  "lab-web",
  "lab-session",
  "project-step",
  "local-lab",
] as const;
/**
 * How an exercise's result is checked automatically, by the lab's test adapters (ADR 0183): io = the
 * program's output for an input, http = page requests, unit = the environment's test framework
 * (PHPUnit, pytest …), static = files and patterns (php -l), e2e = browser steps against the
 * preview (not yet offered).
 */
export const kitPracticeChecks = ["io", "http", "unit", "static", "e2e"] as const;
export type KitPracticeCheck = (typeof kitPracticeChecks)[number];
export const kitDiagramKinds = [
  "flow",
  "sequence",
  "architecture",
  "state",
  "data-model",
  "mindmap",
  "comparison",
  "other",
] as const;

/**
 * Step 0: what is asked, understood. Not the request repeated: the subject in its context (for a
 * paragraph of a law: what it means, why it exists, how it connects to the rest of the law, whom it
 * affects and what it changes in practice), the learner's real situation, what they must be able to
 * do, and where the topic ends. Open questions go back to whoever asked.
 */
export const KitPlanUnderstanding = z.object({
  subject: z.string().describe("What the course is about, in one paragraph"),
  context: z.string().describe("Where it belongs: the field, the law or standard around it, what it connects to"),
  meaning: z.string().describe("What it means and why it exists, in substance"),
  practice: z
    .string()
    .describe(
      "What it changes in practice: who is affected, typical situations, duties, mistakes and their consequences",
    ),
  learner: z.string().describe("The learner's situation: prior knowledge, role, what they need it for"),
  mustBeAbleTo: z.array(z.string()).describe("What the learner must be able to do in their work, observably"),
  boundaries: z.string().describe("Where the topic ends: what belongs to it and what doesn't"),
  openQuestions: z.array(z.string()).describe("What is unclear and should be asked of whoever requested the course"),
});
export type KitPlanUnderstanding = z.infer<typeof KitPlanUnderstanding>;

/** Step 1: what the learner can do at the end, and how it is proven. */
export const KitPlanObjectives = z.object({
  title: z.string(),
  summary: z.string().describe("The course description: what it is, for whom, what one can do after it"),
  audience: z.string().describe("The learner: prior knowledge, experience, aim"),
  prerequisites: z.array(z.string()),
  objectives: z.array(
    z.object({
      key: z.string(),
      statement: z.string().describe("Observable: 'Die Lernenden können …', one action each"),
      level: z.enum(kitObjectiveLevels),
      assessedBy: z.string().describe("How the final assessment proves it"),
    }),
  ),
  assessment: z.object({
    final: z.enum(["exam", "project", "both"]),
    description: z.string().describe("The final assessment: its parts, tasks and what counts as passed"),
    passMark: z.string(),
    alongTheWay: z.string().describe("Checks during the course: knowledge checks, module tasks"),
  }),
});
export type KitPlanObjectives = z.infer<typeof KitPlanObjectives>;

/** Step 2: modules, blocks, headings and contents, the competency graph and the project. */
export const KitPlanStructure = z.object({
  competencies: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      observable: z.string(),
      level: z.enum(kitLevels),
      mandatory: z.boolean(),
      evidence: z.string(),
      requires: z.array(z.string()),
      objective: z.string().describe("The key of the learning objective it serves"),
    }),
  ),
  modules: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      goal: z.string(),
      objectives: z.array(z.string()),
      finalTask: z.object({ title: z.string(), task: z.string() }),
      blocks: z.array(
        z.object({
          key: z.string(),
          title: z.string(),
          minutes: z.number().int(),
          competencies: z.array(z.object({ key: z.string(), role: z.enum(kitBlockRoles) })),
          outline: z
            .array(z.string())
            .describe("The headings and points it covers, in order, deep enough for an author to write it"),
        }),
      ),
    }),
  ),
  project: z.object({
    key: z.string(),
    title: z.string(),
    summary: z.string(),
    spec: z.string().describe("What the finished project does, testable"),
    milestones: z.array(
      z.object({
        key: z.string(),
        title: z.string(),
        goal: z.string(),
        module: z.string(),
        competencies: z.array(z.string()),
      }),
    ),
  }),
  rationale: z.string().describe("Why this structure: order, depth, what was left out and why"),
});
export type KitPlanStructure = z.infer<typeof KitPlanStructure>;

/** Step 3: how each block and module is taught, practised and checked, and what its author must research. */
export const KitPlanDidactics = z.object({
  blocks: z.array(
    z.object({
      key: z.string(),
      approach: z
        .string()
        .describe("How it is taught: worked example, explanation then practice, discovery, case, comparison …"),
      practice: z.object({
        kind: z.enum(kitPracticeKinds),
        task: z.string().describe("What the learner does and what counts as done"),
        checks: z
          .array(z.enum(kitPracticeChecks))
          .describe("How the lab checks it automatically; empty when the quiz or a person checks it"),
      }),
      quizQuestions: z.number().int().describe("Knowledge-check questions in the block (0 when none)"),
      diagrams: z.array(z.object({ kind: z.enum(kitDiagramKinds), purpose: z.string() })),
      images: z.array(z.string()).describe("Pictures or screenshots it needs, and why"),
      video: z.boolean().describe("Whether an explanatory video (script, slides, voice) pays off here"),
      research: z
        .array(z.string())
        .describe(
          "What the author must look up and verify when writing: current versions, security advisories, changed behaviour",
        ),
    }),
  ),
  modules: z.array(
    z.object({
      key: z.string(),
      quiz: z.number().int().describe("Questions of the module's closing check"),
      assessment: z.string(),
    }),
  ),
  finalExam: z.object({ questions: z.number().int(), practical: z.string(), minutes: z.number().int() }),
  environment: z
    .object({
      base: z.string().describe("The lab catalogue's base key, e.g. php-8.4"),
      blocks: z.array(z.string()).describe("Building blocks by key, e.g. mariadb, composer, phpunit, git"),
      why: z.string().describe("Why these: what the course and its project need"),
    })
    .nullable()
    .describe("The lab environment the course's exercises and project run in; null for a course without code"),
  localEnvironment: z
    .object({
      labCannot: z
        .string()
        .describe(
          "What the course needs that neither lab can run, concretely (an operating system, a cluster, a product, hardware access …)",
        ),
      services: z.array(
        z.object({
          name: z.string(),
          image: z.string().describe("The Docker image with its tag, e.g. mcr.microsoft.com/mssql/server:2022-latest"),
          purpose: z.string(),
        }),
      ),
      requirements: z.string().describe("What the learner's computer needs: Docker, memory, disk, operating system"),
      setupBlock: z.string().describe("The key of the block that sets it up, before its first use"),
    })
    .nullable()
    .describe(
      "The learner's own environment (practice local-lab): a Docker Compose setup they run on their computer, offline once the images are pulled. Only where neither lab can run what the course needs; null otherwise",
    ),
  milestones: z
    .array(
      z.object({
        key: z.string(),
        checks: z.array(z.enum(kitPracticeChecks)),
        keepsData: z.boolean().describe("Whether its checkpoint must keep the database's state"),
      }),
    )
    .describe(
      "How each project milestone is checked; finishing one runs its tests and keeps commit, tag and data as a checkpoint",
    ),
  rationale: z
    .string()
    .describe("The didactic choices: variety, load, where the lab pays off and where a light run is enough"),
});
export type KitPlanDidactics = z.infer<typeof KitPlanDidactics>;

/** The whole design, as the kit keeps it on the topic. */
export interface KitPlanSummary {
  goal: string;
  audience: string;
  targetLevel: KitLevel;
  hours: number;
  understanding: KitPlanUnderstanding;
  objectives: KitPlanObjectives;
  structure: KitPlanStructure;
  didactics: KitPlanDidactics;
  plannedAt: string;
  jobId: string;
}
