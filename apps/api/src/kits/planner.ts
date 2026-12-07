import type { JobRow, Stage } from "./factory.js";
import type { ResearchTools } from "./research.js";
import { context, type StageContext } from "./plan/context.js";
import type { PlanStage } from "./plan/design.js";
import { understandStage, objectivesStage, structureStage } from "./plan/stages-frame.js";
import { didacticsStage, critiqueStage, reviseStage, applyStage } from "./plan/stages-design.js";

/**
 * Course planning (ADR 0185). A course is designed before anything is written, the way an
 * instructional designer works. First the request is understood: the subject in its context (for a
 * paragraph of a law, what it means, how it connects, what it changes in practice), the learner's
 * situation, what they must be able to do. From that, the goal and the audience come the learning
 * objectives and how the final assessment proves them; from those the structure (modules, blocks,
 * headings, the competency graph, the project); then the didactic design of every block (how it is
 * taught, practised, checked, which diagrams and pictures it needs, which lab). Another provider
 * checks the design stage by stage, each right after it is made (ADR 0224): what is asked, the goal,
 * the structure, the modules, the didactic frame, then each module on its own. A finding sends only
 * that stage (or module) back, at most three times; then a person decides. Then it goes into the
 * kit. Any step may ask the
 * research agent first for what it can't rely on knowing (a law's text, current versions, recent
 * advisories); each block's brief says what its author must research and verify when writing (ADR
 * 0181). Large reasoning models plan (report section 12).
 */

export { type PlanStage, type PlanState, normaliseDesign } from "./plan/design.js";
export { adapterProblems, labProblems, environmentLabel, designProblems } from "./plan/rules.js";
export { blockBrief } from "./plan/brief.js";
export { locateProblems } from "./plan/context.js";

/** One step of the plan: the stage the job is at does its work and says which stage comes next. */
export async function planStep(t: ResearchTools, job: JobRow): Promise<Stage | null> {
  const stage = (job.stage ?? "understand") as PlanStage;
  const { topic, brief, head } = await context(t, job);
  const st = job.state;
  const language = topic.language;

  const c: StageContext = { t, job, stage, topic, brief, head, st, language };
  switch (stage) {
    case "understand":
      return understandStage(c);
    case "objectives":
      return objectivesStage(c);
    case "structure":
      return structureStage(c);
    case "didactics":
      return didacticsStage(c);
    case "critique":
      return critiqueStage(c);
    case "revise":
      return reviseStage(c);
    case "apply":
      return applyStage(c);
  }
}
