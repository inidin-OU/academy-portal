/** Blocks and their versions, module and project templates, compositions, and the project path (ADR 0196). */
import { z } from "zod";
import { LAB_HTTP_MAX_REQUESTS, LabHttpRequest } from "../collab";
import { LabFiles } from "../labs";
import { text } from "./common";
import {
  KitAuthor,
  KitKey,
  KitRuntime,
  kitBlockRoles,
  kitClaimKinds,
  kitLanguages,
  kitParts,
  kitVariants,
} from "./base";

// ── Blocks and their versions ──

export const SaveKitBlockRequest = z.object({
  title: text(160),
  competencies: z
    .array(z.object({ key: KitKey, role: z.enum(kitBlockRoles).default("teaches") }))
    .min(1)
    .max(12),
  /** Time the block aims at, in minutes. */
  minutes: z.number().int().min(3).max(60).default(10),
  /** What it covers and how it is practised (from the plan); the factory writes from it. */
  brief: z.string().trim().max(8000).default(""),
});

/** A request to the project's web server (PHP), or a program's input. */
const KitRun = {
  stdin: z.string().max(10_000).optional(),
  http: z.array(LabHttpRequest).min(1).max(LAB_HTTP_MAX_REQUESTS).optional(),
};

export const KitExample = z.object({
  key: KitKey,
  title: text(160),
  files: LabFiles,
  ...KitRun,
  /** The output shown in the text (the program's, or the last page's), which the run must give. */
  expected: z.string().max(20_000).optional(),
  /** The runtime it needs at least, e.g. 8.1. */
  runtimeFrom: KitRuntime.optional(),
});

/**
 * How a lab session checks a test (ADR 0190); without it: http when requests are given, else io. workplace: the
 * workplace lab's scenario checks (ADR 0554); `expect.passed` names checks that must pass, `expect.minPassed` how many.
 */
export const kitTestAdapters = ["io", "http", "unit", "static", "e2e", "workplace"] as const;
export type KitTestAdapter = (typeof kitTestAdapters)[number];

/** A file a static test looks at: it is there, holds or lacks these texts, and passes its language's syntax check. */
export const KitTestFile = z.object({
  path: z.string().trim().min(1).max(200),
  contains: z.array(z.string().min(1).max(2000)).max(20).default([]),
  excludes: z.array(z.string().min(1).max(2000)).max(20).default([]),
  lint: z.boolean().default(false),
});

/**
 * An automatic check: what the program prints (or the last page holds) must contain these, and the
 * page answer with this status. In a lab session (ADR 0190) also the project's unit tests (named
 * tests passing, or at least so many) and static checks of its files.
 */
export const KitTest = z.object({
  key: KitKey,
  title: text(200),
  ...KitRun,
  adapter: z.enum(kitTestAdapters).optional(),
  files: z.array(KitTestFile).max(20).optional(),
  expect: z.object({
    contains: z.array(z.string().min(1).max(2000)).max(20).default([]),
    excludes: z.array(z.string().min(1).max(2000)).max(20).default([]),
    status: z.number().int().min(100).max(599).optional(),
    /** unit: these tests (by name, or class::name) pass; workplace: these scenario checks (by key). */
    passed: z.array(z.string().min(1).max(300)).max(100).optional(),
    /** unit and workplace: at least this many pass. */
    minPassed: z.number().int().min(1).max(10_000).optional(),
  }),
});
export type KitTest = z.infer<typeof KitTest>;

export const KitExercise = z.object({
  key: KitKey,
  title: text(160),
  task: text(4000),
  starter: LabFiles.default({}),
  solution: LabFiles,
  /** Empty for a topic without code (a task with a model answer); in a code topic the run check asks for at least one. */
  tests: z.array(KitTest).max(20).default([]),
});

export const KitQuestion = z.object({
  key: KitKey,
  kind: z.enum(["choice", "scenario"]),
  prompt: text(2000),
  options: z.array(text(500)).min(2).max(6),
  /** Indexes of the right options. */
  correct: z.array(z.number().int().min(0).max(5)).min(1).max(6),
  why: text(2000),
});

export const KitClaim = z.object({
  key: KitKey,
  sentence: text(600),
  kind: z.enum(kitClaimKinds),
  /** The page of the official documentation it rests on. */
  sourceUrl: z.url().max(2000).optional(),
  /** The knowledge base's claim it was checked as (ADR 0173). */
  claimId: z.uuid().optional(),
  /** The check list's unit it belongs to (ADR 0505). */
  unit: KitKey.optional(),
});

export const KitSource = z.object({
  url: z.url().max(2000),
  title: text(300),
  /** E.g. "CC BY 3.0"; for MDN text and code differ. */
  license: text(80),
  /** `understood`: read to understand, written in the platform's own words (ADR 0244); the others are older versions' takings. */
  use: z.enum(["text", "code", "both", "understood"]),
});

/** A block's fixed anatomy. */
export const KitBlockBody = z.object({
  objectives: z.array(text(300)).min(1).max(10),
  /** The long explanation: the concept, why, how it differs, an analogy (Markdown). */
  explanation: text(60_000),
  examples: z.array(KitExample).max(20).default([]),
  exercises: z.array(KitExercise).max(20).default([]),
  /** Common mistakes, with the real error message where there is one. */
  mistakes: z
    .array(z.object({ title: text(200), symptom: text(2000), fix: text(2000) }))
    .max(20)
    .default([]),
  questions: z.array(KitQuestion).max(40).default([]),
  flashcards: z
    .array(z.object({ front: text(500), back: text(1000) }))
    .max(60)
    .default([]),
  claims: z.array(KitClaim).max(60).default([]),
  sources: z.array(KitSource).max(30).default([]),
  script: z.object({ text: text(20_000), minutes: z.number().int().min(1).max(60) }).optional(),
});
export type KitBlockBody = z.infer<typeof KitBlockBody>;

export const CreateKitVersionRequest = z.object({
  variant: z.enum(kitVariants).default("base"),
  /** A variant's base version (required for variants, not for a base version). */
  basedOn: z.uuid().optional(),
  /** Default: the topic's language for a base version, the base's for a variant. */
  language: z.enum(kitLanguages).optional(),
  /** Default: the topic's current runtime (a variant keeps its base's). */
  runtimeVersion: KitRuntime.nullable().optional(),
  author: KitAuthor.nullable().default(null),
  body: KitBlockBody,
});

export const UpdateKitVersionRequest = z.object({ author: KitAuthor.nullable().optional(), body: KitBlockBody });
export const BlockKitVersionRequest = z.object({ reason: text(1000) });
/** Approving a version (ADR 0406): a person who takes one thinner than the approved version says why. */
export const ApproveKitVersionRequest = z.object({ acceptThinner: text(1000).optional() });

// ── Module templates ──

export const SaveKitModuleRequest = z.object({
  title: text(160),
  goal: text(600),
  /** The blocks in their order. */
  blocks: z.array(KitKey).min(1).max(30),
  finalTask: z.object({ title: text(200), task: text(4000), tests: z.array(KitTest).max(20).default([]) }),
  position: z.number().int().min(0).max(1000).default(0),
});

// ── Project templates ──

/**
 * A project lesson (ADR 0196): what the milestone builds and why, the concepts it brings in with the
 * kit's blocks that teach them, the steps, the learner's task and hints, and the files the milestone
 * writes (whole files) or deletes. The project after lessons 1…n is milestone n's reference state.
 */
export const KitProjectLesson = z.object({
  why: z.string().describe("What we build now and why, for this person's project"),
  concepts: z
    .array(z.object({ block: z.string(), depth: z.enum(["short", "full"]), note: z.string() }))
    .describe("The concepts it brings in, by the kit's block that teaches each"),
  steps: z.array(
    z.object({
      title: z.string(),
      text: z.string().describe("Markdown: what to do and why, with the code of this project"),
    }),
  ),
  task: z.string().describe("What the learner does themself, and how they know it works"),
  hints: z.array(z.string()),
  changes: z
    .record(z.string(), z.string())
    .describe("Files this milestone writes, whole, by path (e.g. public/index.php)"),
  deletes: z.array(z.string()).describe("Files this milestone removes"),
});
export type KitProjectLesson = z.infer<typeof KitProjectLesson>;

export const KitMilestoneInput = z.object({
  key: KitKey,
  title: text(200),
  goal: text(2000),
  /** The competencies it brings in. */
  competencies: z.array(KitKey).max(20).default([]),
  /** Acceptance tests from the spec. */
  tests: z.array(KitTest).max(30).default([]),
  /** The project lesson (ADR 0196). */
  lesson: KitProjectLesson.optional(),
});

export const SaveKitProjectRequest = z.object({
  title: text(200),
  summary: text(2000),
  /** What the finished project does, checked before any test is written from it. */
  spec: text(30_000),
  milestones: z.array(KitMilestoneInput).min(1).max(30),
  /** Who wrote the project's code and who wrote its tests: different providers. */
  authors: z.object({ code: KitAuthor.optional(), tests: KitAuthor.optional() }).default({}),
  /** The path it was planned on (ADR 0196); left out, it stays as it is. */
  path: z.lazy(() => KitProjectPath).optional(),
});

// ── Compositions ──

export const ComposeKitCourseRequest = z.object({
  items: z
    .array(
      z.union([
        z.object({
          part: z.enum(kitParts),
          block: KitKey,
          variant: z.enum(kitVariants).optional(),
          language: z.enum(kitLanguages).optional(),
        }),
        z.object({
          part: z.enum(kitParts),
          module: KitKey,
          variant: z.enum(kitVariants).optional(),
          language: z.enum(kitLanguages).optional(),
        }),
        z.object({ part: z.literal("project"), milestone: KitKey }),
      ]),
    )
    .min(1)
    .max(200),
  /** The course's language (ADR 0248): blocks default to their translations in it, the milestones' texts are pinned translated. The topic's own when left out. */
  language: z.enum(kitLanguages).optional(),
  /** When the topic isn't translated into `language` yet: a translation job first, which composes the course at its end. */
  translate: z.boolean().default(false),
  /** The translation job's cap in euros. */
  costCap: z.number().min(0).max(50).default(0),
});

// ── The project path (ADR 0196) ──

/** A person's project, as the content team (later the KI-Lernbegleiter) takes it in. */
export const StartKitPathRequest = z.object({
  /** The project template it becomes, e.g. rezeptbuch. */
  projectKey: KitKey,
  /** What the person wants to build. */
  idea: text(2000),
  /** What it should do for them: portfolio, work, a hobby. */
  goal: text(1000),
  /** Who they are: prior knowledge, time, how they like to learn. */
  learner: text(2000),
  /** Learning hours of the project part. */
  hours: z.number().int().min(2).max(200).default(20),
  notes: z.string().trim().max(4000).default(""),
  stepwise: z.boolean().default(true),
  costCap: z.number().min(0).max(50).default(0),
});
export type StartKitPathRequest = z.input<typeof StartKitPathRequest>;

/** Step 1: the project understood: what runs at the end, what it is for, whether it fits. */
export const KitPathBrief = z.object({
  title: z.string(),
  summary: z.string(),
  runsAtEnd: z.string().describe("What works when the project is done, concretely"),
  forThePerson: z.string().describe("What it is for the person"),
  fits: z.boolean().describe("Whether it fits the level, the hours and the lab environment as asked"),
  adjustments: z.array(z.string()).describe("What was changed so it fits, and why"),
  alternatives: z.array(z.string()),
  openQuestions: z.array(z.string()),
});
export type KitPathBrief = z.infer<typeof KitPathBrief>;
/** Step 2: what the finished project does, testable. */
export const KitPathSpec = z.object({
  spec: z.string().describe("Markdown: what the finished project does"),
  features: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      acceptance: z.string().describe("How one sees it works: requests, pages, data"),
    }),
  ),
  layout: z
    .string()
    .describe("Files and entry points every lesson keeps to, e.g. public/index.php, src/, data/app.sqlite"),
  data: z.string().describe("The data it keeps and where"),
});
export type KitPathSpec = z.infer<typeof KitPathSpec>;
/** Step 3: the milestones laid on the topic's competency graph. */
export const KitPathPlan = z.object({
  basics: z.array(z.string()).describe("Blocks of the kit the person works through before the project, in order"),
  milestones: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      goal: z.string().describe("What works after it, testable"),
      competencies: z.array(z.string()).describe("Competencies it brings in, by key"),
      blocks: z.array(z.string()).describe("The kit's blocks that teach them, by key"),
    }),
  ),
  electives: z.array(z.string()).describe("Blocks of the topic the project doesn't need, offered as electives"),
  rationale: z.string(),
});
export type KitPathPlan = z.infer<typeof KitPathPlan>;
/** Step 5: acceptance tests per milestone. */
export const KitPathTests = z.object({ milestones: z.array(z.object({ key: z.string(), tests: z.array(KitTest) })) });

/** The path a project template was planned on. */
export const KitProjectPath = z.object({
  brief: KitPathBrief,
  layout: z.string(),
  basics: z.array(z.string()),
  electives: z.array(z.string()),
  learner: z.string(),
  rationale: z.string(),
});
export type KitProjectPath = z.infer<typeof KitProjectPath>;
