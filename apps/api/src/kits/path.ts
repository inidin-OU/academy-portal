/**
 * The project path (ADR 0196). A person's project on a topic kit: the project understood, a
 * testable specification, milestones laid on the kit's competency graph, a project lesson per
 * milestone with the files it writes, and acceptance tests from the specification by another
 * provider than the lessons' author. It ends as a project template of the kit, whose milestones'
 * reference states the lab's play-through runs check (ADR 0192).
 */
import { z } from "zod";
import {
  KitPathBrief,
  KitPathPlan,
  KitPathSpec,
  KitProjectLesson,
  KitTest,
  LabFiles,
  type KitAuthor,
  type KitTopicView,
  languageName,
} from "@academy/contracts";
import { HttpError } from "../errors.js";
import type { JobRow, JobTools, Stage } from "./factory.js";
import { platformOffers } from "./offers.js";
import { adapterProblems, environmentLabel } from "./planner.js";
import { pathProblems, referenceStates } from "./rules.js";
import { saveProject, topicView } from "./store.js";
import { sourceRule } from "./paths.js";

/** The steps of a project path, in order. */
export type PathStage = "brief" | "spec" | "milestones" | "lessons" | "tests" | "apply";

/** What a path job keeps between its steps. */
export interface PathState {
  path?: { projectKey: string; idea: string; goal: string; learner: string; hours: number; notes: string };
  pathBrief?: z.infer<typeof KitPathBrief>;
  pathSpec?: z.infer<typeof KitPathSpec>;
  pathPlan?: z.infer<typeof KitPathPlan>;
  lessons?: Record<string, KitProjectLesson>;
  /** What a person said when sending the lessons back: every lesson is written again with it. */
  lessonsFeedback?: string;
  pathTests?: Record<string, KitTest[]>;
  pathAuthors?: { code?: KitAuthor; tests?: KitAuthor };
  pathRetries?: number;
}

const MAX_RETRIES = 2;

const DESIGNER = [
  "You are a senior instructional designer and an experienced developer, planning the project part of a professional, paid course: the person builds their own project step by step, and each step brings in the concepts it needs.",
  "The topic's shared, verified blocks teach the concepts; you plan only what is new for this person: their project, its milestones, the project lessons that build it, and its acceptance tests.",
  "A project fits when it can be built in the lab environment as offered, at the person's level, in the hours given, and when it reaches the course's competencies, not only what the idea happens to need.",
].join("\n\n");
/** The designer, with what it is told about sources by the topic's work path (ADR 0244, 0245). */
const designer = (job: JobRow) => `${DESIGNER}\n\n${sourceRule(job.workPath)}`;

const slug = (s: string, max = 40) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max) || "item";

/** Tests as a model writes them: free keys and titles, normalised and checked against KitTest afterwards. */
const LooseTests = z.object({
  milestones: z.array(
    z.object({ key: z.string(), tests: z.array(KitTest.extend({ key: z.string(), title: z.string() })) }),
  ),
});

/** Where the project's code runs: the topic's environment, else the one its design chose. */
const environmentOf = (topic: KitTopicView) =>
  topic.labEnvironment
    ? { base: topic.labEnvironment.base, blocks: topic.labEnvironment.blocks }
    : (topic.plan?.didactics.environment ?? null);

function head(topic: KitTopicView, p: NonNullable<PathState["path"]>): string {
  const env = environmentOf(topic);
  return [
    `Topic: ${topic.title}${topic.runtimeVersion ? ` (version ${topic.runtimeVersion})` : ""}${topic.labLanguage ? `, practised in ${topic.labLanguage}` : ""}.`,
    `Lab environment: ${env ? environmentLabel(env) : "none: only single runs of small programs"}.`,
    `Course language: ${languageName(topic.language)}; write every text in it (code, file names and keys in English).`,
    topic.plan ? `The course's goal: ${topic.plan.goal}. Its audience: ${topic.plan.audience}.` : "",
    "",
    "The person's project:",
    `- Idea: ${p.idea}`,
    `- What it should do for them: ${p.goal}`,
    `- The person: ${p.learner}`,
    `- Hours for the project part: ${p.hours}`,
    p.notes ? `- Notes: ${p.notes}` : "",
    "",
    `What the platform's lab offers:\n- ${platformOffers()}`,
  ]
    .filter((l) => l !== "")
    .join("\n");
}

/** What a person said when sending the step back, for the step that runs again. */
const said = (feedback: string | undefined, what: string) =>
  feedback
    ? `\n\nA person reviewed the ${what} and sent it back with: ${feedback}\nDo exactly that, and keep what they didn't ask to change.`
    : "";

/** The lab's adapter a test runs with: as given, else http when it makes requests, else io. */
const adapterOf = (t: KitTest) => t.adapter ?? (t.http ? "http" : "io");

/** What is wrong with the tests: milestones without a test, checks the environment can't run, static tests without files, unknown milestones. */
export function pathTestProblems(
  milestones: readonly string[],
  tests: Record<string, KitTest[]>,
  env: { base: string; blocks: readonly string[] } | null,
): string[] {
  const out: string[] = [];
  for (const key of milestones) {
    const own = tests[key] ?? [];
    if (own.length === 0) out.push(`milestone ${key} has no acceptance test`);
    out.push(...adapterProblems(`milestone ${key}`, own.map(adapterOf), env));
    for (const t of own)
      if (adapterOf(t) === "static" && !t.files?.length)
        out.push(`milestone ${key}: the static test ${t.key} names no file`);
  }
  for (const key of Object.keys(tests))
    if (!milestones.includes(key)) out.push(`tests for the unknown milestone ${key}`);
  return out;
}

/** One step of a path job: the stage done, and the next stage, or null when the template is saved. */
export async function pathStep(t: JobTools, job: JobRow): Promise<Stage | null> {
  const stage = (job.stage ?? "brief") as PathStage;
  const st = job.state;
  const p = st.path;
  if (!p) throw new HttpError(409, "kit_path_without_brief", "the path has no project idea");
  const topic = await topicView(t.sql, job.topicId);
  const run: PathRun = { t, job, st, p, topic, top: head(topic, p) };
  switch (stage) {
    case "brief":
      return briefStep(run);
    case "spec":
      return specStep(run);
    case "milestones":
      return milestonesStep(run);
    case "lessons":
      return lessonsStep(run);
    case "tests":
      return testsStep(run);
    case "apply":
      return applyStep(run);
  }
}

/** What every step of a path job works with: the job's state and path, the topic and its head for the prompts. */
interface PathRun {
  t: JobTools;
  job: JobRow;
  st: JobRow["state"];
  p: NonNullable<PathState["path"]>;
  topic: KitTopicView;
  top: string;
}

/** The brief: what the project is, and whether it fits the person. */
async function briefStep({ t, job, st, top }: PathRun): Promise<Stage | null> {
  const out = await t.ask(job, "plan", null, {
    system: `${designer(job)}\n\nStep 1: understand the project. What runs when it is done, concretely; what it is for the person; whether it fits their level, the hours and the lab environment as offered. Where it doesn't fit, adjust it and say why, or offer alternatives. Name what should be asked of the person.`,
    prompt: `${top}${st.pathBrief && st.feedback ? `\n\nYour earlier brief:\n${JSON.stringify(st.pathBrief)}` : ""}${said(st.feedback, "project brief")}`,
    schema: KitPathBrief,
  });
  st.pathBrief = out.value;
  st.output = { brief: out.value };
  await t.note(
    job,
    "brief",
    `project understood (${out.provider} ${out.model})${out.value.fits ? "" : "; adjusted to fit"}`,
  );
  return "spec";
}

/** The specification: what the finished project does, in terms a test can check. */
async function specStep({ t, job, st, top }: PathRun): Promise<Stage | null> {
  const out = await t.ask(job, "plan", null, {
    system: `${designer(job)}\n\nStep 2: the specification. What the finished project does, in terms a test can check: its features with acceptance criteria (requests, pages, data), the file layout and entry points every lesson keeps to (for a web project in PHP: public/index.php as the entry), and the data it keeps.`,
    prompt: `${top}\n\nThe project brief:\n${JSON.stringify(st.pathBrief)}${st.pathSpec && st.feedback ? `\n\nYour earlier specification:\n${JSON.stringify(st.pathSpec)}` : ""}${said(st.feedback, "specification")}`,
    schema: KitPathSpec,
  });
  st.pathSpec = out.value;
  st.output = { spec: out.value };
  await t.note(job, "spec", `${out.value.features.length} feature(s) specified`);
  return "milestones";
}

/** The milestones on the competency graph; asked again while they name unknown keys. */
async function milestonesStep({ t, job, st, topic, top }: PathRun): Promise<Stage | null> {
  const graph = topic.competencyList.map((c) => ({
    key: c.key,
    title: c.title,
    requires: c.requires,
    mandatory: c.mandatory,
  }));
  const blocks = topic.blockList.map((b) => ({
    key: b.key,
    title: b.title,
    minutes: b.minutes,
    teaches: b.competencies.filter((c) => c.role === "teaches").map((c) => c.key),
  }));
  const modules = topic.modules.map((m) => ({ key: m.key, title: m.title, blocks: m.blocks }));
  const out = await t.ask(job, "plan", null, {
    system: `${designer(job)}\n\nStep 3: the milestones, laid on the topic's competency graph. First the basics: the kit's entry blocks the person works through before the project. Then the milestones in order, each a working state of the project that brings in competencies whose prerequisites the basics or earlier milestones brought in, naming the kit's blocks that teach them. Competencies of the topic the project doesn't need become electives, so the course still reaches every mandatory competency. Use only the keys given.`,
    prompt: `${top}\n\nThe project brief:\n${JSON.stringify(st.pathBrief)}\n\nThe specification:\n${JSON.stringify(st.pathSpec)}\n\nThe competency graph:\n${JSON.stringify(graph)}\n\nThe kit's blocks (what each teaches):\n${JSON.stringify(blocks)}\n\nThe course's modules in order:\n${JSON.stringify(modules)}${st.pathPlan && st.feedback ? `\n\nYour earlier milestones:\n${JSON.stringify(st.pathPlan)}` : ""}${said(st.feedback, "milestones")}`,
    schema: KitPathPlan,
  });
  const plan = { ...out.value, milestones: out.value.milestones.map((m) => ({ ...m, key: slug(m.key) })) };
  const problems = pathProblems(plan, graph, blocks);
  st.pathPlan = plan;
  // Unknown keys can't go into the kit: the step tries again with what the rules found before anyone sees it.
  if (problems.structural.length) {
    if ((st.pathRetries ?? 0) >= MAX_RETRIES)
      throw new HttpError(
        409,
        "kit_path_invalid",
        `the milestones still name what the kit doesn't have: ${problems.structural.slice(0, 5).join("; ")}`,
      );
    st.pathRetries = (st.pathRetries ?? 0) + 1;
    st.feedback = `The rules found: ${problems.structural.join("; ")}. Use only the keys given.`;
    await t.note(job, "milestones", `${problems.structural.length} unknown key(s); asked again`);
    return "milestones";
  }
  st.pathRetries = 0;
  st.output = { plan, problems: problems.other };
  await t.note(
    job,
    "milestones",
    `${plan.milestones.length} milestone(s), ${plan.basics.length} basic block(s), ${plan.electives.length} elective(s); ${problems.other.length} remark(s) by the rules`,
  );
  return "lessons";
}

/** One milestone's project lesson per step; after the last, the files checked against the lab. */
async function lessonsStep({ t, job, st, topic, top }: PathRun): Promise<Stage | null> {
  const plan = st.pathPlan!;
  // Sent back after all were written: every lesson is written again with the person's words.
  if (st.feedback && plan.milestones.every((m) => st.lessons?.[m.key])) {
    st.lessons = {};
    st.lessonsFeedback = st.feedback;
  }
  st.lessons ??= {};
  const index = plan.milestones.findIndex((m) => !st.lessons![m.key]);
  if (index < 0) return "tests";
  const m = plan.milestones[index]!;
  const before = referenceStates(plan.milestones.slice(0, index).map((x) => st.lessons![x.key] ?? null)).at(-1) ?? {};
  const concepts = topic.blockList
    .filter((b) => m.blocks.includes(b.key))
    .map((b) => ({ key: b.key, title: b.title, brief: b.brief?.slice(0, 1500) ?? "" }));
  const out = await t.ask(job, "write", null, {
    system: `${designer(job)}\n\nStep 4: the project lesson for one milestone. Explain what we build now and why, for this person's project; name the concepts it brings in with the kit's block that teaches each (short where the person knows it, full where they don't); walk through the steps with the code of this project; give the learner a task they do themself and how they see it works, and hints. Write the files this milestone changes as whole files (keep the specification's layout and entry points), and name the files it removes. The project after this lesson must meet the milestone's goal and run in the lab environment.`,
    prompt: `${top}\n\nThe specification:\n${JSON.stringify(st.pathSpec)}\n\nAll milestones:\n${JSON.stringify(plan.milestones.map((x) => ({ key: x.key, title: x.title, goal: x.goal })))}\n\nThis milestone (${index + 1} of ${plan.milestones.length}):\n${JSON.stringify(m)}\n\nThe concepts' blocks:\n${JSON.stringify(concepts)}\n\nThe project's files before it:\n${JSON.stringify(before).slice(0, 40_000)}${said(st.lessonsFeedback, "project lessons")}`,
    schema: KitProjectLesson,
  });
  st.lessons[m.key] = out.value;
  st.pathAuthors = {
    ...st.pathAuthors,
    code: st.pathAuthors?.code ?? { provider: out.provider, model: out.model },
  };
  await t.note(
    job,
    "lessons",
    `lesson ${index + 1} of ${plan.milestones.length} (${m.key}): ${Object.keys(out.value.changes).length} file(s) written`,
  );
  if (index + 1 < plan.milestones.length) return "lessons";
  delete st.lessonsFeedback;
  const states = referenceStates(plan.milestones.map((x) => st.lessons![x.key] ?? null));
  const problems = plan.milestones.flatMap((x, i) => {
    const files = states[i];
    if (!files || Object.keys(files).length === 0) return [`milestone ${x.key}: the project has no files after it`];
    const parsed = LabFiles.safeParse(files);
    return parsed.success
      ? []
      : [`milestone ${x.key}: the files don't fit the lab (${parsed.error.issues[0]?.message ?? "invalid"})`];
  });
  st.output = {
    lessons: plan.milestones.map((x) => ({
      key: x.key,
      title: x.title,
      why: st.lessons![x.key]!.why,
      files: Object.keys(st.lessons![x.key]!.changes),
      deletes: st.lessons![x.key]!.deletes,
    })),
    problems,
    by: `${out.provider} ${out.model}`,
  };
  return "tests";
}

/** The acceptance tests, written apart from the solution by another provider. */
async function testsStep({ t, job, st, topic }: PathRun): Promise<Stage | null> {
  const plan = st.pathPlan!;
  const env = environmentOf(topic);
  const author = st.pathAuthors?.code?.provider;
  const out = await t.ask(job, "tests", author ? [author] : [], {
    system: [
      "You write the acceptance tests of a project course's milestones from its specification, as an independent tester: you never see the solution, only what the project must do and its file layout.",
      "Each milestone gets the tests that prove its goal, run by the lab in the project's environment: http (requests to the running app: method, path, form; expect the status and texts the page contains or excludes) for behaviour; static (files that exist, contain or exclude a pattern, pass the language's syntax check) for structure; io (input and the output that must contain or exclude texts) for programs without a web page; unit only where the milestone asks the learner to write tests (the environment's test framework; expect the tests by name or a minimum passed).",
      "Test what the goal promises, not more; a test must fail on the project before the milestone and pass after it. Keys are short, lower-case and hyphenated.",
    ].join("\n\n"),
    prompt: `Lab environment: ${env ? environmentLabel(env) : "none"}.\n\nThe specification:\n${JSON.stringify(st.pathSpec)}\n\nThe milestones:\n${JSON.stringify(plan.milestones.map((m) => ({ key: m.key, title: m.title, goal: m.goal })))}${said(st.feedback, "tests")}`,
    schema: LooseTests,
  });
  const tests: Record<string, KitTest[]> = {};
  const dropped: string[] = [];
  for (const m of out.value.milestones) {
    const key = slug(m.key);
    tests[key] = [];
    for (const raw of m.tests) {
      const parsed = KitTest.safeParse({
        ...raw,
        key: slug(raw.key, 60),
        title: raw.title.slice(0, 200) || raw.key,
      });
      if (parsed.success) tests[key]!.push(parsed.data);
      else dropped.push(`${key}/${raw.key}`);
    }
  }
  st.pathTests = tests;
  st.pathAuthors = { ...st.pathAuthors, tests: { provider: out.provider, model: out.model } };
  const problems = [
    ...pathTestProblems(
      plan.milestones.map((m) => m.key),
      tests,
      env,
    ),
    ...dropped.map((d) => `the test ${d} doesn't fit the test format and was left out`),
  ];
  st.output = { tests, problems, by: `${out.provider} ${out.model}` };
  await t.note(
    job,
    "tests",
    `${Object.values(tests).flat().length} acceptance test(s) by ${out.provider} ${out.model}; ${problems.length} remark(s)`,
  );
  return "apply";
}

/** The project template saved with its milestones, tests and lessons. */
async function applyStep({ t, job, st, p }: PathRun): Promise<Stage | null> {
  const plan = st.pathPlan!;
  const brief = st.pathBrief!;
  await saveProject(t.sql, job.topicId, p.projectKey, {
    title: brief.title.slice(0, 200),
    summary: brief.summary.slice(0, 2000),
    spec: st.pathSpec!.spec.slice(0, 30_000),
    milestones: plan.milestones.map((m) => ({
      key: m.key,
      title: m.title.slice(0, 200),
      goal: m.goal.slice(0, 2000),
      competencies: m.competencies,
      tests: st.pathTests?.[m.key] ?? [],
      lesson: st.lessons?.[m.key],
    })),
    authors: st.pathAuthors ?? {},
    path: {
      brief,
      layout: st.pathSpec!.layout,
      basics: plan.basics,
      electives: plan.electives,
      learner: p.learner,
      rationale: plan.rationale,
    },
  });
  await t.note(job, "apply", `project template ${p.projectKey} saved with ${plan.milestones.length} milestone(s)`);
  return null;
}
