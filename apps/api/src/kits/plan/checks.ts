/** The checks, stage by stage (ADR 0224): what each check reads, its state, and where a stage goes after them. */
import { KitPlanObjectives, KitPlanStructure, type KitPlanCheck, type KitPlanCheckEvent } from "@academy/contracts";
import type { JobRow, Stage } from "../factory.js";
import { type ResearchTools } from "../research.js";
import {
  PlanStage,
  PlanState,
  Looked,
  MAX_REVISIONS,
  STAGE_ORDER,
  Issue,
  Verdict,
  Design,
  shownResearch,
} from "./design.js";
import { environmentLabel } from "./rules.js";
import { lookUp, clampScore } from "./context.js";

// ── The checks, stage by stage (ADR 0224) ──

export const CHECKER =
  "You check one stage of the design of a professional, paid course before any of it is written, as an experienced instructional designer and a subject expert of the topic would. The design is checked stage by stage: what is asked, the goal, the structure, the modules, the didactic frame, then each module. Judge only the stage given; the stages before it have been checked.";

export const SEVERITY = [
  "Serious (high) is only what blocks: something wrong or outdated; an objective that isn't reached or proven; a step the learner can't take with what came before; practice or a check that can't run as designed (the lab where it can't, the learner's own environment where the lab can); clearly missing the audience, the level or the time. Everything that would make it better, deeper or more like the best courses is an improvement (low), however worthwhile.",
  "Name each issue where it is and say concretely what to change. Name the strengths that must stay.",
  "When your findings on an earlier version are given, it has been revised since: say first which of them are fixed (fixed), and give in issues what is open now: the earlier findings not fixed, and something new only if it is serious or couldn't be seen before.",
].join("\n\n");

export type CheckKind = "understanding" | "objectives" | "structure" | "modules" | "didactics" | "module";
export const CHECKS: Record<CheckKind, string> = {
  understanding:
    "The stage: is the request understood (step 0, given above)? Is the subject right in its context and substance, and current? Is the learner seen right: what they bring, what they need it for? Does what they must be able to do at the end fit the goal? Are the topic's boundaries sensible, and are the open questions the right ones?",
  objectives:
    "The stage: is the goal right? Are the learning objectives observable, at the right level for the audience and the target level, and do they cover what the learner must be able to do? Does the final assessment prove them, with checks along the way? Can they be reached in the learning time?",
  structure:
    "The stage: does the structure carry the goal? Is the competency graph complete and observable, are its requirements right, does every objective have its competencies? Does the project grow with the course, does each milestone bring in its module's competencies? Does the size fit the learning time? The modules themselves are checked next.",
  modules:
    "The stage: do the modules fit? Does their order build up, without gaps, jumps or overlaps? Does each have a clear goal, its objectives and a closing task that applies it? Does every objective have a module that really reaches it? Are the blocks of each module the right ones, in the right order, with realistic minutes, and are their outlines deep enough for an author to write from?",
  didactics:
    "The stage: does the didactic frame fit? Does the lab environment fit the exercises and the project, nothing more, nothing less? Is the learner's own environment (if any) needed because neither lab can run it? Does the final exam prove the objectives? Do the milestones' checks prove them, and can they run? Are variety and load right over the whole course? Each module's teaching is checked next, one by one.",
  module:
    "The stage: one module in full, with the course's frame for orientation. Does every block serve the module's goal and its objectives? Is the content correct, current and deep enough for the level? Does it build up inside the module, and does each block teach only what earlier blocks prepared? Is each block's teaching, practice and check right: varied, the lab where doing teaches more, checks that can run as designed, the learner's own environment only where neither lab can? Do the closing task and check prove the module's goal, does its milestone fit?",
};

/** An entry in a check's history; the last 60 are kept. */
export type CheckEvent = KitPlanCheckEvent extends infer E ? (E extends unknown ? Omit<E, "at"> : never) : never;
export function logCheck(st: PlanState, key: string, event: CheckEvent): void {
  const log = (st.checkLog ??= {});
  log[key] = [...(log[key] ?? []), { at: new Date().toISOString(), ...event } as KitPlanCheckEvent].slice(-60);
}

export const blank = (key: string, stage: PlanStage): KitPlanCheck => ({
  key,
  stage,
  status: "pending",
  rounds: 0,
  revisions: 0,
  issues: [],
  problems: [],
  fixed: [],
  strengths: [],
});

/** The design's checks in order: the stages', then each module's, keeping what they found. */
export function syncChecks(st: PlanState): KitPlanCheck[] {
  const old = new Map((st.checks ?? []).map((c) => [c.key, c]));
  const keys: [string, PlanStage, string?][] = [
    ["understanding", "understand"],
    ["objectives", "objectives"],
    ["structure", "structure"],
    ["modules", "structure"],
    ["didactics", "didactics"],
    ...(st.structure?.modules ?? []).map((m): [string, PlanStage, string] => [`module:${m.key}`, "critique", m.title]),
  ];
  st.checks = keys.map(([key, stage, title]) => {
    const c = old.get(key) ?? blank(key, stage);
    if (title) c.title = title;
    return c;
  });
  return st.checks;
}
export const checkOf = (st: PlanState, key: string) => syncChecks(st).find((c) => c.key === key)!;

/** What a stage makes anew drops what the later stages made, and their checks start over; `self`: its own checks too. */
export function resetAfter(st: PlanState, stage: PlanStage, self: boolean): void {
  const at = STAGE_ORDER.indexOf(stage);
  const made = [
    ["objectives", "objectives"],
    ["structure", "structure"],
    ["didactics", "didactics"],
  ] as const;
  for (const [s, k] of made) if (STAGE_ORDER.indexOf(s) > at) delete st[k];
  const keep = (c: KitPlanCheck) => STAGE_ORDER.indexOf(c.stage as PlanStage) < at || (!self && c.stage === stage);
  for (const c of st.checks ?? []) if (!keep(c) && c.rounds > 0) logCheck(st, c.key, { kind: "reset", from: stage });
  st.checks = (st.checks ?? []).filter(keep);
  delete st.reviseQueue;
  delete st.reviseFeedback;
  if (at <= STAGE_ORDER.indexOf("objectives") && st.checkResearch) delete st.checkResearch.field;
  if (at === 0 && self && st.checkResearch) delete st.checkResearch.subject;
}

export const issueLine = (i: Issue) =>
  `- [${i.severity === "high" ? "serious" : "improvement"}, ${i.where}] ${i.problem} → ${i.fix}`;
/** What a check found and its stage must fix: the rules' problems and its issues. */
export const findingLines = (c: KitPlanCheck) => [
  ...c.problems.map((p) => `- [rules] ${p}`),
  ...c.issues.map(issueLine),
];

/**
 * A stage about to make its piece (anew): what its checks found goes into the prompt, a person's
 * words on a decision count as one more revision, and the later stages start over.
 */
export function prepare(st: JobRow["state"], stage: PlanStage): string[] {
  const fresh = st.redo?.stage === stage && Boolean(st.redo.fresh);
  const own = (st.checks ?? []).filter((c) => c.stage === stage && (c.status === "failed" || c.status === "decide"));
  if (st.feedback)
    for (const c of own)
      if (c.status === "decide") {
        c.status = "failed";
        c.revisions += 1;
        logCheck(st, c.key, { kind: "returned" });
        logCheck(st, c.key, { kind: "revised", revision: c.revisions });
      }
  // Checked again after the revision, even where it came out the same.
  for (const c of own) delete c.hash;
  const lines = fresh ? [] : own.flatMap(findingLines);
  resetAfter(st, stage, fresh);
  delete st.redo;
  return lines;
}
export const reviewed = (lines: string[], what: string) =>
  lines.length
    ? `\n\nAn independent check of your earlier ${what} found:\n${lines.join("\n")}\nFix every serious finding and every rule problem, take the improvements that make it better, and keep what is right.`
    : "";

/** A decision a person took on a check: going on past it takes it as it is (a person's words would have sent it back). */
export function acceptDecided(st: JobRow["state"], stage: PlanStage): boolean {
  // Planned anew from here, a decision waiting is not taken: its check starts over.
  if (st.feedback || st.redo?.stage === stage) return false;
  let any = false;
  for (const c of st.checks ?? [])
    if (c.stage === stage && c.status === "decide") {
      c.status = "accepted";
      any = true;
      logCheck(st, c.key, { kind: "accepted" });
    }
  return any;
}

export type Gate = {
  c: KitPlanCheck;
  kind: CheckKind;
  hash: string;
  subject: string;
  problems: string[];
  structural: string[];
};
export type GateResult =
  { kind: "again" } | { kind: "redo"; gate: Gate } | { kind: "decide"; gate: Gate } | { kind: "done" };

/**
 * A stage's checks, one per run: "again" after one passed, "redo" when one found something (its
 * stage makes its piece anew, at most three times), "decide" when it still finds something after
 * that, "done" when all passed or a person took them as they are. A check that passed is kept while
 * what it judged is unchanged.
 */
export async function gate(
  t: ResearchTools,
  job: JobRow,
  head: string,
  research: string,
  gates: Gate[],
): Promise<GateResult> {
  for (const g of gates) {
    const c = g.c;
    if (c.status === "accepted" || (c.status === "passed" && c.hash === g.hash)) continue;
    if (c.status !== "failed" || c.hash !== g.hash) {
      const earlier =
        c.rounds > 0 && (c.issues.length || c.problems.length)
          ? `\n\nYour findings on the earlier version (it has been revised since):\n${findingLines(c).join("\n")}`
          : "";
      const out = await t.ask(job, "critique", job.state.planner ?? null, {
        system: `${CHECKER}\n\n${CHECKS[g.kind]}\n\n${SEVERITY}`,
        prompt: `${head}${research}\n\n${g.subject}\n\nProblems the rules found in it:\n${g.problems.map((p) => `- ${p}`).join("\n") || "(none)"}${earlier}`,
        schema: Verdict,
      });
      const v = out.value;
      const high = v.issues.filter((i) => i.severity === "high").length;
      Object.assign(c, {
        hash: g.hash,
        rounds: c.rounds + 1,
        score: clampScore(v.score),
        summary: v.summary,
        strengths: v.strengths,
        issues: v.issues,
        problems: g.problems,
        fixed: v.fixed,
        by: `${out.provider} ${out.model}`,
      });
      c.status = high || g.problems.length ? "failed" : "passed";
      logCheck(job.state, c.key, {
        kind: "checked",
        round: c.rounds,
        status: c.status,
        score: c.score!,
        high,
        low: v.issues.length - high,
        rules: g.problems.length,
        fixed: v.fixed.length,
        by: c.by!,
      });
      await t.note(
        job,
        job.stage ?? "",
        `check ${c.key}${c.rounds > 1 ? ` (round ${c.rounds})` : ""}: ${c.status}, ${c.score}/100, ${high} serious, ${v.issues.length - high} minor, ${g.problems.length} by the rules${v.fixed.length ? `, ${v.fixed.length} fixed` : ""} (${out.provider} ${out.model})`,
      );
      if (c.status === "passed") return { kind: "again" };
    }
    if (c.revisions < MAX_REVISIONS) {
      c.revisions += 1;
      logCheck(job.state, c.key, { kind: "revised", revision: c.revisions });
      return { kind: "redo", gate: g };
    }
    c.status = "decide";
    job.state.decide = true;
    logCheck(job.state, c.key, { kind: "decide", revisions: c.revisions });
    await t.note(
      job,
      job.stage ?? "",
      `check ${c.key} still finds something after ${c.revisions} revision(s): waits for a person to decide`,
    );
    return { kind: "decide", gate: g };
  }
  return { kind: "done" };
}

/** Where a stage goes after its checks: again, made anew, a person's decision, or the next stage with what it shows. */
export function afterGate(
  st: JobRow["state"],
  r: GateResult,
  { stage, next, output, accepted }: { stage: PlanStage; next: Stage; output: object; accepted: boolean },
): Stage {
  if (r.kind === "again") return stage;
  if (r.kind === "redo") return ((st.redo = { stage }), stage);
  if (r.kind === "decide") {
    const c = r.gate.c;
    st.output = {
      ...output,
      decision: { check: c.key, title: c.title ?? null, revisions: c.revisions, structural: r.gate.structural },
    };
    return stage;
  }
  // Just taken as it is by a person: they saw it at the decision.
  if (!accepted) st.output = output;
  return next;
}

/** The research for the checks, once: on the subject for what is asked and the goal, on the field for the rest. */
export async function checkResearch(
  t: ResearchTools,
  job: JobRow,
  head: string,
  language: string,
  kind: "subject" | "field",
): Promise<Looked> {
  const st = job.state;
  const have = st.checkResearch?.[kind];
  if (have) return have;
  const found =
    kind === "subject"
      ? await lookUp(t, job, {
          stage: job.stage as PlanStage,
          step: "checking that a course request is understood and its goal is right: the subject's context, meaning and current state",
          situation: head,
          language,
        })
      : await lookUp(t, job, {
          stage: job.stage as PlanStage,
          step: "reviewing a course design: is it current and complete compared with the field and the best courses?",
          situation: `${head}\n${JSON.stringify(st.structure).slice(0, 15_000)}`,
          language,
        });
  const looked = { text: found.text, shown: shownResearch(found.answers) };
  st.checkResearch = { ...st.checkResearch, [kind]: looked };
  return looked;
}

/** The structure as its checks read it: the graph, the project, the size. */
export function structureText(s: KitPlanStructure, objectives: KitPlanObjectives): string {
  const minutes = s.modules.reduce((n, m) => n + m.blocks.reduce((x, b) => x + b.minutes, 0), 0);
  return [
    `The course's objectives and assessment:\n${JSON.stringify(objectives)}`,
    `Competency graph:\n${s.competencies.map((c) => `- ${c.key}: ${c.title}: ${c.observable} (${c.level}${c.mandatory ? ", mandatory" : ""}; proof: ${c.evidence}; serves ${c.objective}${c.requires.length ? `; requires ${c.requires.join(", ")}` : ""})`).join("\n")}`,
    `Project: ${s.project.title}: ${s.project.summary} Spec: ${s.project.spec}\nMilestones:\n${s.project.milestones.map((x) => `- ${x.key} (module ${x.module}): ${x.title}: ${x.goal}; brings in ${x.competencies.join(", ")}`).join("\n")}`,
    `Modules in order (${Math.round(minutes / 6) / 10} hours in all):\n${s.modules.map((m, i) => `${i + 1}. ${m.key}: ${m.title}: ${m.goal} (${m.blocks.length} blocks, ${m.blocks.reduce((x, b) => x + b.minutes, 0)} min)`).join("\n")}`,
    `Why this structure: ${s.rationale}`,
  ].join("\n\n");
}

/** The didactic frame as its check reads it: the labs, the exam, the milestones' checks, each block's practice. */
export function didacticsText(d: Design): string {
  const kinds = new Map(d.didactics.blocks.map((b) => [b.key, b]));
  return [
    `Lab environment: ${environmentLabel(d.didactics.environment) ?? "none"}`,
    `The learner's own environment: ${d.didactics.localEnvironment ? JSON.stringify(d.didactics.localEnvironment) : "none"}`,
    `Final exam: ${JSON.stringify(d.didactics.finalExam)}`,
    `The milestones' checks: ${JSON.stringify(d.didactics.milestones)}`,
    `Each block's practice, by module:\n${d.structure.modules
      .map(
        (m) =>
          `- ${m.key}: ${m.blocks
            .map((b) => {
              const x = kinds.get(b.key);
              return x
                ? `${b.key} ${x.practice.kind}${x.practice.checks.length ? ` (${x.practice.checks.join(", ")})` : ""}${x.video ? ", video" : ""}`
                : `${b.key} (no design)`;
            })
            .join("; ")}`,
      )
      .join("\n")}`,
    `The didactic choices: ${d.didactics.rationale}`,
  ].join("\n\n");
}
