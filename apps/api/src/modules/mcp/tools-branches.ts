import { z } from "zod";
import {
  CopyWayRequest,
  CreateBranchPointRequest,
  CreateWayRequest,
  SetClassBranchRequest,
  UpdateBranchPointRequest,
} from "@academy/contracts";
import type { ToolSpec } from "./tools.js";

const id = (what: string) => z.uuid().describe(`${what} id`);
const confirm = z.literal(true).describe("Must be true: ask the user before setting it.");

/** My progress in a course and my choices at its choices; the trainers' deep dives and choices (ADR 0559). */
export const branchTools: ToolSpec[] = [
  {
    name: "my_course_progress",
    title: "My progress in a course",
    description:
      "Which lessons I completed, where videos stopped, and the next lesson (nextLearningObjectId: on the main path; nextStep: for a course with deep dives or choices, with wayId and branchPointId when it is a way's lesson). The percent is of what counts for me: the main path and, at each choice, the ways I chose or completed (deep dives never count); branches lists my choices and completed ways per branch point.",
    method: "GET",
    path: "/v1/courses/{courseId}/progress",
    permission: "learn",
    input: z.object({ courseId: id("course") }),
  },
  {
    name: "choose_way",
    title: "Choose a way at a choice",
    description:
      "Choose a way (a module of a choice point, from get_course's branchPoints) or give the choice up (chosen: false). A choice takes as many ways as it needs: to switch, give one up first. Only on the person's explicit wish.",
    method: "PUT",
    path: "/v1/courses/{courseId}/ways/{wayId}/choice",
    permission: "learn",
    input: z.object({ courseId: id("course"), wayId: id("way (module)"), chosen: z.boolean() }),
  },
  {
    name: "add_branch_point",
    title: "Add a deep dive or a choice",
    description:
      "Branch off a course's main path after a lesson (anchorLearningObjectId) or at the end of a main-path module (null). kind deepening: one way, voluntary, never counts for progress, completion or certificates. kind choice: two ways or more, learners take minCount of them (1 when null) and only those count. Each way becomes a module: add its lessons with add_lesson – or give a way linkedCourseId to show another course of the organisation (no price, in no offer), frozen on its current version.",
    method: "POST",
    path: "/v1/courses/{courseId}/branch-points",
    permission: "teach",
    input: z.object({ courseId: id("course"), ...CreateBranchPointRequest.shape }),
  },
  {
    name: "update_branch_point",
    title: "Change a deep dive or a choice",
    description:
      "Move where it branches off (a main-path module, optionally after one of its lessons), rename a choice, or change how many ways a choice asks for. A changed count changes who has completed the course: publish with a change note.",
    method: "PATCH",
    path: "/v1/branch-points/{branchPointId}",
    permission: "teach",
    input: z.object({ branchPointId: id("branch point"), ...UpdateBranchPointRequest.shape }),
  },
  {
    name: "delete_branch_point",
    title: "Delete a deep dive or a choice",
    description:
      "Move every way of it (with its lessons) to the trash; each can be restored in the portal. Learners' progress is kept.",
    method: "DELETE",
    path: "/v1/branch-points/{branchPointId}",
    permission: "teach",
    input: z.object({ branchPointId: id("branch point"), confirm }),
    dangerous: true,
  },
  {
    name: "add_way",
    title: "Add a way to a choice",
    description:
      "Add a way (a module of its own) to a choice; a deep dive has one way only. Add its lessons with add_lesson.",
    method: "POST",
    path: "/v1/branch-points/{branchPointId}/ways",
    permission: "teach",
    input: z.object({ branchPointId: id("branch point"), ...CreateWayRequest.shape }),
  },
  {
    name: "convert_module",
    title: "Move a module on or off the main path",
    description:
      "to deepening: a main-path module becomes a deep dive at an anchor (anchorModuleId, optionally anchorLearningObjectId). to main: a way goes onto the main path after its point's module. Answers whose completion changes; with dryRun nothing changes – run it first and tell the user.",
    method: "POST",
    path: "/v1/modules/{moduleId}/convert",
    permission: "teach",
    input: z.object({
      moduleId: id("module"),
      to: z.enum(["main", "deepening"]),
      anchorModuleId: z.uuid().optional().describe("deepening: the main-path module it branches off"),
      anchorLearningObjectId: z
        .uuid()
        .nullable()
        .optional()
        .describe("deepening: after this lesson; null: at the module's end"),
      dryRun: z.boolean().optional().describe("only count whose completion would change"),
    }),
  },
  {
    name: "update_link",
    title: "Take over a linked course's newest version",
    description:
      "A way that shows another course (linkedCourseId) is frozen on one version of it. This takes over its newest version; answers whose completion changes. With dryRun nothing changes – run it first and tell the user.",
    method: "POST",
    path: "/v1/modules/{moduleId}/link-update",
    permission: "teach",
    input: z.object({ moduleId: id("way (module)"), dryRun: z.boolean().optional() }),
  },
  {
    name: "copy_way",
    title: "Copy a deep dive into another course",
    description:
      "Copy a deep dive or a way into another course of the organisation as a deep dive there (after a lesson, or at a module's end). Lessons are copied (videos as copies of their own); SCORM, other packages and live sessions are not and are named in the answer. A linked way is copied as the same link.",
    method: "POST",
    path: "/v1/modules/{moduleId}/copy-to",
    permission: "teach",
    input: z.object({ moduleId: id("deep dive or way (module)"), ...CopyWayRequest.shape }),
  },
  {
    name: "class_branches",
    title: "Deep dives and ways of a class's course",
    description:
      "For a course assigned to a class: its deep dives and the ways of its choices, each on or off for that class, with how many ways each choice needs.",
    method: "GET",
    path: "/v1/classes/{classId}/courses/{courseId}/branches",
    permission: "teach",
    input: z.object({ classId: id("class"), courseId: id("course") }),
  },
  {
    name: "set_class_branch",
    title: "Switch a deep dive or way on or off for a class",
    description:
      "Learners who reach the course only through this class don't see a way switched off; anyone who reaches it otherwise still does. A choice keeps at least as many ways on as it asks for (409 choice_needs_ways). Only on the user's explicit wish.",
    method: "PUT",
    path: "/v1/classes/{classId}/courses/{courseId}/branches",
    permission: "teach",
    input: z.object({ classId: id("class"), courseId: id("course"), ...SetClassBranchRequest.shape }),
  },
];
