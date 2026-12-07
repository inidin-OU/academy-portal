/** The fields and permissions the creative tools share. */
import { z } from "zod";
import { CreativeScope } from "@academy/contracts";

/**
 * Creative Space (ADR 0175). Rooms and their members, dates and class links; canvases and
 * a trainer's boards; drafts (work), their kept states and sharing; projects, tasks, groups and
 * material kits; submissions, reviews, feedback, perception tests and copies; the canvas assistant.
 * Learners and trainers use the same rooms, so most tools are for everyone and the room's own roles
 * decide (owner and trainer manage, students work, viewers read). Submissions and answers are always
 * the person's own and go out only on their explicit decision; the canvas assistant names its cost.
 */
export const id = (what: string) => z.uuid().describe(`${what} id`);
export const confirm = z.literal(true).describe("Must be true: this cannot be undone. Ask the user before setting it.");
export const paid = z
  .literal(true)
  .describe("Must be true: this costs AI budget. Tell the user what it costs and ask before setting it.");
export const own = z
  .literal(true)
  .describe(
    "Must be true: this hands in the person's own work. Set it only after the user explicitly decided to submit this.",
  );
export const final = z
  .literal(true)
  .describe("Must be true: answers are final once given. Set it only after the user approved these exact answers.");
export const learn = "learn" as const;
export const teach = "teach" as const;
export const revision = z
  .number()
  .int()
  .positive()
  .describe("The revision last read; a newer one on the server fails with a conflict");
export const scope = z.object({
  scope: CreativeScope.describe(
    "organisation: my organisation's Creative Space; platform: the platform's, for free learners",
  ),
});
export const room = z.object({ id: id("Room (creative space)") });
export const work = room.extend({ artifactId: id("Work (draft)") });
export const version = room.extend({ versionId: id("Kept state (version)") });
export const project = room.extend({ projectId: id("Project") });
export const task = project.extend({ taskId: id("Task") });
export const submission = task.extend({ submissionId: id("Submission") });
export const test = version.extend({ testId: id("Perception test") });
