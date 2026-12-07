/** The plan's later stages: the didactic design, the critique, the revision, the kit. */
import { KitPlanDidactics, type KitBlockRole, type KitPlanCheck, type KitPlanSummary } from "@academy/contracts";
import { HttpError } from "../../errors.js";
import { platformOffers } from "../offers.js";
import type { Stage } from "../factory.js";
import { applyPlan } from "../store.js";
import { MAX_REVISIONS, designer, ModuleRevision, slug, normaliseDesign, shownResearch } from "./design.js";
import { environmentLabel, designProblems } from "./rules.js";
import { blockBrief } from "./brief.js";
import { lookUp, said, hash, frameText, moduleDetail, locateProblems, StageContext } from "./context.js";
import {
  logCheck,
  syncChecks,
  checkOf,
  resetAfter,
  findingLines,
  prepare,
  reviewed,
  acceptDecided,
  Gate,
  gate,
  afterGate,
  checkResearch,
  didacticsText,
} from "./checks.js";

/** The didactic design of every block; then its check. */
export async function didacticsStage(ctx: StageContext): Promise<Stage | null> {
  const { t, job, stage, topic, brief, head, st, language } = ctx;
  const accepted = acceptDecided(st, stage);
  if (!st.didactics || st.feedback || st.redo?.stage === stage) {
    const lines = prepare(st, stage);
    const found = await lookUp(t, job, {
      stage,
      step: "the didactic design: how each block is taught, practised and checked, and what its author must research",
      situation: `${head}\n${JSON.stringify(st.structure).slice(0, 15_000)}`,
      language,
    });
    const earlier = st.didactics && (st.feedback || lines.length);
    const out = await t.ask(job, "plan", null, {
      system: designer(job),
      prompt: `${head}${found.text}\n\nStep 3: the didactic design. Objectives and structure are set:\n${JSON.stringify({ objectives: st.objectives, structure: st.structure })}\n\nWhat the platform offers:\n- ${platformOffers()}\n\nChoose the course's lab environment from the catalogue (base and building blocks; null for a course without code): what the exercises and the project need, nothing more, with git for the project. Only where neither lab can run what the course needs, give the learner's own environment (local-lab, a Docker Compose setup on their computer) with what the lab can't, its services and the block that sets it up; null otherwise. For every block: how it is taught, how it is practised (and in which lab, if any: the light lab where one run shows it, a small concept task checked by output or pages; the container lab where state, services or Git across steps are needed) and how the lab checks it (io, http, unit, static), how many knowledge-check questions, which diagrams and pictures it needs, whether a video pays off, and what its author must research and verify when writing (current versions, security advisories, changed behaviour). For every module its closing check; for every project milestone its checks and whether its checkpoint keeps the database's state; and the final exam. Vary the forms, keep the load right, and use the lab where doing teaches more than reading.${earlier ? `\n\nYour earlier design:\n${JSON.stringify(st.didactics)}` : ""}${reviewed(lines, "didactic design")}${said(job, "didactic design")}`,
      schema: KitPlanDidactics,
    });
    st.didactics = normaliseDesign({
      objectives: st.objectives!,
      structure: st.structure!,
      didactics: out.value,
    }).didactics;
    st.shown = { ...st.shown, didactics: shownResearch(found.answers) };
    const labs = st.didactics.blocks.filter((b) => b.practice.kind.startsWith("lab")).length;
    await t.note(
      job,
      "didactics",
      `${labs} block(s) practised in the lab, ${st.didactics.blocks.reduce((n, b) => n + b.diagrams.length, 0)} diagram(s), final exam with ${st.didactics.finalExam.questions} question(s) (${out.provider} ${out.model})`,
    );
    return "didactics";
  }
  // The frame's problems here; a block's or a module's go to its module's check, the structure's stayed with the structure.
  const design = { objectives: st.objectives!, structure: st.structure!, didactics: st.didactics };
  const problems = designProblems(design, brief.hours, topic.labLanguage);
  const before = designProblems({ objectives: st.objectives, structure: st.structure }, brief.hours, topic.labLanguage);
  const known = new Set([...before.structural, ...before.other]);
  const ofFrame = (locateProblems(design, [...problems.structural, ...problems.other]).get("course") ?? []).filter(
    (p) => !known.has(p),
  );
  const research = await checkResearch(t, job, head, language, "field");
  const d = st.didactics;
  const r = await gate(t, job, head, research.text, [
    {
      c: checkOf(st, "didactics"),
      kind: "didactics",
      hash: hash(
        d.environment,
        d.localEnvironment,
        d.finalExam,
        d.milestones,
        d.blocks.map((b) => [b.key, b.practice.kind, b.practice.checks, b.video]),
        ofFrame,
      ),
      subject: `The course's frame:\n${frameText(design)}\n\nThe didactic frame to check:\n${didacticsText(design)}`,
      problems: ofFrame,
      structural: ofFrame.filter((p) => problems.structural.includes(p)),
    },
  ]);
  const titles = {
    blocks: Object.fromEntries(st.structure!.modules.flatMap((m) => m.blocks.map((b) => [b.key, b.title]))),
    modules: Object.fromEntries(st.structure!.modules.map((m) => [m.key, m.title])),
    milestones: st.structure!.project.milestones,
  };
  return afterGate(st, r, {
    stage,
    next: "critique",
    output: {
      didactics: d,
      structure: st.structure,
      titles,
      problems: [...problems.structural, ...problems.other],
      research: st.shown?.didactics ?? [],
    },
    accepted,
  });
}

/** Each module checked on its own, with the frame. */
export async function critiqueStage(ctx: StageContext): Promise<Stage | null> {
  const { t, job, stage, topic, brief, head, st, language } = ctx;
  // Each module on its own, one per run (ADR 0214, 0224); a module that passed is kept while it is unchanged.
  const accepted = acceptDecided(st, stage);
  if (st.redo?.stage === stage) {
    resetAfter(st, stage, true);
    delete st.redo;
  }
  const design = { objectives: st.objectives!, structure: st.structure!, didactics: st.didactics! };
  const problems = designProblems(design, brief.hours, topic.labLanguage);
  const located = locateProblems(design, [...problems.structural, ...problems.other]);
  const research = await checkResearch(t, job, head, language, "field");
  const frame = frameText(design);
  const modules = design.structure.modules;
  const gates: Gate[] = modules.map((m, i) => {
    const found = located.get(m.key) ?? [];
    const detail = moduleDetail(design, m.key);
    return {
      c: checkOf(st, `module:${m.key}`),
      kind: "module",
      hash: hash(detail, found),
      subject: `The course's frame:\n${frame}\n\nThe module to check (${i + 1} of ${modules.length}):\n${JSON.stringify(detail)}`,
      problems: found,
      structural: found.filter((p) => problems.structural.includes(p)),
    };
  });
  const r = await gate(t, job, head, research.text, gates);
  if (r.kind === "redo") {
    st.reviseQueue = [r.gate.c.key.slice("module:".length)];
    return "revise";
  }
  const checks = syncChecks(st).filter((c) => c.stage === "critique");
  const scores = checks.filter((c) => c.score !== undefined).map((c) => c.score!);
  const output = {
    passed: checks.every((c) => c.status === "passed"),
    score: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0,
    issues: checks.flatMap((c) => c.issues.map((x) => ({ ...x, scope: c.key.slice("module:".length) }))),
    problems: [...problems.structural, ...problems.other],
    modules: checks.map((c) => ({
      key: c.key.slice("module:".length),
      title: c.title ?? c.key,
      score: c.score ?? 0,
      summary: c.summary ?? "",
      strengths: c.strengths,
      by: c.by ?? "",
    })),
    research: research.shown,
  };
  return afterGate(st, r, { stage, next: "apply", output, accepted });
}

/** One module revised after its check, then checked again. */
export async function reviseStage(ctx: StageContext): Promise<Stage | null> {
  const { t, job, stage, head, st } = ctx;
  // One module at a time: the one its check sent back, or on a person's words the one they decided on (else every module).
  const modulesOf = (cs: KitPlanCheck[]) => cs.map((c) => c.key.slice("module:".length));
  if (st.feedback || st.redo?.stage === stage) {
    const all = syncChecks(st).filter((c) => c.stage === "critique");
    const open = all.filter((c) => c.status === "decide" || (!st.feedback && c.status === "failed"));
    for (const c of open)
      if (c.status === "decide") {
        c.status = "failed";
        c.revisions += 1;
        if (st.feedback) logCheck(st, c.key, { kind: "returned" });
        logCheck(st, c.key, { kind: "revised", revision: c.revisions });
      }
    st.reviseQueue = modulesOf(open.length ? open : all);
    if (st.feedback) st.reviseFeedback = st.feedback;
    delete st.redo;
  }
  const design = { objectives: st.objectives!, structure: st.structure!, didactics: st.didactics! };
  const key = st.reviseQueue?.[0];
  const n = design.structure.modules.findIndex((m) => m.key === key);
  if (!key || n < 0) {
    delete st.reviseQueue;
    delete st.reviseFeedback;
    return "critique";
  }
  const m = design.structure.modules[n]!;
  const c = checkOf(st, `module:${key}`);
  const person = st.reviseFeedback
    ? `\n\nA person reviewed the design and sent it back with: ${st.reviseFeedback}\nDo exactly that, and keep what they didn't ask to change.`
    : "";
  const out = await t.ask(job, "plan", null, {
    system: designer(job),
    prompt: `${head}\n\nThe course's frame:\n${frameText(design)}\n\nWhat the platform offers:\n- ${platformOffers()}\n\nThe module to revise (${n + 1} of ${design.structure.modules.length}):\n${JSON.stringify(moduleDetail(design, key))}\n\nWhat its check found:\n${findingLines(c).join("\n") || "(nothing)"}${person}\n\nRevise this module: fix every serious finding and every rule problem, take the improvements that make it better, keep what is right. Give back the whole module with its blocks (each with its competencies and outline), each block's didactic design and the module's closing check; keep its minutes in sum (${m.blocks.reduce((x, b) => x + b.minutes, 0)}). Name the competencies the course's graph lacks.`,
    schema: ModuleRevision,
  });
  // Put in its place: new competencies join the graph, a reference the graph doesn't know goes where the block has others.
  const r = out.value;
  const graph = new Set(design.structure.competencies.map((x) => slug(x.key)));
  const competencies = [...design.structure.competencies];
  for (const x of r.competencies) {
    if (graph.has(slug(x.key))) continue;
    graph.add(slug(x.key));
    competencies.push(x);
  }
  const module = {
    ...r.module,
    key,
    blocks: r.module.blocks.map((b) => {
      const kept = b.competencies.filter((x) => graph.has(slug(x.key)));
      return kept.length ? { ...b, competencies: kept } : b;
    }),
  };
  const gone = new Set([...m.blocks.map((b) => b.key), ...module.blocks.map((b) => slug(b.key))]);
  const revised = normaliseDesign({
    objectives: design.objectives,
    structure: {
      ...design.structure,
      competencies,
      modules: design.structure.modules.map((x) => (x.key === key ? module : x)),
    },
    didactics: {
      ...design.didactics,
      blocks: [...design.didactics.blocks.filter((b) => !gone.has(b.key)), ...r.didactics],
      modules: design.didactics.modules.map((x) => (x.key === key ? { ...r.assessment, key } : x)),
    },
  });
  st.objectives = revised.objectives;
  st.structure = revised.structure;
  st.didactics = revised.didactics;
  delete c.hash;
  st.reviseQueue = st.reviseQueue!.slice(1);
  await t.note(
    job,
    "revise",
    `module ${n + 1} of ${design.structure.modules.length}, ${key} revised (${out.provider} ${out.model}): ${module.blocks.length} blocks${c.revisions ? `, revision ${c.revisions} of ${MAX_REVISIONS}` : ""}`,
  );
  if (st.reviseQueue.length) return "revise";
  delete st.reviseQueue;
  delete st.reviseFeedback;
  return "critique";
}

/** The design goes into the kit, with what it says about itself. */
export async function applyStage(ctx: StageContext): Promise<Stage | null> {
  const { t, job, topic, brief, st, language } = ctx;
  const design = { objectives: st.objectives!, structure: st.structure!, didactics: st.didactics! };
  const { structural } = designProblems(design, brief.hours, topic.labLanguage);
  if (structural.length)
    throw new HttpError(
      409,
      "kit_plan_invalid",
      `the design has structural problems: ${structural.slice(0, 5).join("; ")}`,
    );
  const byBlock = new Map(design.didactics.blocks.map((b) => [b.key, b]));
  const summary: KitPlanSummary = {
    ...brief,
    understanding: st.understanding!,
    objectives: design.objectives,
    structure: design.structure,
    didactics: design.didactics,
    plannedAt: new Date().toISOString(),
    jobId: job.id,
  };
  await applyPlan(
    t.sql,
    job.topicId,
    {
      competencies: design.structure.competencies.map(({ objective: _objective, ...c }) => c),
      modules: design.structure.modules.map((m) => ({
        key: m.key,
        title: m.title,
        goal: m.goal,
        finalTask: m.finalTask,
        blocks: m.blocks.map((b) => ({
          key: b.key,
          title: b.title,
          minutes: b.minutes,
          brief: blockBrief(
            b.outline,
            byBlock.get(b.key),
            language,
            environmentLabel(design.didactics.environment),
            design.didactics.localEnvironment ?? null,
          ),
          competencies: b.competencies as { key: string; role: KitBlockRole }[],
        })),
      })),
      project: {
        ...design.structure.project,
        milestones: design.structure.project.milestones.map(({ module: _module, ...x }) => x),
      },
    },
    summary,
  );
  await t.note(job, "apply", "the design is in the topic kit; the blocks can be written now");
  return null;
}
