/**
 * Lab tasks of a class: trainers set, grade and comment on them, learners work on their own copy and
 * hand it in. The routes live in parts under tasks/, sharing one context.
 */
import type { FastifyInstance } from "fastify";
import { classLabSettingsRoutes } from "./class-lab-settings.js";
import { labTaskContext, type LabTaskDeps } from "./tasks/context.js";
import { registerClassTasks, registerTaskCreate, registerTaskEdits } from "./tasks/trainers.js";
import { registerComments, registerGrading } from "./tasks/grading.js";
import { registerLearnerTasks, registerSubmissions } from "./tasks/learners.js";

/**
 * Registers the lab task routes: the trainers' routes first (with the class's lab settings after the
 * task list), then the learners'.
 */
export async function labTaskRoutes(app: FastifyInstance, deps: LabTaskDeps) {
  const ctx = labTaskContext(app, deps);

  // ── Trainers ──────────────────────────────────────────────────────────────

  registerClassTasks(app, ctx);
  // The class's lab hours and the agent's cost limits (ADR 0215, 0550).
  await classLabSettingsRoutes(app, { sql: ctx.sql, teaching: ctx.teaching });
  registerTaskCreate(app, ctx);
  registerTaskEdits(app, ctx);
  registerGrading(app, ctx);
  registerComments(app, ctx);

  // ── Learners ──────────────────────────────────────────────────────────────

  registerLearnerTasks(app, ctx);
  registerSubmissions(app, ctx);
}
