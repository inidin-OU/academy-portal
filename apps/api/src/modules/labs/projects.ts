/**
 * Code-lab projects: a person's own programs, shared within the organisation, with versions and runs.
 * The routes live in parts under projects/, sharing one context; the rows and access checks other lab
 * modules use are in projects/actor.ts and projects/shared.ts and are exported from here.
 */
import type { FastifyInstance } from "fastify";
import { labProjectContext, type LabProjectDeps } from "./projects/context.js";
import { registerProjectEdits, registerProjectList } from "./projects/editing.js";
import { registerSharing } from "./projects/sharing.js";
import { registerVersions } from "./projects/versions.js";
import { registerCodeTileRuns, registerProjectRuns } from "./projects/runs.js";

export { labActor, labCourseTeam, userActor, withActor } from "./projects/actor.js";
export type { LabActor } from "./projects/actor.js";
export {
  collabSnapshot,
  environmentOf,
  loadProject,
  programOf,
  saveVersion,
  toProject,
  view,
} from "./projects/shared.js";
export type { LoadedProject, ProjectRow } from "./projects/shared.js";

/**
 * Registers the lab project routes: a person's projects, then sharing, versions and runs, and last
 * the runs of Creative Space code tiles.
 */
export async function labProjectRoutes(app: FastifyInstance, deps: LabProjectDeps) {
  const ctx = labProjectContext(app, deps);

  registerProjectList(app, ctx);
  registerProjectEdits(app, ctx);
  registerSharing(app, ctx);
  registerVersions(app, ctx);
  registerProjectRuns(app, ctx);
  registerCodeTileRuns(app, ctx);
}
