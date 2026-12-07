/** The creative tools, part 2 of 3, in the catalogue's order. */
import { z } from "zod";
import {
  AnswerCreativePerception,
  CreateCreativeFeedback,
  CreateCreativePerception,
  CreateCreativeVariant,
  CreativeTaskInput,
  CreativeVersionGrant,
  KitInput,
  ReviewCreativeSubmission,
  SetCreativeGroups,
  SubmitCreativeTask,
  UpdateCreativeProject,
  UpdateCreativeTask,
  UpdateKitPackage,
  KitPlace,
  ImportMaterials,
  MaterialCatalogSettings,
  MaterialEntryInput,
  MaterialLinkLookup,
  textLocales,
} from "@academy/contracts";
import type { ToolSpec } from "../tools.js";
import {
  id,
  confirm,
  own,
  final,
  learn,
  teach,
  revision,
  room,
  version,
  project,
  submission,
  test,
} from "./creative-fields.js";

export const creativeTools2: ToolSpec[] = [
  {
    name: "update_creative_project",
    title: "Change a project",
    permission: learn,
    method: "PATCH",
    path: "/v1/creative/spaces/{id}/projects/{projectId}",
    input: UpdateCreativeProject.extend({ id: id("Room"), projectId: id("Project") }),
    description:
      "Owners and trainers: replace a project's title, briefing, due date and archived state (read it first for its revision); optionally its way of working, gallery and kit.",
  },
  {
    name: "add_creative_task",
    title: "Add a task to a project",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/projects/{projectId}/tasks",
    input: CreativeTaskInput.extend({ id: id("Room"), projectId: id("Project") }),
    description:
      "Owners and trainers: add a task with a description, due date and the member who reviews its submissions.",
  },
  {
    name: "update_creative_task",
    title: "Change a task",
    permission: learn,
    method: "PATCH",
    path: "/v1/creative/spaces/{id}/projects/{projectId}/tasks/{taskId}",
    input: UpdateCreativeTask.extend({ id: id("Room"), projectId: id("Project"), taskId: id("Task") }),
    description:
      "Owners and trainers: replace a task's title, description, due date, reviewer and whether it is closed (read the project first for the task's revision).",
  },
  {
    name: "creative_project_groups",
    title: "A project's groups",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/projects/{projectId}/groups",
    input: project,
    description: "The groups of a project that works in groups, with their members.",
  },
  {
    name: "set_creative_project_groups",
    title: "Set a project's groups",
    permission: learn,
    method: "PUT",
    path: "/v1/creative/spaces/{id}/projects/{projectId}/groups",
    input: SetCreativeGroups.extend({ id: id("Room"), projectId: id("Project") }),
    description:
      "Owners and trainers: set all groups of a project at once (names and member ids); each member is in at most one group.",
  },
  {
    name: "creative_project_kit",
    title: "A project's material kit",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/projects/{projectId}/kit",
    input: project,
    description:
      "The project's material kit; trainers see the packing list, every package's state and cost, learners their own package.",
  },
  {
    name: "update_creative_kit_package",
    title: "Update a kit package",
    permission: learn,
    method: "PUT",
    path: "/v1/creative/spaces/{id}/projects/{projectId}/kit/packages/{memberId}",
    input: UpdateKitPackage.extend({ id: id("Room"), projectId: id("Project"), memberId: id("Member") }),
    description:
      "Trainers mark a member's package open or sent; a learner marks their own package received, or reports a problem (describe what is missing or broken).",
  },
  {
    name: "list_material_kits",
    title: "Material kits",
    permission: teach,
    method: "GET",
    path: "/v1/kits",
    input: z.object({}),
    description:
      "My organisation's material kits: bill of materials per person, cost, instructions, current version and the courses that use them.",
  },
  {
    name: "create_material_kit",
    title: "Create a material kit",
    permission: teach,
    method: "POST",
    path: "/v1/kits",
    input: KitInput,
    description:
      "Create a material kit: the items each participant gets (quantity, unit, optional price, shop link, picture), instructions and shipping cost. delivery: package (the trainer sends one to each participant) or self (participants get the things themselves; they see the shop links and reference prices).",
  },
  {
    name: "update_material_kit",
    title: "Change a material kit",
    permission: teach,
    method: "PUT",
    path: "/v1/kits/{id}",
    input: KitInput.extend({ id: id("Kit") }),
    description:
      "Save a new version of a kit (send all fields). Projects and courses keep the version they took until someone picks the new one.",
  },
  {
    name: "archive_material_kit",
    title: "Archive a material kit",
    permission: teach,
    method: "PATCH",
    path: "/v1/kits/{id}",
    input: z.object({ id: id("Kit"), archived: z.boolean() }),
    description: "Archive a kit so it is no longer offered for new projects and courses, or bring it back.",
  },
  {
    name: "material_kit_places",
    title: "Where kits are used",
    permission: teach,
    method: "GET",
    path: "/v1/kits/places",
    input: z.object({}),
    description:
      "My organisation's courses and the projects of rooms I teach, each with the kit (and version) it uses now, its participants and how many packages are open, sent, received or have a problem.",
  },
  {
    name: "attach_material_kit",
    title: "Attach a material kit",
    permission: teach,
    method: "POST",
    path: "/v1/kits/{id}/attach",
    input: KitPlace.extend({ id: id("Kit") }),
    description:
      "Use a kit's current version in a course (courseId) or in a project of a room I teach (spaceId and projectId); it replaces the kit the place used before.",
  },
  {
    name: "detach_material_kit",
    title: "Take a material kit off",
    permission: teach,
    method: "POST",
    path: "/v1/kits/{id}/detach",
    input: KitPlace.extend({ id: id("Kit") }),
    description:
      "Stop using this kit in a course (courseId) or a room's project (spaceId and projectId); packages already recorded stay.",
  },
  {
    name: "material_catalog",
    title: "Material catalog",
    permission: [teach, "manageOrg"],
    method: "GET",
    path: "/v1/material-catalog",
    input: z.object({ archived: z.enum(["0", "1"]).optional().describe("1: also archived entries (administrators)") }),
    description:
      "My organisation's material catalog: the things kits can hold (name, unit, optional price, category) and whether trainers may also type their own (freeInput). While it has no entries, any name goes.",
  },
  {
    name: "set_material_free_input",
    title: "Allow or stop own materials",
    permission: "manageOrg",
    method: "PUT",
    path: "/v1/material-catalog/settings",
    input: MaterialCatalogSettings,
    description:
      "Whether trainers may put things into kits that the catalog doesn't list. Off needs at least one entry; kits then hold only catalog entries.",
  },
  {
    name: "add_material",
    title: "Add a thing to the material catalog",
    permission: "manageOrg",
    method: "POST",
    path: "/v1/material-catalog/entries",
    input: MaterialEntryInput,
    description:
      "Add a thing kits can hold: name (unique in the catalog), unit, optional price per unit in cents, note, category, a shop's page (link) and a picture (from upload_material_picture or material_from_link).",
  },
  {
    name: "update_material",
    title: "Change a material catalog entry",
    permission: "manageOrg",
    method: "PUT",
    path: "/v1/material-catalog/entries/{id}",
    input: MaterialEntryInput.extend({ id: id("Catalog entry") }),
    description: "Change an entry of the material catalog (send all fields). Kits already saved keep their lines.",
  },
  {
    name: "archive_material",
    title: "Archive a material catalog entry",
    permission: "manageOrg",
    method: "PATCH",
    path: "/v1/material-catalog/entries/{id}",
    input: z.object({ id: id("Catalog entry"), archived: z.boolean() }),
    description: "Stop offering an entry for new kit lines, or offer it again.",
  },
  {
    name: "standard_materials",
    title: "The standard material list",
    permission: [teach, "manageOrg"],
    method: "GET",
    path: "/v1/material-catalog/standard",
    input: z.object({ lang: z.enum(textLocales).optional().describe("Language of the names and units (default en)") }),
    description:
      "The platform's standard list of materials (paper, pens, paints, craft and office things and more) in one language, each marked taken when the catalog has it already.",
  },
  {
    name: "import_default_materials",
    title: "Take things from the standard material list",
    permission: "manageOrg",
    method: "POST",
    path: "/v1/material-catalog/import",
    input: ImportMaterials,
    description:
      "Add things from the standard list to the catalog in one language: the chosen ids, or all of some categories, or all of it; names already there are skipped.",
  },
  {
    name: "material_from_link",
    title: "Read a shop's page for a material",
    permission: [teach, "manageOrg"],
    method: "POST",
    path: "/v1/material-pictures/from-link",
    input: MaterialLinkLookup,
    description:
      "Read a shop's page once: its title, its price where the page states one, and its picture, copied to the platform (the answer's picture goes into a kit line or catalog entry). Many big shops refuse such reads; then only some or none of it comes back.",
  },

  // ── Submissions ────────────────────────────────────────────────────────────
  {
    name: "submit_creative_task",
    title: "Submit work for a task",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/projects/{projectId}/tasks/{taskId}/submissions",
    input: SubmitCreativeTask.extend({ id: id("Room"), projectId: id("Project"), taskId: id("Task"), confirm: own }),
    dangerous: true,
    description:
      "Hand in a kept state of my own draft for a task, to the task's current reviewer, with an optional reflection. A submission is the person's own work: submit only on their explicit decision, never on my own initiative. Use a fresh requestId (a new UUID); retrying with the same one does not submit twice.",
  },
  {
    name: "withdraw_creative_submission",
    title: "Withdraw a submission",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/projects/{projectId}/tasks/{taskId}/submissions/{submissionId}/withdraw",
    input: submission.extend({ revision, confirm }),
    dangerous: true,
    description:
      "Withdraw one of my submissions (read the project first for its revision); only on the person's decision.",
  },
  {
    name: "review_creative_submission",
    title: "Review a submission",
    permission: learn,
    method: "PATCH",
    path: "/v1/creative/spaces/{id}/projects/{projectId}/tasks/{taskId}/submissions/{submissionId}",
    input: ReviewCreativeSubmission.extend({
      id: id("Room"),
      projectId: id("Project"),
      taskId: id("Task"),
      submissionId: id("Submission"),
    }),
    description:
      "As the task's reviewer: accept a submission or ask for a revision, with written feedback. Record the reviewer's own decision and words.",
  },

  // ── Reviews, feedback, perception tests and copies ─────────────────────────
  {
    name: "creative_reviews",
    title: "Kept states shared for review",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/reviews",
    input: room,
    description:
      "Kept states in a room I may review (mine and those shared with me), with whether I may comment or copy them.",
  },
  {
    name: "get_creative_review",
    title: "A kept state for review",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/reviews/{versionId}",
    input: version,
    description: "A shared kept state with its content, files, feedback and (for its owner) its sharing.",
  },
  {
    name: "share_creative_version",
    title: "Share a kept state for review",
    permission: learn,
    method: "PUT",
    path: "/v1/creative/spaces/{id}/reviews/{versionId}/sharing",
    input: z.object({
      id: id("Room"),
      versionId: id("Kept state"),
      revision,
      spaceRead: z.boolean().default(false).describe("The whole room may read it"),
      spaceComment: z.boolean().default(false).describe("The whole room may comment (needs spaceRead)"),
      spaceDerive: z.boolean().default(false).describe("The whole room may copy it (needs spaceRead)"),
      members: z
        .array(CreativeVersionGrant)
        .max(200)
        .default([])
        .describe("Single members who may read, optionally comment or copy, until expiresAt"),
    }),
    description:
      "Owner: set who may read, comment on or copy one of my kept states. Replaces the current sharing; read get_creative_review first for its revision.",
  },
  {
    name: "add_creative_feedback",
    title: "Comment on a kept state",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/reviews/{versionId}/feedback",
    input: CreateCreativeFeedback.extend({ id: id("Room"), versionId: id("Kept state") }),
    description:
      "Leave feedback on a kept state I may comment on, optionally pinned to a place on the canvas or a region of a picture or PDF page. Write the person's own feedback.",
  },
  {
    name: "resolve_creative_feedback",
    title: "Resolve feedback",
    permission: learn,
    method: "PATCH",
    path: "/v1/creative/spaces/{id}/reviews/{versionId}/feedback/{feedbackId}",
    input: version.extend({ feedbackId: id("Feedback"), revision, resolved: z.boolean() }),
    description: "Mark feedback on my kept state (or my own comment) resolved, or open it again.",
  },
  {
    name: "creative_perception_tests",
    title: "Perception tests of a kept state",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/reviews/{versionId}/tests",
    input: version,
    description:
      "The perception tests on a kept state: questions others answer about how they see the work, before its intention is revealed.",
  },
  {
    name: "create_creative_perception_test",
    title: "Ask how others see my work",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/reviews/{versionId}/tests",
    input: CreateCreativePerception.extend({ id: id("Room"), versionId: id("Kept state") }),
    description:
      "On my own kept state: ask up to ten questions (free text or a 1–5 scale) and note my intention, which respondents see only after answering.",
  },
  {
    name: "get_creative_perception_test",
    title: "A perception test",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/reviews/{versionId}/tests/{testId}",
    input: test,
    description: "A perception test's questions, its responses and, once I answered (or own it), the intention.",
  },
  {
    name: "close_creative_perception_test",
    title: "Close or reopen a perception test",
    permission: learn,
    method: "PATCH",
    path: "/v1/creative/spaces/{id}/reviews/{versionId}/tests/{testId}",
    input: test.extend({ revision, closed: z.boolean() }),
    description: "Owner: stop or resume taking answers to a perception test.",
  },
  {
    name: "answer_creative_perception_test",
    title: "Answer a perception test",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/reviews/{versionId}/tests/{testId}/responses",
    input: AnswerCreativePerception.extend({
      id: id("Room"),
      versionId: id("Kept state"),
      testId: id("Perception test"),
      confirm: final,
    }),
    dangerous: true,
    description:
      "Send the person's own answers to every question of a perception test; then the author's intention is shown. Answers can't be changed afterwards, so never answer for them on my own.",
  },
  {
    name: "creative_copies",
    title: "Copies being made in a room",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/variants",
    input: room,
    description:
      "Copies of kept states into new drafts in a room: queued, working, done (with the new draft's id), failed or cancelled.",
  },
  {
    name: "copy_creative_version",
    title: "Copy a kept state into a new draft",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/reviews/{versionId}/variants",
    input: CreateCreativeVariant.extend({ id: id("Room"), versionId: id("Kept state") }),
    description:
      "Start a new draft of my own from a kept state I may copy (documents, links and files). Use a fresh requestId (a new UUID); the copy runs in the background, see creative_copies.",
  },
  {
    name: "cancel_creative_copy",
    title: "Cancel a copy",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/variants/{jobId}/cancel",
    input: room.extend({ jobId: id("Copy") }),
    description: "Cancel a copy that is still queued or working.",
  },
];
