/**
 * The block factory (ADR 0181): writes a block version from the official documentation and the
 * model's knowledge, runs its examples and exercises in the code lab, has another provider review
 * it, checks its claims against their sources and its code for security, and repairs what a check
 * finds (three rounds per unit, ADR 0505) instead of dropping it. Each check is recorded on the version's text
 * as it is (ADR 0179); a person approves. One stage per pass, so a job survives a restart.
 *
 * The parts are in factory/: the jobs as people see them (jobs.ts), the workers (worker.ts), each
 * stage of a block (stages/*.ts), and the types (types.ts). This file is what the rest imports.
 */
export * from "./writer-body.js";
export { clip, fileName, fitted } from "./fit.js";
export { meets } from "./run-output.js";
export {
  consensusSetting,
  DEFAULT_CONSENSUS,
  FACTORY_SETTING_KEY,
  MAX_CONSENSUS_VOTERS,
  type ConsensusSetting,
} from "./consensus-setting.js";
export type { AskRequest, JobRow, JobState, JobTools, KitFactoryDeps, Stage } from "./factory/types.js";
export {
  DEFAULT_FACTORY_WORKERS,
  factoryWorkers,
  forgetFactoryWorkers,
  MAX_FACTORY_WORKERS,
} from "./factory/workers.js";
export { staticFindings } from "./factory/code.js";
export {
  approveKitStep,
  cancelKitJob,
  kitJob,
  kitJobs,
  resumeKitJob,
  retryKitJob,
  returnKitStep,
  startKitJob,
  startKitJobs,
  startKitPath,
  startKitPlan,
} from "./factory/jobs.js";
export { KitFactory } from "./factory/worker.js";
