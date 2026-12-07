import { z } from "zod";
import type { ToolSpec } from "./tools.js";

/** The workplace lab's agent log (ADR 0550): read-only, for the project's owner and editors and its class's trainers. */
export const labAiTools: ToolSpec[] = [
  {
    name: "lab_model_calls",
    title: "A lab project's AI log",
    description:
      "The calls the agent in a workplace lab session made to its model, newest first: what it sent (messages, tools), what came back (text, tool calls), the model, tokens and cost, with the project's totals. Page back with `before` (the `next` of the page before).",
    permission: "learn",
    method: "GET",
    path: "/v1/lab-projects/{id}/model-calls",
    query: ["before", "limit"],
    input: z.object({
      id: z.uuid().describe("Project id"),
      before: z.number().int().min(1).optional().describe("Only calls older than this id"),
      limit: z.number().int().min(1).max(50).optional().describe("How many, 1 to 50 (20 when left out)"),
    }),
  },
  {
    name: "class_workplace",
    title: "A class's workplace lab",
    description:
      "The learners' copies of a class's workplace lab tasks (ADR 0554): task, learner and whether a session runs. Only for who teaches the class.",
    permission: "teach",
    method: "GET",
    path: "/v1/classes/{id}/workplace",
    input: z.object({ id: z.uuid().describe("Class id") }),
  },
  {
    name: "check_class_workplace",
    title: "Check a class's workplace lab now",
    description:
      "Reads the scenario checks now in every running workplace session of the class: per learner which checks pass, or why they couldn't be read.",
    permission: "teach",
    method: "POST",
    path: "/v1/classes/{id}/workplace/checks",
    input: z.object({ id: z.uuid().describe("Class id") }),
  },
  {
    name: "class_workplace_events",
    title: "Manual events of a class's workplace lab",
    description:
      "The scenario's manual events (name and title) a trainer can send to the whole class, and how many workplace sessions run now.",
    permission: "teach",
    method: "GET",
    path: "/v1/classes/{id}/workplace/events",
    input: z.object({ id: z.uuid().describe("Class id") }),
  },
  {
    name: "fire_class_workplace_event",
    title: "Send a manual event to the class",
    description:
      "Fires one manual scenario event (by name from class_workplace_events) in every running workplace session of the class, e.g. a new mail arriving. With queue: true it is also kept for the learners without a running session and fired right after their next session start (it waits up to 7 days, ADR 0557). Each learner's result: fired, no session, failed, queued or already queued. Audit-logged. Ask the user first, naming the event, the number of sessions and whether it is kept for the others.",
    permission: "teach",
    method: "POST",
    path: "/v1/classes/{id}/workplace/events/{name}",
    input: z.object({
      id: z.uuid().describe("Class id"),
      name: z
        .string()
        .regex(/^[a-z0-9][a-z0-9_-]{0,39}$/)
        .describe("The event's name"),
      queue: z.boolean().optional().describe("Also keep it for learners without a running session (default false)"),
    }),
    dangerous: true,
  },
  {
    name: "check_class_workplace_learner",
    title: "Check one learner's workplace lab now",
    description:
      "Reads the scenario checks now in one learner's running workplace session (projectId from class_workplace) and keeps the run in their check history (ADR 0557).",
    permission: "teach",
    method: "POST",
    path: "/v1/classes/{id}/workplace/checks/{projectId}",
    input: z.object({
      id: z.uuid().describe("Class id"),
      projectId: z.uuid().describe("The learner's copy (project id)"),
    }),
  },
  {
    name: "lab_workplace_history",
    title: "A learner's workplace check history",
    description:
      "The stored runs of a workplace lab project's scenario checks, newest first, each with what changed since the run before, and the class events kept for its next session (waiting, sent, failed, dropped, expired or cancelled). For the project's owner and the class's trainers (ADR 0557). Page back with `before` (the `next` of the page before).",
    permission: "learn",
    method: "GET",
    path: "/v1/lab-projects/{id}/workplace-history",
    query: ["before", "limit"],
    input: z.object({
      id: z.uuid().describe("Project id"),
      before: z.number().int().min(1).optional().describe("Only runs older than this id"),
      limit: z.number().int().min(1).max(50).optional().describe("How many, 1 to 50 (20 when left out)"),
    }),
  },
  {
    name: "cancel_class_workplace_event",
    title: "Cancel a waiting class event",
    description:
      "Cancels a class event waiting for one learner's next session (its id from lab_workplace_history's queued list). Audit-logged.",
    permission: "teach",
    method: "DELETE",
    path: "/v1/classes/{id}/workplace/queued/{queuedId}",
    input: z.object({ id: z.uuid().describe("Class id"), queuedId: z.uuid().describe("The waiting event's id") }),
  },
];
