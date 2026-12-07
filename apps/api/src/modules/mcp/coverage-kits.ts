import type { Exclusion } from "./coverage.js";

/**
 * The routes of an organisation's course factory without a tool (ADR 0175, 0530). Reading it and the
 * person's decisions (release or return a step, approve or block a version, stop a run), the starts with
 * an estimate and building the kit (part 3) are tools in `tools-kits.ts`; these stay the person's steps
 * in the course studio.
 */
export const KIT_EXCLUSIONS: readonly Exclusion[] = [
  {
    match: /^POST \/v1\/admin\/kits\/jobs\/\{\}\/resume$/,
    reason:
      "continuing a run that reached its cost cap, with a higher cap, is the person's decision in the course studio (course cost caps): no tool raises a cap or lets a run go on past it, and the route refuses access tokens (ADR 0530)",
  },
  {
    match: /^POST \/v1\/admin\/kits\/jobs\/\{\}\/retry$/,
    reason:
      "running a failed, hanging or stopped run again spends more of the organisation's AI budget without a new estimate: the person retries it in the course studio (ADR 0530)",
  },
  {
    match: /^POST \/v1\/admin\/kits\/\{\}\/(plan|paths|scout)$/,
    reason:
      "a course design, a project path and a source search have no cost estimate before they start, only a cap: they start in the course studio, where the person sets the cap (ADR 0530)",
  },
  {
    match:
      /^(POST \/v1\/admin\/kits\/(sources(\/\{\}\/withdraw)?|\{\}\/given)|DELETE \/v1\/admin\/kits\/\{\}\/given\/\{\})$/,
    reason:
      "letting a source in or giving a topic a source is the person's declaration that it may be used, made and answered for in the course studio; withdrawing one belongs to the same register (ADR 0228, 0230)",
  },
  {
    match: /^DELETE \/v1\/admin\/kits\/\{\}$/,
    reason:
      "deleting a topic takes everything in it for good: the person deletes it in the course studio; an agent archives it (archive_topic_kit), which keeps everything and can be undone (ADR 0530)",
  },
  {
    match: /^POST \/v1\/admin\/kits\/\{\}\/environment-from-design$/,
    reason:
      "an organisation's topic uses the code lab's environments as they are: the route always refuses (kit_org_environment, ADR 0245)",
  },
];
