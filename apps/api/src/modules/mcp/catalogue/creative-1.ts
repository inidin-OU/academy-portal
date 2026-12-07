/** The creative tools, part 1 of 3, in the catalogue's order. */
import { z } from "zod";
import {
  CreateClassRoom,
  CreateCreativeArtifact,
  CreateCreativeBoard,
  CreateCreativeSpace,
  CreativeBoardElement,
  CreativeBoardFile,
  CreativeDateInput,
  CreativeProjectInput,
  InviteCreativeMember,
  RenameCreativeVersion,
  RunLabFilesRequest,
  SaveCreativeVersion,
  ShareCreativeArtifact,
  UpdateCreativeArtifact,
  UpdateCreativeBoard,
  UpdateCreativeMember,
  UpdateCreativeSpace,
} from "@academy/contracts";
import type { ToolSpec } from "../tools.js";
import { id, confirm, learn, teach, revision, scope, room, work, project } from "./creative-fields.js";

export const creativeTools1: ToolSpec[] = [
  // ── Rooms, members, dates and class links ──────────────────────────────────
  {
    name: "creative_access",
    title: "Creative Space access",
    permission: learn,
    method: "GET",
    path: "/v1/creative/access",
    input: scope,
    query: ["scope"],
    description:
      "Whether Creative Space is switched on for me in a scope, and whether I may manage it, teach (open class rooms) or take part.",
  },
  // The platform's own Creative Space (its switch and trainers) is the admin console's (ADR 0450).
  {
    name: "set_creative_space_enabled",
    title: "Switch Creative Space on or off",
    permission: "manageOrg",
    method: "PUT",
    path: "/v1/creative/settings",
    input: scope.extend({ enabled: z.boolean() }),
    description:
      "Switch Creative Space on or off for my organisation (scope organisation, administrators). Switching it off hides every room until it is on again.",
  },
  {
    name: "list_creative_rooms",
    title: "My Creative Space rooms",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces",
    input: scope,
    query: ["scope"],
    description:
      "The rooms I belong to or am invited to: kind, my role (owner, trainer, student, viewer), state and member count.",
  },
  {
    name: "my_creative_canvases",
    title: "My canvases across rooms",
    permission: learn,
    method: "GET",
    path: "/v1/creative/canvases",
    input: scope,
    query: ["scope"],
    description:
      "The canvases of all my class rooms: my own, each class's and my groups' (a trainer: all groups), with their room, board and project.",
  },
  {
    name: "create_creative_room",
    title: "Create a Creative Space room",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces",
    input: CreateCreativeSpace,
    description:
      "Create a room I own: personal (just me) or group (I invite others); individual and class rooms need a trainer. A class's room is opened with open_class_room instead.",
  },
  {
    name: "open_class_room",
    title: "Open a class's room",
    permission: teach,
    method: "POST",
    path: "/v1/creative/classes/{id}/space",
    input: CreateClassRoom.extend({ id: id("Class") }),
    description:
      "Open the Creative Space room of a class I teach. Everyone in the class becomes a member at once and stays one while in the class. A class has one room.",
  },
  {
    name: "get_creative_room",
    title: "A Creative Space room",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}",
    input: room,
    description:
      "A room with its settings and members (member ids, names, roles); an invitation shows the room without its members until accepted.",
  },
  {
    name: "update_creative_room",
    title: "Change a room",
    permission: learn,
    method: "PATCH",
    path: "/v1/creative/spaces/{id}",
    input: UpdateCreativeSpace.extend({ id: id("Room") }),
    description:
      "Owners and trainers: rename, describe, archive or reopen the room, set its default way of working (open, closed, groups) and whether learners may use the canvas assistant.",
  },
  {
    name: "accept_creative_invitation",
    title: "Accept a room invitation",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/accept",
    input: room,
    description: "Accept my invitation to a room; only do this when the user wants to join it.",
  },
  {
    name: "invite_to_creative_room",
    title: "Invite someone to a room",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/members",
    input: InviteCreativeMember.extend({ id: id("Room") }),
    description:
      "Owners and trainers: invite a person of the same area by exact email address with a role; they must accept. People of a linked class join through the class instead.",
  },
  {
    name: "update_creative_member",
    title: "Change or remove a room member",
    permission: learn,
    method: "PATCH",
    path: "/v1/creative/spaces/{id}/members/{memberId}",
    input: UpdateCreativeMember.extend({ id: id("Room"), memberId: id("Member") }),
    description:
      "Owners and trainers: change a member's role, or remove them with active: false (they would have to be invited again). The owner and people from a linked class can't be changed here.",
  },
  {
    name: "creative_room_class",
    title: "A room's class link",
    permission: teach,
    method: "GET",
    path: "/v1/creative/spaces/{id}/class-source",
    input: room,
    description: "Which class a room takes its members from, and the classes I could link it to.",
  },
  {
    name: "link_creative_room_class",
    title: "Link a room to a class",
    permission: teach,
    method: "PUT",
    path: "/v1/creative/spaces/{id}/class-source",
    input: z.object({
      id: id("Room"),
      classId: z.uuid().nullable().describe("The class whose members join the room; null unlinks it (members stay)"),
    }),
    description:
      "Link an organisation room to a class I teach: everyone in the class becomes a member at once. null unlinks the class.",
  },
  {
    name: "creative_room_dates",
    title: "A room's dates",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/dates",
    input: room,
    description: "Consultations, walkthroughs, deadlines and other dates of a room, with links and notes.",
  },
  {
    name: "add_creative_room_date",
    title: "Add a date to a room",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/dates",
    input: CreativeDateInput.extend({ id: id("Room") }),
    description:
      "Owners and trainers: add a consultation, walkthrough, deadline or other date, optionally for one project.",
  },
  {
    name: "update_creative_room_date",
    title: "Change a room's date",
    permission: learn,
    method: "PUT",
    path: "/v1/creative/spaces/{id}/dates/{dateId}",
    input: CreativeDateInput.extend({ id: id("Room"), dateId: id("Date") }),
    description: "Owners and trainers: replace a date's details (send all fields).",
  },
  {
    name: "delete_creative_room_date",
    title: "Delete a room's date",
    permission: learn,
    method: "DELETE",
    path: "/v1/creative/spaces/{id}/dates/{dateId}",
    input: z.object({ id: id("Room"), dateId: id("Date"), confirm }),
    dangerous: true,
    description: "Owners and trainers: delete a date from the room.",
  },

  // ── Canvases and boards ────────────────────────────────────────────────────
  {
    name: "creative_room_canvases",
    title: "A room's canvases and boards",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/canvases",
    input: room,
    description:
      "The canvases of a class room I may see (my own, the class's, my groups'; trainers all) and the trainer's boards. Opening it the first time sets up my own canvas.",
  },
  {
    name: "create_creative_board",
    title: "Set up a board",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/boards",
    input: CreateCreativeBoard.extend({ id: id("Room") }),
    description:
      "Owners and trainers: set up a board: person (everyone gets their own copy), class (one shared canvas), or presentation (everyone reads; writerIds or everyoneAdds may add).",
  },
  {
    name: "update_creative_board",
    title: "Change or remove a board",
    permission: learn,
    method: "PATCH",
    path: "/v1/creative/spaces/{id}/boards/{boardId}",
    input: UpdateCreativeBoard.extend({ id: id("Room"), boardId: id("Board") }),
    description:
      "Owners and trainers: rename a board or set who adds to a presentation board. archived: true removes the board for good (its canvases are kept for the record); ask the user before that.",
  },
  {
    name: "get_creative_canvas",
    title: "Read a canvas",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/artifacts/{artifactId}/board",
    input: work.extend({
      revision: z
        .number()
        .int()
        .nonnegative()
        .optional()
        .describe("The revision I already have; when it is still current the scene is left out"),
    }),
    query: ["revision"],
    description:
      "A canvas (a whiteboard draft) as an Excalidraw scene: its elements, pictures, revision and whether I may edit it. Read it before changing anything on it.",
  },
  {
    name: "save_creative_canvas_elements",
    title: "Change a canvas",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/artifacts/{artifactId}/board",
    input: z.object({
      id: id("Room"),
      artifactId: id("Canvas (whiteboard draft)"),
      elements: z
        .array(CreativeBoardElement)
        .max(10000)
        .describe("Only the elements to add or change, each a complete Excalidraw element"),
      files: z
        .record(z.string(), CreativeBoardFile)
        .default({})
        .describe("Pictures the elements show, keyed by their file id (PNG, JPEG or WebP data URLs up to 2 MiB)"),
    }),
    description:
      "Add, change or delete elements on a canvas. Read it with get_creative_canvas first. Elements must keep Excalidraw's format: a changed element keeps its id and gets a higher version and a new versionNonce; isDeleted: true removes it; new elements need unique ids. The higher version wins, and elements someone else changed meanwhile come back in conflicts. Mark parts I draw as an AI with customData.ai: \"made\"; that mark can't be taken off.",
  },

  // ── Work (drafts), kept states and sharing ─────────────────────────────────
  {
    name: "list_creative_work",
    title: "Work in a room",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/artifacts",
    input: room,
    description:
      "The drafts I may see in a room (documents, links, files, canvases, diagrams, work logs), with owner, revision and whether I may edit them.",
  },
  {
    name: "create_creative_work",
    title: "Start a draft",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/artifacts",
    input: CreateCreativeArtifact.extend({ id: id("Room") }),
    description:
      "Start a new draft of my own in a room (document, link, file, whiteboard canvas, mermaid diagram, work log or canvas document), optionally in a project; the project's way of working decides who sees it.",
  },
  {
    name: "get_creative_work",
    title: "Read a draft",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/artifacts/{artifactId}",
    input: work,
    description: "A draft with its content, files, sharing and revision.",
  },
  {
    name: "update_creative_work",
    title: "Change a draft",
    permission: learn,
    method: "PATCH",
    path: "/v1/creative/spaces/{id}/artifacts/{artifactId}",
    input: UpdateCreativeArtifact.extend({ id: id("Room"), artifactId: id("Draft") }),
    description:
      "Rename, archive (owner) or replace the content of a draft. Read it first for its revision. content by kind: document {text}, link {url}, mermaid {format: 1, source, renderer}, work log {entries}. Canvases change with save_creative_canvas_elements; a document opened in the shared editor can't be changed here.",
  },
  {
    name: "delete_creative_work",
    title: "Delete a draft",
    permission: learn,
    method: "DELETE",
    path: "/v1/creative/spaces/{id}/artifacts/{artifactId}",
    input: z.object({ id: id("Room"), artifactId: id("Draft"), revision, confirm }),
    dangerous: true,
    description:
      "Move one of my drafts to my trash: I can restore it in the portal for 30 days; then it is deleted for good with its files. A room's canvas is not kept: deleting it starts it afresh.",
  },
  {
    name: "share_creative_work",
    title: "Share a draft",
    permission: learn,
    method: "PUT",
    path: "/v1/creative/spaces/{id}/artifacts/{artifactId}/sharing",
    input: ShareCreativeArtifact.extend({ id: id("Room"), artifactId: id("Draft") }),
    description:
      "Owner: set who sees or edits a draft: private or the whole room (as viewer or editor), plus single members. Replaces the current sharing.",
  },
  {
    name: "creative_work_versions",
    title: "Kept states of a draft",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/artifacts/{artifactId}/versions",
    input: work,
    description: "The kept (fixed) states of a draft, newest first, with number, name and revision.",
  },
  {
    name: "save_creative_version",
    title: "Keep a state of a draft",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/artifacts/{artifactId}/versions",
    input: SaveCreativeVersion.extend({ id: id("Room"), artifactId: id("Draft") }),
    description:
      "Keep the draft as it stands now as a fixed state (optionally named). On a canvas, elementIds keeps only those parts. Kept states are what is shared for review and submitted.",
  },
  {
    name: "rename_creative_version",
    title: "Name a kept state",
    permission: learn,
    method: "PATCH",
    path: "/v1/creative/spaces/{id}/artifacts/{artifactId}/versions/{versionId}",
    input: RenameCreativeVersion.extend({ id: id("Room"), artifactId: id("Draft"), versionId: id("Kept state") }),
    description:
      "Give a kept state a name, or change it (an empty name removes it). Only the name changes, never the state.",
  },
  {
    name: "get_creative_version",
    title: "Read a kept state",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/artifacts/{artifactId}/versions/{versionId}",
    input: work.extend({ versionId: id("Kept state") }),
    description: "A kept state's content, its files and the work embedded in it.",
  },
  {
    name: "run_creative_code_tile",
    title: "Run a canvas code tile",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/artifacts/{artifactId}/lab-runs",
    input: RunLabFilesRequest.extend({ id: id("Room"), artifactId: id("Canvas") }),
    description:
      "Run the files of a code tile on a canvas I may see, as myself and within my own lab limits (not for free learners yet). Returns a queued run; read its result with creative_code_tile_run.",
  },
  {
    name: "creative_code_tile_run",
    title: "A code tile's run",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/artifacts/{artifactId}/lab-runs/{runId}",
    input: work.extend({ runId: id("Run") }),
    description: "State, output and errors of a code tile run I started.",
  },

  // ── Projects, tasks, groups and material ───────────────────────────────────
  {
    name: "list_creative_projects",
    title: "Projects in a room",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/projects",
    input: room,
    description: "A room's projects with briefing, due date, way of working and material kit.",
  },
  {
    name: "create_creative_project",
    title: "Create a project",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/projects",
    input: CreativeProjectInput.extend({ id: id("Room") }),
    description:
      "Owners and trainers: create a project with a briefing, due date, way of working (open, closed, groups) and optionally a material kit version.",
  },
  {
    name: "get_creative_project",
    title: "A project",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/projects/{projectId}",
    input: project,
    description:
      "A project with its tasks (reviewer, due date) and the submissions I may see, with their state and feedback.",
  },
];
