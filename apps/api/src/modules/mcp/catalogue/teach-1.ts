/** The teach tools, part 1 of 5, in the catalogue's order. */
import { z } from "zod";
import {
  AcknowledgePolicyRequest,
  AnswerCheckpoint,
  CheckoutVoucherRequest,
  GenerateCoverRequest,
  InvoicePaymentRequest,
  LiveTutorSettingsRequest,
  PreviewVideoRequest,
  RateCourseRequest,
  StockCoverRequest,
  StockSearchQuery,
  SubmitQuizAttempt,
  UpdateKitPackage,
} from "@academy/contracts";
import { id, confirm, paid, empty, learn, teach } from "./teach-fields.js";
import type { ToolSpec } from "../tools.js";

export const teachTools1: ToolSpec[] = [
  // ── Courses: cover, preview, versions, sources, ratings, material ──────────
  {
    name: "remove_course_cover",
    title: "Remove a course cover",
    permission: teach,
    method: "DELETE",
    path: "/v1/courses/{id}/cover",
    input: z.object({ id: id("Course") }),
    description:
      "Take the cover picture off a course. A new one is uploaded in the app, picked from a photo library or made with AI.",
  },
  {
    name: "image_sources",
    title: "Where cover pictures can come from",
    permission: teach,
    method: "GET",
    path: "/v1/images/sources",
    input: empty,
    description: "Which photo libraries and AI picture generators the organisation has connected, for course covers.",
  },
  {
    name: "search_stock_photos",
    title: "Search a photo library",
    permission: teach,
    method: "GET",
    path: "/v1/images/search",
    input: StockSearchQuery,
    query: ["provider", "q", "page", "locale"],
    description:
      "Search a connected photo library (from image_sources) for a course cover; returns photo ids, thumbnails and authors.",
  },
  {
    name: "set_cover_from_stock",
    title: "Use a library photo as cover",
    permission: teach,
    method: "POST",
    path: "/v1/courses/{courseId}/cover/stock",
    input: StockCoverRequest.extend({
      courseId: id("Course"),
      id: StockCoverRequest.shape.id.describe("Photo id from search_stock_photos"),
    }),
    description: "Make a photo found with search_stock_photos the course's cover, credited to its photographer.",
  },
  {
    name: "generate_cover_draft",
    title: "Make a cover picture with AI",
    permission: teach,
    method: "POST",
    path: "/v1/courses/{id}/cover/generate",
    input: GenerateCoverRequest.extend({ id: id("Course"), confirm: paid }),
    dangerous: true,
    description:
      "Have the organisation's picture generator (from image_sources) draw a cover from a description. It is billed to the organisation's provider account; ask before calling. The result is a draft: show it, then take_cover_draft makes it the cover.",
  },
  {
    name: "take_cover_draft",
    title: "Take the AI cover draft",
    permission: teach,
    method: "POST",
    path: "/v1/courses/{id}/cover/draft",
    input: z.object({
      id: id("Course"),
      generator: z.string().max(40).optional().describe("Name shown in the AI mark, e.g. FLUX.2"),
    }),
    description: "Make the drafted AI picture the course's cover, marked as AI-generated.",
  },
  {
    name: "set_course_preview_video",
    title: "Set a course's preview video",
    permission: teach,
    method: "PUT",
    path: "/v1/courses/{id}/preview-video",
    input: PreviewVideoRequest.extend({ id: id("Course") }),
    description: "Pick one of the course's ready videos as its preview (null removes it).",
  },
  {
    name: "course_versions",
    title: "Versions of a course",
    permission: teach,
    method: "GET",
    path: "/v1/courses/{id}/versions",
    input: z.object({ id: id("Course") }),
    description: "The published versions of a course, newest first, with who published them and what changed.",
  },
  {
    name: "get_course_version",
    title: "A course version",
    permission: teach,
    method: "GET",
    path: "/v1/courses/{id}/versions/{number}",
    input: z.object({ id: id("Course"), number: z.number().int().min(1).describe("Version number") }),
    description: "What the course held at one version: its sections and lessons.",
  },
  {
    name: "course_sources",
    title: "Where a course's lessons came from",
    permission: teach,
    method: "GET",
    path: "/v1/courses/{id}/sources",
    input: z.object({ id: id("Course") }),
    description: "Each lesson's source documents from the knowledge base, and whether a document changed since.",
  },
  {
    name: "confirm_lesson_current",
    title: "Mark a lesson up to date",
    permission: teach,
    method: "POST",
    path: "/v1/courses/{id}/lessons/{lessonId}/confirm-current",
    input: z.object({ id: id("Course"), lessonId: id("Lesson") }),
    description:
      "Say an outdated lesson is current again (it was updated by hand or needs no change); its freshness alerts close.",
  },
  {
    name: "apply_lesson_revision",
    title: "Apply a drafted lesson revision",
    permission: teach,
    method: "POST",
    path: "/v1/lesson-revisions/{id}/apply",
    input: z.object({ id: id("Revision") }),
    description:
      "Replace the lesson's text with a revision drafted by revise_lesson_from_sources. Show the revision to the person first.",
  },
  {
    name: "dismiss_lesson_revision",
    title: "Discard a drafted lesson revision",
    permission: teach,
    method: "POST",
    path: "/v1/lesson-revisions/{id}/dismiss",
    input: z.object({ id: id("Revision") }),
    description: "Throw away a drafted revision; the lesson stays as it is.",
  },
  {
    name: "course_policy_confirmations",
    title: "Who confirmed a course's policies",
    permission: teach,
    method: "GET",
    path: "/v1/courses/{id}/policies",
    input: z.object({ id: id("Course") }),
    description:
      "For each policy lesson of a course: who confirmed which version and who still has to (course makers and administrators).",
  },
  {
    name: "course_ratings",
    title: "Ratings of a course",
    permission: [teach, "manageOrg"],
    method: "GET",
    path: "/v1/courses/{id}/ratings",
    input: z.object({ id: id("Course") }),
    description: "Average stars, the distribution and the comments learners left, without names.",
  },
  {
    name: "set_course_material",
    title: "Set a course's material kit",
    permission: teach,
    method: "PUT",
    path: "/v1/courses/{id}/material",
    input: z.object({
      id: id("Course"),
      kitVersionId: z.uuid().nullable().describe("Kit version from the kits list; null removes it"),
    }),
    description: "Choose the material kit learners of a course need (its cost is the trainer's planning figure).",
  },
  {
    name: "teaching_demand",
    title: "What learners ask for",
    permission: teach,
    method: "GET",
    path: "/v1/teaching/demand",
    input: empty,
    description: "Topics people wished to learn and found no course for, counted anonymously from 5 people on.",
  },

  // ── Courses: the learner's side ─────────────────────────────────────────────
  {
    name: "course_material",
    title: "A course's material kit",
    permission: learn,
    method: "GET",
    path: "/v1/courses/{id}/material",
    input: z.object({ id: id("Course") }),
    description: "The material kit a course needs, if any: title and price figure.",
  },
  {
    name: "course_kit",
    title: "A course's material kit and packages",
    permission: learn,
    method: "GET",
    path: "/v1/courses/{id}/kit",
    input: z.object({ id: id("Course") }),
    description:
      "The kit a course sends its participants: items and instructions; trainers also see the packing list, every package's state and the cost, a learner their own package.",
  },
  {
    name: "update_course_kit_package",
    title: "Update a course kit package",
    permission: learn,
    method: "PUT",
    path: "/v1/courses/{id}/kit/packages/{userId}",
    input: UpdateKitPackage.extend({ id: id("Course"), userId: id("Participant (person)") }),
    description:
      "Trainers mark a participant's package open or sent; a learner marks their own package received, or reports a problem (describe what is missing or broken).",
  },
  {
    name: "my_course_notes",
    title: "My notes in a course",
    permission: learn,
    method: "GET",
    path: "/v1/courses/{id}/notes",
    input: z.object({ id: id("Course") }),
    description: "The notes I took in one course, in course order.",
  },
  {
    name: "my_course_path",
    title: "My path through a course",
    permission: learn,
    method: "GET",
    path: "/v1/courses/{id}/path",
    input: z.object({ id: id("Course") }),
    description:
      "The adaptive path through a course for me: what to review, what comes next, and my mastery of its skills.",
  },
  {
    name: "my_course_rating",
    title: "My rating of a course",
    permission: learn,
    method: "GET",
    path: "/v1/courses/{id}/rating",
    input: z.object({ id: id("Course") }),
    description: "The stars and comment I gave a course, and whether I may rate it yet.",
  },
  {
    name: "rate_course",
    title: "Rate a course",
    permission: learn,
    method: "PUT",
    path: "/v1/courses/{id}/rating",
    input: RateCourseRequest.extend({ id: id("Course") }),
    description: "Rate a finished course with 1–5 stars and an optional comment. Only with the person's own rating.",
  },
  {
    name: "start_course_placement",
    title: "Start a course's entry check",
    permission: learn,
    method: "POST",
    path: "/v1/courses/{id}/diagnostic",
    input: z.object({ id: id("Course") }),
    description:
      "Start a short placement check from the course's quiz questions; returns the first question for answer_diagnostic. Let the person answer each question themselves.",
  },
  {
    name: "reset_my_course_progress",
    title: "Start a course over (trainers)",
    permission: teach,
    method: "DELETE",
    path: "/v1/courses/{id}/my-progress",
    input: z.object({ id: id("Course"), confirm }),
    dangerous: true,
    description:
      "For trainers trying their course as a learner: delete their own progress, quiz and lab attempts, notes and rating in it.",
  },
  {
    name: "buy_course",
    title: "Buy a course",
    permission: learn,
    method: "POST",
    path: "/v1/courses/{id}/checkout",
    input: CheckoutVoucherRequest.extend({ id: id("Course"), confirm: paid }),
    dangerous: true,
    description:
      "Start buying a paid course (with an optional voucher code). Returns the payment page link for the person to open and pay themselves. waiver: true only when the person has agreed that access starts at once and the right of withdrawal ends with it; where the course says waiverConfirmations, waiver is their express consent to supply starting before the 14 days end and waiverAcknowledged: true only when they also acknowledged losing the right of withdrawal once it begins. Show the price and ask before calling.",
  },
  {
    name: "book_course_on_invoice",
    title: "Book a course on invoice",
    permission: learn,
    method: "POST",
    path: "/v1/courses/{id}/invoice",
    input: InvoicePaymentRequest.extend({ id: id("Course"), confirm: paid }),
    dangerous: true,
    description:
      "Book a paid course to be paid by bank transfer: an invoice goes to the billing address given. Only where payment_options offers invoices. waiver: true only when the person has agreed that access starts at once and the right of withdrawal ends with it; where the course says waiverConfirmations, waiver is their express consent to supply starting before the 14 days end and waiverAcknowledged: true only when they also acknowledged losing the right of withdrawal once it begins. Show the price and ask before calling.",
  },
  {
    name: "live_tutor_state",
    title: "A course's live tutor",
    permission: learn,
    method: "GET",
    path: "/v1/courses/{id}/live-tutor",
    input: z.object({ id: id("Course") }),
    description:
      "Whether the course has an AI video tutor I can talk to, and my minutes left today. Talking to it happens in the app.",
  },
  {
    name: "set_course_language",
    title: "Make a course a language course",
    permission: teach,
    method: "PATCH",
    path: "/v1/courses/{id}/language",
    input: z.object({
      id: id("Course"),
      language: z
        .object({
          target: z
            .string()
            .regex(/^[a-z]{2}(-[A-Z]{2})?$/)
            .describe("The language taught, e.g. es or en-GB"),
          instruction: z
            .string()
            .regex(/^[a-z]{2}$/)
            .describe("The language it explains in"),
          level: z.enum(["A1", "A2", "B1", "B2", "C1", "C2"]).describe("CEFR level"),
        })
        .nullable(),
    }),
    description:
      "Say which language a course teaches, the language it explains in and its CEFR level (null: not a language course). Spoken questions (listen, dictation, repeat, speak, role play) take their language from their own field.",
  },
  {
    name: "live_tutor_settings",
    title: "Live tutor settings",
    permission: teach,
    method: "GET",
    path: "/v1/courses/{id}/live-tutor/settings",
    input: z.object({ id: id("Course") }),
    description: "A course's AI video tutor: on or off, avatar, voice, language and minute limits.",
  },
  {
    name: "set_live_tutor_settings",
    title: "Set up a course's live tutor",
    permission: teach,
    method: "PUT",
    path: "/v1/courses/{id}/live-tutor/settings",
    input: LiveTutorSettingsRequest.extend({ id: id("Course") }),
    description:
      "Switch a course's AI video tutor (LiveAvatar) on or off and choose avatar, voice, language and minute limits. When on, the course material is handed to LiveAvatar, and learners' minutes are billed to the organisation's LiveAvatar account.",
  },
  {
    name: "live_tutor_avatars",
    title: "Live tutor avatars",
    permission: teach,
    method: "GET",
    path: "/v1/live-tutor/avatars",
    input: z.object({
      token: z.number().int().min(1).max(1000).optional().describe("Page"),
      own: z.enum(["1", "0"]).optional().describe("1: only the organisation's own avatars"),
    }),
    query: ["token", "own"],
    description: "Avatars for the live tutor from the organisation's LiveAvatar account.",
  },
  {
    name: "live_tutor_voices",
    title: "Live tutor voices",
    permission: teach,
    method: "GET",
    path: "/v1/live-tutor/voices",
    input: z.object({
      token: z.number().int().min(1).max(1000).optional().describe("Page"),
      own: z.enum(["1", "0"]).optional(),
    }),
    query: ["token", "own"],
    description: "Voices for the live tutor from the organisation's LiveAvatar account.",
  },

  // ── Lessons: quizzes, checkpoints, policies, progress, assignments ───────────
  {
    name: "start_quiz_attempt",
    title: "Start a quiz attempt",
    permission: learn,
    method: "POST",
    path: "/v1/learning-objects/{id}/attempts/start",
    input: z.object({ id: id("Quiz lesson") }),
    description:
      "Start (or continue) a timed, shuffled or drawn quiz: its questions and the deadline. Present the questions; the person answers them. Other quizzes have no start (quiz_start_not_needed): answer them directly.",
  },
  {
    name: "submit_quiz_attempt",
    title: "Hand in quiz answers",
    permission: learn,
    method: "POST",
    path: "/v1/learning-objects/{id}/attempts",
    input: SubmitQuizAttempt.extend({
      id: id("Quiz lesson"),
    }),
    description:
      "Hand in the person's own answers to a quiz (sessionId from start_quiz_attempt when the quiz has one); returns the score. Never choose answers for them.",
  },
  {
    name: "answer_video_checkpoint",
    title: "Answer a question in a video",
    permission: learn,
    method: "POST",
    path: "/v1/learning-objects/{id}/checkpoints/{checkpointId}/answer",
    input: AnswerCheckpoint.extend({
      id: id("Video lesson"),
      checkpointId: z.string().min(1).max(64).describe("Checkpoint id from the lesson"),
    }),
    description: "Send the person's own answer to a checkpoint question in a video. Never answer for them.",
  },
  {
    name: "confirm_policy",
    title: "Confirm a policy",
    permission: learn,
    method: "POST",
    path: "/v1/learning-objects/{id}/acknowledge",
    input: AcknowledgePolicyRequest.extend({ id: id("Policy lesson") }),
    description:
      "Record that the person read and accepts a policy (it is kept with the text's version). Only when the person says so themselves.",
  },
  {
    name: "my_policy_confirmations",
    title: "My confirmations of a policy",
    permission: learn,
    method: "GET",
    path: "/v1/learning-objects/{id}/acknowledgements",
    input: z.object({ id: id("Policy lesson") }),
    description: "When I confirmed a policy, which version, and whether the text changed since.",
  },
];
