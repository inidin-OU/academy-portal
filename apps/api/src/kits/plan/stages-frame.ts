/** The plan's first stages: what is asked, the objectives, the structure. */
import { KitPlanObjectives, KitPlanStructure } from "@academy/contracts";
import type { Stage } from "../factory.js";
import { designer, Understood, slug, normaliseDesign, shownResearch } from "./design.js";
import { designProblems } from "./rules.js";
import { givenText, lookUp, said, sizing, hash, locateProblems, StageContext } from "./context.js";
import { checkOf, prepare, reviewed, acceptDecided, gate, afterGate, checkResearch, structureText } from "./checks.js";

/** Step 0: what is asked, understood; then its check. */
export async function understandStage(ctx: StageContext): Promise<Stage | null> {
  const { t, job, stage, head, st, language } = ctx;
  const accepted = acceptDecided(st, stage);
  if (!st.understanding || st.feedback || st.redo?.stage === stage) {
    const lines = prepare(st, stage);
    const found = await lookUp(t, job, {
      stage,
      step: "understanding what a course is asked for, before it is planned: the subject in its context, its meaning and its consequences in practice",
      situation: `${head}${st.feedback ? `\nFeedback: ${st.feedback}` : ""}`,
      language,
    });
    const earlier = st.understanding && (st.feedback || lines.length);
    const out = await t.ask(job, "plan", null, {
      system: `${designer(job)}\n\nStep 0: before planning anything, understand what is asked. Not the request repeated: the subject in its context and substance. For a paragraph of a law, what it means and why it exists, how it connects to the rest of the law and to neighbouring rules, whom it affects and what it changes in their work, typical situations, duties, mistakes and their consequences. For a technology, what it is today, where it stands among its alternatives, and what working with it really involves. Then the learner: what they bring, what they need it for, what they must be able to do at the end. Name where the topic ends, and what should be asked of whoever requested it.`,
      // Step 0 reads the given material itself (ADR 0230), as far as it fits.
      prompt: `${head}${await givenText(t, job, language)}${found.text}${earlier ? `\n\nYour earlier understanding:\n${JSON.stringify(st.understanding)}` : ""}${reviewed(lines, "understanding")}${said(job, "understanding")}`,
      schema: Understood,
    });
    st.planner = out.provider;
    st.understanding = out.value;
    st.shown = { ...st.shown, understand: shownResearch(found.answers) };
    await t.note(
      job,
      "understand",
      `understood (${out.provider} ${out.model}); ${out.value.openQuestions.length} open question(s)`,
    );
    return "understand";
  }
  const research = await checkResearch(t, job, head, language, "subject");
  const r = await gate(t, job, head, research.text, [
    {
      c: checkOf(st, "understanding"),
      kind: "understanding",
      hash: hash(st.understanding),
      subject: "Check the understanding of what is asked (step 0, above).",
      problems: [],
      structural: [],
    },
  ]);
  return afterGate(st, r, {
    stage,
    next: "objectives",
    output: { understanding: st.understanding, research: st.shown?.understand ?? [] },
    accepted,
  });
}

/** The learning objectives and the final assessment; then their check. */
export async function objectivesStage(ctx: StageContext): Promise<Stage | null> {
  const { t, job, stage, head, st, language } = ctx;
  const accepted = acceptDecided(st, stage);
  if (!st.objectives || st.feedback || st.redo?.stage === stage) {
    const lines = prepare(st, stage);
    const found = await lookUp(t, job, {
      stage,
      step: "setting the learning objectives and the final assessment",
      situation: head,
      language,
    });
    const earlier = st.objectives && (st.feedback || lines.length);
    const out = await t.ask(job, "plan", null, {
      system: designer(job),
      prompt: `${head}${found.text}\n\nStep 1 of the design: from what is asked, the learning objectives (what a learner can do at the end, observable, each with its level) and the final assessment that proves them, with the checks along the way. No content yet.${earlier ? `\n\nYour earlier objectives:\n${JSON.stringify(st.objectives)}` : ""}${reviewed(lines, "objectives")}${said(job, "objectives")}`,
      schema: KitPlanObjectives,
    });
    st.planner ??= out.provider;
    st.objectives = { ...out.value, objectives: out.value.objectives.map((o) => ({ ...o, key: slug(o.key) })) };
    st.shown = { ...st.shown, objectives: shownResearch(found.answers) };
    await t.note(
      job,
      "objectives",
      `${st.objectives.objectives.length} learning objectives, final assessment: ${st.objectives.assessment.final} (${out.provider} ${out.model})`,
    );
    return "objectives";
  }
  const research = await checkResearch(t, job, head, language, "subject");
  const r = await gate(t, job, head, research.text, [
    {
      c: checkOf(st, "objectives"),
      kind: "objectives",
      hash: hash(st.objectives),
      subject: `The learning objectives and the assessment to check:\n${JSON.stringify(st.objectives)}`,
      problems: [],
      structural: [],
    },
  ]);
  return afterGate(st, r, {
    stage,
    next: "structure",
    output: { objectives: st.objectives, research: st.shown?.objectives ?? [] },
    accepted,
  });
}

/** The structure: modules, blocks, the graph, the project; then the frame's and the modules' checks. */
export async function structureStage(ctx: StageContext): Promise<Stage | null> {
  const { t, job, stage, topic, brief, head, st, language } = ctx;
  const accepted = acceptDecided(st, stage);
  if (!st.structure || st.feedback || st.redo?.stage === stage) {
    const lines = prepare(st, stage);
    const found = await lookUp(t, job, {
      stage,
      step: "structuring the course into modules, blocks and contents (what belongs in it today, current versions and practice)",
      situation: `${head}\n${JSON.stringify(st.objectives)}`,
      language,
    });
    const earlier = st.structure && (st.feedback || lines.length);
    const out = await t.ask(job, "plan", null, {
      system: designer(job),
      prompt: `${head}${found.text}\n\nStep 2: the structure. The objectives and the assessment are set:\n${JSON.stringify(st.objectives)}\n\nPlan the modules and their blocks with headings and contents, the competency graph behind them, and the project with its milestones.\n${sizing(brief.hours)}${earlier ? `\n\nYour earlier structure:\n${JSON.stringify(st.structure)}` : ""}${reviewed(lines, "structure")}${said(job, "structure")}`,
      schema: KitPlanStructure,
    });
    const design = normaliseDesign({
      objectives: st.objectives!,
      structure: out.value,
      didactics: {
        blocks: [],
        modules: [],
        finalExam: { questions: 0, practical: "", minutes: 0 },
        environment: null,
        localEnvironment: null,
        milestones: [],
        rationale: "",
      },
    });
    st.structure = design.structure;
    st.shown = { ...st.shown, structure: shownResearch(found.answers) };
    const blocks = st.structure.modules.reduce((n, m) => n + m.blocks.length, 0);
    await t.note(
      job,
      "structure",
      `${st.structure.modules.length} modules, ${blocks} blocks, ${st.structure.competencies.length} competencies, ${st.structure.project.milestones.length} milestones (${out.provider} ${out.model})`,
    );
    return "structure";
  }
  // The rules' problems where they are fixed: the graph, the project and the size in the structure, a module's in the modules.
  const problems = designProblems(
    { objectives: st.objectives, structure: st.structure },
    brief.hours,
    topic.labLanguage,
  );
  const all = [...problems.structural, ...problems.other];
  const located = locateProblems(
    {
      objectives: st.objectives!,
      structure: st.structure,
      didactics: {
        blocks: [],
        modules: [],
        finalExam: { questions: 0, practical: "", minutes: 0 },
        environment: null,
        localEnvironment: null,
        milestones: [],
        rationale: "",
      },
    },
    all,
  );
  const ofFrame = located.get("course") ?? [];
  const ofModules = [...located].filter(([k]) => k !== "course").flatMap(([, v]) => v);
  const research = await checkResearch(t, job, head, language, "field");
  const s = st.structure;
  const r = await gate(t, job, head, research.text, [
    {
      c: checkOf(st, "structure"),
      kind: "structure",
      hash: hash(
        s.competencies,
        s.project,
        s.rationale,
        s.modules.map((m) => [m.key, m.blocks.map((b) => b.minutes)]),
        ofFrame,
      ),
      subject: `The structure to check:\n${structureText(s, st.objectives!)}`,
      problems: ofFrame,
      structural: ofFrame.filter((p) => problems.structural.includes(p)),
    },
    {
      c: checkOf(st, "modules"),
      kind: "modules",
      hash: hash(s.modules, ofModules),
      subject: `The course's objectives:\n${JSON.stringify(st.objectives!.objectives)}\n\nIts competencies: ${s.competencies.map((c) => `${c.key} (${c.title})`).join(", ")}\n\nThe modules to check, in order, with their blocks and outlines:\n${JSON.stringify(s.modules)}`,
      problems: ofModules,
      structural: ofModules.filter((p) => problems.structural.includes(p)),
    },
  ]);
  return afterGate(st, r, {
    stage,
    next: "didactics",
    output: { structure: s, problems: all, research: st.shown?.structure ?? [] },
    accepted,
  });
}
