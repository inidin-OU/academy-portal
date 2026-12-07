/** The files tools, part 2 of 2, in the catalogue's order. */
import { z } from "zod";
import {
  CopyCreativeAssets,
  Locale,
  ReportSpec,
  SampleMyVoiceRequest,
  TrainingReportRequest,
  ownedCourseExports,
  textLocales,
} from "@academy/contracts";
import type { ToolSpec } from "../tools.js";
import {
  id,
  confirm,
  paid,
  empty,
  learn,
  teach,
  admin,
  LIMIT,
  aiMade,
  file,
  fileName,
  PICTURE,
  FILE_TYPE,
} from "./files-fields.js";

export const filesTools2: ToolSpec[] = [
  {
    name: "delete_mentoring_file",
    title: "Delete a mentoring file",
    permission: learn,
    method: "DELETE",
    path: "/v1/mentoring/workspaces/{id}/files/{fileId}",
    input: z.object({ id: id("Workspace"), fileId: id("File"), confirm }),
    dangerous: true,
    description:
      "Move a file of a mentoring workspace to the trash (it leaves the chat message too): the one who shared it, or the mentor. The one who shared it and the one who deleted it restore it in the portal for 30 days.",
  },
  {
    name: "booking_calendar_file",
    title: "A booking as calendar file",
    permission: learn,
    method: "GET",
    path: "/v1/bookings/{id}/ics",
    input: z.object({ id: id("Booking") }),
    description: "A mentoring appointment of mine as an iCalendar (.ics) event, to add to a calendar.",
  },

  // ── Community board and support tickets ────────────────────────────────
  {
    name: "upload_community_file",
    title: "Upload a picture or attachment for the board",
    permission: learn,
    method: "POST",
    path: "/v1/community/areas/{id}/files",
    input: z.object({
      aiGenerated: aiMade,
      id: id("Community area"),
      fileName: fileName("File name with its extension"),
      contentType: z
        .enum([
          "image/png",
          "image/jpeg",
          "image/webp",
          "image/gif",
          "application/pdf",
          "text/plain",
          "text/csv",
          "application/zip",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          "application/vnd.oasis.opendocument.text",
        ])
        .optional()
        .describe(
          "The file's type (pictures and PDFs are checked by their first bytes); anything else is kept as a plain download",
        ),
      file: file("The file (at most 10 MB in the portal)"),
    }),
    fileBody: { field: "file", contentType: "application/octet-stream", sizeHeader: "x-file-size" },
    headers: { "x-ai-generated": "aiGenerated", "x-file-name": "fileName", "x-file-type": "contentType" },
    description: `Upload a picture or attachment for a post in a community area I may write in; answers the file's id to attach to the post. It stays mine alone until a post with it is sent. ${LIMIT}`,
  },
  {
    name: "community_file",
    title: "Download a board file",
    permission: learn,
    method: "GET",
    path: "/v1/community/files/{id}",
    input: z.object({ id: id("Community file") }),
    description: "A picture or attachment of a community post I may see (or my own, not yet posted).",
  },
  {
    name: "attach_ticket_file",
    title: "Attach a file to my ticket message",
    permission: learn,
    method: "POST",
    path: "/v1/tickets/{id}/messages/{messageId}/files",
    input: z.object({
      id: id("Ticket"),
      messageId: id("My message in the ticket"),
      fileName: fileName("File name, e.g. Screenshot.png"),
      contentType: FILE_TYPE,
      file: file("The file (at most 10 MB in the portal)"),
    }),
    fileBody: { field: "file", contentType: "application/octet-stream" },
    headers: { "x-filename": "fileName", "x-file-type": "contentType" },
    description: `Attach a file to a message of mine in a support ticket; the support side sees it at once, so attach only what the person agreed to send. ${LIMIT}`,
  },
  {
    name: "ticket_file",
    title: "Download a ticket's file",
    permission: learn,
    method: "GET",
    path: "/v1/tickets/{id}/files/{fileId}",
    input: z.object({ id: id("Ticket"), fileId: id("File") }),
    description:
      "A file attached to a support ticket I may read. PDFs and pictures keep their type, anything else comes as application/octet-stream.",
  },

  // ── Creative Space ─────────────────────────────────────────────────────
  {
    name: "upload_creative_file",
    title: "Upload a file to a draft or canvas",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/artifacts/{artifactId}/assets",
    input: z.object({
      aiGenerated: aiMade,
      id: id("Room"),
      artifactId: id("Draft or canvas"),
      revision: z.number().int().positive().describe("The draft's current revision (from get_creative_work)"),
      fileName: fileName("File name with its extension"),
      contentType: z
        .enum(["image/png", "image/jpeg", "image/webp", "application/pdf", "application/octet-stream"])
        .optional()
        .describe(
          "PNG, JPEG, WebP and PDF are checked by their first bytes; anything else as application/octet-stream (default)",
        ),
      file: file("The file (at most 50 MB in the portal)"),
    }),
    fileBody: { field: "file", contentType: "application/octet-stream", sizeHeader: "x-file-size" },
    headers: {
      "x-ai-generated": "aiGenerated",
      "x-file-name": "fileName",
      "x-file-type": "contentType",
      "x-creative-revision": "revision",
    },
    description: `Add a file to a draft or canvas I may edit; answers the draft with the file's id (to place it as a tile with save_creative_canvas_elements). The room's and draft's storage limits apply. ${LIMIT}`,
  },
  {
    name: "copy_creative_files",
    title: "Copy files between canvases",
    permission: learn,
    method: "POST",
    path: "/v1/creative/spaces/{id}/artifacts/{artifactId}/assets/copy",
    input: CopyCreativeAssets.extend({ id: id("Room"), artifactId: id("Target draft or canvas") }),
    description:
      "Copy files of other drafts or canvases of the same room into this one, when their tiles are copied over; answers old id → new id. Files already here stay themselves.",
  },
  {
    name: "creative_file",
    title: "Download a draft's file",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/artifacts/{artifactId}/assets/{assetId}",
    input: z.object({ id: id("Room"), artifactId: id("Draft or canvas"), assetId: id("File") }),
    description: "A file of a draft or canvas I may read.",
  },
  {
    name: "creative_review_file",
    title: "Download a file of a kept state",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/reviews/{versionId}/assets/{assetId}",
    input: z.object({ id: id("Room"), versionId: id("Kept state"), assetId: id("File") }),
    description: "A file as it was in a kept state shared for review (see get_creative_review).",
  },
  {
    name: "creative_kit_export",
    title: "Packing or shipping list as CSV",
    permission: learn,
    method: "GET",
    path: "/v1/creative/spaces/{id}/projects/{projectId}/kit/export",
    input: z.object({
      id: id("Room"),
      projectId: id("Project"),
      kind: z
        .enum(["packing", "shipping"])
        .describe(
          "packing: materials for the whole class; shipping: one line per participant with their postal address",
        ),
      lang: z.enum(textLocales).optional().describe("Language of the column names (default en)"),
    }),
    query: ["kind", "lang"],
    description:
      "A project's material kit as CSV, for the room's trainers. The shipping list holds participants' postal addresses and every read is on record: fetch it only when the person needs to ship kits.",
  },
  {
    name: "course_kit_export",
    title: "A course's packing or shipping list as CSV",
    permission: teach,
    method: "GET",
    path: "/v1/courses/{id}/kit/export",
    input: z.object({
      id: id("Course"),
      kind: z
        .enum(["packing", "shipping"])
        .describe(
          "packing: materials for all participants; shipping: one line per participant with their postal address",
        ),
      lang: z.enum(textLocales).optional().describe("Language of the column names (default en)"),
    }),
    query: ["kind", "lang"],
    description:
      "A course's material kit as CSV, for trainers. The shipping list holds participants' postal addresses: only the course's own trainers (who made it or teach a class it is assigned to) and administrators get it, and every read is on record: fetch it only when the person needs to ship kits.",
  },

  // ── My own: account, certificates, Pro ─────────────────────────────────
  {
    name: "upload_my_photo",
    title: "Upload my profile photo",
    permission: learn,
    method: "PUT",
    path: "/v1/me/avatar",
    input: z.object({ contentType: PICTURE, file: file("The photo (JPEG, PNG or WebP, at most 2 MB)") }),
    fileBody: { field: "file" },
    description: `Set or replace my profile photo; the old one is removed. Who sees it follows my profile's settings. ${LIMIT}`,
  },
  {
    name: "voice_sample",
    title: "Hear a read-aloud voice",
    permission: learn,
    method: "POST",
    path: "/v1/me/voice/sample",
    input: SampleMyVoiceRequest.extend({ confirm: paid }),
    dangerous: true,
    description:
      "One short sentence in my language spoken with a voice (the given one, else mine), as audio, to choose a voice before set_my_voice. It spends a little of the AI budget (the organisation's, or the platform's for platform accounts): say so and ask first.",
  },
  {
    name: "certificate_pdf",
    title: "A certificate as PDF",
    permission: learn,
    method: "GET",
    path: "/v1/certificates/{id}/pdf",
    input: z.object({
      id: id("Certificate"),
      locale: Locale.optional().describe("Language (default: the reader's, else the person's)"),
    }),
    query: ["locale"],
    description: "A training certificate as PDF from its template, for its holder and those who may see it.",
  },
  {
    name: "my_data_export",
    title: "Export my data",
    permission: learn,
    method: "GET",
    path: "/v1/me/export",
    input: empty,
    description:
      "Everything the organisation keeps about me (GDPR access and portability), as JSON, including my conversations with the companion. The export is recorded.",
  },
  {
    name: "owned_course_download",
    title: "Download my own course",
    permission: learn,
    method: "GET",
    path: "/v1/me/owned-courses/{id}/export/{format}",
    input: z.object({
      id: id("My course"),
      format: z
        .enum(ownedCourseExports)
        .describe(
          "script.pdf, slides.pdf, quizzes.pdf, solutions.pdf, cards.tsv (flashcards), archive.zip or cmi5.zip",
        ),
    }),
    description:
      "A course of my own from the course factory as a file to keep, also after Pro ends; an organisation's course only if it allows downloads.",
  },
  {
    name: "pro_planner_calendar",
    title: "My study plan as calendar file",
    permission: learn,
    method: "GET",
    path: "/v1/pro/planner.ics",
    input: empty,
    description: "My Pro study blocks as an iCalendar (.ics) file with reminders, for my own calendar.",
  },
  {
    name: "pro_deck_export",
    title: "A flashcard deck for Anki",
    permission: learn,
    method: "GET",
    path: "/v1/pro/decks/{id}/export",
    input: z.object({ id: id("Deck") }),
    description: "A Pro flashcard deck as tab-separated text (front and back, one card per line), to import into Anki.",
  },
  {
    name: "upload_pro_document",
    title: "Add a document to my Pro library",
    permission: learn,
    method: "POST",
    path: "/v1/pro/documents",
    input: z.object({
      fileName: fileName("File name with its extension, e.g. Notes.md"),
      file: file("The document (at most 20 MB in the portal)"),
    }),
    fileBody: { field: "file", contentType: "application/octet-stream" },
    headers: { "x-file-name": "fileName" },
    description: `Add a document of mine (Markdown or text; PDF, Word, PowerPoint, Excel, HTML, CSV and pictures where document reading is set up) that my Pro companion may quote from; at most 50 documents. ${LIMIT}`,
  },

  // ── People and reports ─────────────────────────────────────────────────
  {
    name: "external_training_file",
    title: "Download training evidence",
    permission: learn,
    method: "GET",
    path: "/v1/external-trainings/{id}/file",
    input: z.object({ id: id("Evidence") }),
    description:
      "The file of a piece of external training evidence (a certificate of attendance, say), for the person, their reviewers and HR.",
  },
  {
    name: "export_report_csv",
    title: "Export a report as CSV",
    permission: learn,
    method: "POST",
    path: "/v1/reports/run/export",
    input: z.object(ReportSpec.shape),
    description:
      "The same report as run_report, as CSV for a spreadsheet; only the people I may report on. The export is recorded.",
  },
  {
    name: "export_training_report_csv",
    title: "Export a training report as CSV",
    permission: learn,
    method: "POST",
    path: "/v1/reports/training/export",
    input: TrainingReportRequest,
    description:
      "The same report as training_report, as CSV for a spreadsheet; only the people I may report on. The export is recorded.",
  },

  // ── Administration ─────────────────────────────────────────────────────
  {
    name: "upload_organisation_logo",
    title: "Upload the organisation's logo",
    permission: admin,
    method: "PUT",
    path: "/v1/admin/organisation/logo",
    input: z.object({ contentType: PICTURE, file: file("The logo (JPEG, PNG or WebP, at most 2 MB)") }),
    fileBody: { field: "file" },
    description: `Set or replace the organisation's logo on its page and in the portal; the old one is removed. ${LIMIT}`,
  },
  {
    name: "upload_portal_logo",
    title: "Upload the portal's own logo",
    permission: admin,
    method: "PUT",
    path: "/v1/admin/branding/logo",
    input: z.object({
      contentType: PICTURE,
      file: file("The logo for the portal's menu (JPEG, PNG or WebP, at most 2 MB)"),
    }),
    fileBody: { field: "file" },
    description: `Set or replace the logo the organisation's portal shows in place of the platform's, while its portal design is switched on; without one the logo of its public page is used. ${LIMIT}`,
  },
  {
    name: "knowledge_document_original",
    title: "A knowledge document's original",
    permission: admin,
    method: "GET",
    path: "/v1/admin/knowledge/documents/{id}/original",
    input: z.object({ id: id("Knowledge document") }),
    description:
      "The original file of a knowledge document, fetched live through its connector (not kept by the portal). Reading it is recorded; only connectors that can fetch originals.",
  },
  {
    name: "teams_app_package",
    title: "The Microsoft Teams app package",
    permission: admin,
    method: "GET",
    path: "/v1/admin/msteams/package",
    input: empty,
    description:
      "The organisation's Teams app as ZIP, to upload in the Teams admin centre (Manage apps → Upload new app) after save_teams_app.",
  },
];
