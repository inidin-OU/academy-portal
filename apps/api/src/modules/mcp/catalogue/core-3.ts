/** The core tools, part 3 of 7, in the catalogue's order. */
import { z } from "zod";
import {
  AddClassMembersRequest,
  AvatarScene,
  TranslateCourseRequest,
  TranslateLessonRequest,
  TranslateTextRequest,
  CreateClassRequest,
  CreateVideoRequest,
  InsertVideoRequest,
  UpdateClassRequest,
  VideoProvider,
} from "@academy/contracts";
import type { ToolSpec } from "../tools.js";
import { id, confirm, empty } from "./core-fields.js";

export const coreTools3: ToolSpec[] = [
  {
    name: "list_media_library",
    title: "List the Studio media library",
    description:
      "All recordings of the organisation (videos and sound-only), newest first: title, kind, status, duration, and the course item each one is used in (usedIn, or null when unused).",
    method: "GET",
    path: "/v1/videos",
    permission: "teach",
    input: empty,
  },
  {
    name: "insert_media_into_course",
    title: "Put a recording into a course",
    description:
      "Add a recording from the Studio library to a course section as a new video item. A recording that is already used in a course is copied and processed again for the new place.",
    method: "POST",
    path: "/v1/videos/{videoId}/insert",
    permission: "teach",
    input: z.object({ videoId: id("recording"), ...InsertVideoRequest.shape }),
  },
  {
    name: "create_video",
    title: "Create a video lesson slot",
    description:
      "Create a video asset for a lesson. Its file is uploaded in the portal (Teach → course), or with upload_video_source for a short clip (sizeBytes must be its exact size); captions can be set with set_video_captions.",
    method: "POST",
    path: "/v1/videos",
    permission: "teach",
    input: CreateVideoRequest,
  },
  {
    name: "get_video",
    title: "Get a video",
    description: "A video's processing status, renditions, captions and transcript availability.",
    method: "GET",
    path: "/v1/videos/{videoId}",
    permission: "learn",
    input: z.object({ videoId: id("video") }),
  },
  {
    name: "set_video_captions",
    title: "Set video captions",
    description:
      'Replace a video\'s captions with WebVTT text (starts with "WEBVTT"). Also feeds transcript search and the AI assistant.',
    method: "PUT",
    path: "/v1/videos/{videoId}/captions",
    permission: "teach",
    input: z.object({ videoId: id("video"), vtt: z.string().min(6).max(5_000_000) }),
    rawBody: { field: "vtt", contentType: "text/vtt" },
  },
  {
    name: "reprocess_video",
    title: "Reprocess a video",
    description: "Run transcoding and transcription again for a video.",
    method: "POST",
    path: "/v1/videos/{videoId}/reprocess",
    permission: "teach",
    input: z.object({ videoId: id("video") }),
  },
  {
    name: "search_transcripts",
    title: "Search video transcripts",
    description: "Find moments in videos where something is said.",
    method: "GET",
    path: "/v1/search",
    permission: "learn",
    input: z.object({ q: z.string().min(2).max(200), limit: z.number().int().min(1).max(50).optional() }),
    query: ["q", "limit"],
  },

  {
    name: "list_ai_avatars",
    title: "List AI video avatars",
    description:
      "Avatars of the organisation's connected AI video provider (heygen or synthesia), for create_ai_video. HeyGen pages with next as token; ownership private lists the organisation's own avatars. Synthesia has no list API: this is a stock selection.",
    method: "GET",
    path: "/v1/ai-video/{provider}/avatars",
    permission: "teach",
    input: z.object({
      provider: VideoProvider,
      ownership: z.enum(["public", "private"]).optional(),
      token: z.string().optional(),
    }),
    query: ["ownership", "token"],
  },
  {
    name: "list_ai_video_jobs",
    title: "List AI video jobs",
    description:
      "AI video jobs (avatar videos, templates, Video Agent, translations, dubbing) with their status; finished ones list the imported media library videos.",
    method: "GET",
    path: "/v1/ai-video/jobs",
    permission: "teach",
    input: empty,
  },
  {
    name: "create_ai_video",
    title: "Make an AI avatar video",
    description:
      "Have the organisation's HeyGen or Synthesia account make an avatar video from scenes (avatarId, optional voiceId, script). It is billed to the organisation's provider account and imported into the media library when done, marked as AI-generated. Synthesia test: true makes a free watermarked video.",
    method: "POST",
    path: "/v1/ai-video/jobs",
    permission: "teach",
    input: z.object({
      provider: VideoProvider,
      title: z.string().min(1).max(200),
      language: z.string().min(2).max(8).optional(),
      scenes: z.array(AvatarScene).min(1).max(50),
      aspectRatio: z.enum(["16:9", "9:16", "1:1", "4:5"]).optional(),
      test: z.boolean().optional(),
      confirm: z
        .literal(true)
        .describe(
          "Must be true: this costs credits at the provider. Show the user the scenes and ask before setting it.",
        ),
    }),
    fixedBody: { kind: "video" },
    dangerous: true,
  },
  {
    name: "translation_languages",
    title: "List translation languages",
    description:
      "Source and target languages of the organisation's DeepL account (codes like DE, EN-GB, PT-BR) and which support formality.",
    method: "GET",
    path: "/v1/translate/languages",
    permission: "teach",
    input: empty,
  },
  {
    name: "translate_text",
    title: "Translate a text",
    description:
      "Translate a text with the organisation's DeepL key (uses its characters). markdown: true keeps code blocks, inline code and links intact. source null detects the language.",
    method: "POST",
    path: "/v1/translate/text",
    permission: "teach",
    input: TranslateTextRequest,
  },
  {
    name: "translate_lesson",
    title: "Translate a lesson",
    description:
      "Translate a lesson (reading text, quiz questions and explanations, lab instructions, video questions) with DeepL. mode copy adds the translation as a new lesson at the end of its section; replace overwrites the lesson's text. Code, tests and answer keys are kept.",
    method: "POST",
    path: "/v1/learning-objects/{lessonId}/translate",
    permission: "teach",
    input: z.object({ lessonId: id("lesson"), ...TranslateLessonRequest.shape }),
  },
  {
    name: "translate_course",
    title: "Copy a course into another language",
    description:
      "Start a DeepL translation of a whole course: a new draft course with translated title, description, sections, lesson texts and quizzes; videos are copied with translated subtitles. Runs in the background; check get_course_translations.",
    method: "POST",
    path: "/v1/courses/{courseId}/translate",
    permission: "teach",
    input: z.object({ courseId: id("course"), ...TranslateCourseRequest.shape }),
  },
  {
    name: "get_course_translations",
    title: "Course translations",
    description: "Translations started for a course, with their status and the new course's id when done.",
    method: "GET",
    path: "/v1/courses/{courseId}/translations",
    permission: "teach",
    input: z.object({ courseId: id("course") }),
  },
  // ── Classes ─────────────────────────────────────────────────────────────
  {
    name: "list_classes",
    title: "List classes",
    description: "Classes with learner, teacher and course counts.",
    method: "GET",
    path: "/v1/classes",
    permission: "teach",
    input: empty,
  },
  {
    name: "create_class",
    title: "Create a class",
    description: "Create a class (a group of learners with their teachers).",
    method: "POST",
    path: "/v1/classes",
    permission: "teach",
    input: CreateClassRequest,
  },
  {
    name: "get_class",
    title: "Get a class",
    description: "A class with its members and assigned courses (with due dates).",
    method: "GET",
    path: "/v1/classes/{classId}",
    permission: "teach",
    input: z.object({ classId: id("class") }),
  },
  {
    name: "update_class",
    title: "Rename a class",
    description: "Change a class's name or description.",
    method: "PATCH",
    path: "/v1/classes/{classId}",
    permission: "teach",
    input: z.object({ classId: id("class"), ...UpdateClassRequest.shape }),
  },
  {
    name: "delete_class",
    title: "Delete a class",
    description: "Delete a class with its memberships and assignments. People and their progress stay.",
    method: "DELETE",
    path: "/v1/classes/{classId}",
    permission: "teach",
    input: z.object({ classId: id("class"), confirm }),
    dangerous: true,
  },
  {
    name: "add_class_members",
    title: "Add people to a class",
    description: "Add people (by id, see list_people) to a class as learners or teachers.",
    method: "POST",
    path: "/v1/classes/{classId}/members",
    permission: "teach",
    input: z.object({ classId: id("class"), ...AddClassMembersRequest.shape }),
  },
  {
    name: "remove_class_member",
    title: "Remove someone from a class",
    description: "Remove a person from a class. Their account and progress stay.",
    method: "DELETE",
    path: "/v1/classes/{classId}/members/{userId}",
    permission: "teach",
    input: z.object({ classId: id("class"), userId: id("person") }),
  },
  {
    name: "class_progress",
    title: "Class progress",
    description:
      "Learners × assigned courses: percent complete, completion date and overdue flags, plus last activity.",
    method: "GET",
    path: "/v1/classes/{classId}/progress",
    permission: "teach",
    input: z.object({ classId: id("class") }),
  },

  // ── Learning (as myself) ────────────────────────────────────────────────
  {
    name: "get_course_package",
    title: "A course for offline use",
    description:
      "A course for keeping on the device (ADR 0345), page by page: the first page (cursor 0) has the outline, my progress and path and the course's files; every page has lessons with their content and what they show (video with transcript and captions, presentation, diagram, whiteboard) and signed links to download. Call again with nextCursor until it is null. Send the etag of an earlier call as since: unchanged means nothing changed. SCORM, external content, labs and live sessions are named, not packed. The outline lists deep dives and choices under branchPoints; with branches 1 their lessons are packed too, after the main path, each with wayId and branchPointId (its own etag).",
    method: "GET",
    path: "/v1/courses/{courseId}/package",
    permission: "learn",
    query: ["cursor", "since", "branches"],
    input: z.object({
      courseId: id("course"),
      cursor: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("nextCursor of the page before; 0 or none for the first page"),
      since: z.string().max(64).optional().describe("The etag of an earlier call"),
      branches: z
        .enum(["0", "1"])
        .optional()
        .describe("1: also the lessons of deep dives and of the ways of choices, after the main path"),
    }),
  },
  {
    name: "my_plan",
    title: "My learning plan for today",
    description: "Reviews due and next lessons, based on what I already know.",
    method: "GET",
    path: "/v1/me/plan",
    permission: "learn",
    input: empty,
  },
  {
    name: "my_mastery",
    title: "My topic mastery",
    description: "How well I know each topic.",
    method: "GET",
    path: "/v1/me/mastery",
    permission: "learn",
    input: empty,
  },
  {
    name: "my_badges",
    title: "My badges",
    description: "Open Badges earned by completing courses.",
    method: "GET",
    path: "/v1/me/badges",
    permission: "learn",
    input: empty,
  },
  {
    name: "course_access_state",
    title: "Can I open a course",
    description: "Whether I have access to a course, my enrollment and the latest order status.",
    method: "GET",
    path: "/v1/courses/{courseId}/access",
    permission: "learn",
    input: z.object({ courseId: id("course") }),
  },
  {
    name: "join_free_course",
    title: "Join a free catalog course",
    description: "Enroll myself in a free course from the public catalog.",
    method: "POST",
    path: "/v1/courses/{courseId}/enroll",
    permission: "learn",
    input: z.object({ courseId: id("course") }),
  },

  // ── My studies: what a student's own agent needs ─────────────────────────
  {
    name: "my_courses",
    title: "My courses",
    description:
      "All my courses in one list: state active (in progress or not started), done (finished, still open to review) or archived (no longer open to me, e.g. my assignment ended), with percent done, due date, when I last worked on it, the next lesson to continue with (nextLearningObjectId on the main path; for a course with deep dives or choices nextStep, which can be a way's lesson when only a choice is open) and how many notes I have in it. Use get_course for a course's lessons and their content.",
    method: "GET",
    path: "/v1/me/courses",
    permission: "learn",
    input: empty,
  },
  {
    name: "my_notes",
    title: "My notes",
    description:
      "Every note I took, in all my courses, course by course and lesson by lesson: the text (doc, as rich-text JSON), the course and lesson titles, and where in the lesson it was taken (slide from 0, or positionMs in a video). Only I see my notes.",
    method: "GET",
    path: "/v1/me/notes",
    permission: "learn",
    input: empty,
  },
  {
    name: "add_note",
    title: "Add a note to a lesson",
    description:
      "Writes a note on a lesson (learning object) of a course I take, as plain text (one paragraph per line). Optionally pin it to a slide (from 0) of a presentation or a moment (positionMs) of a video.",
    method: "POST",
    path: "/v1/notes",
    permission: "learn",
    input: z.object({
      learningObjectId: id("lesson (learning object)"),
      text: z.string().trim().min(1).max(20_000).describe("The note, plain text"),
      slide: z.number().int().min(0).max(10_000).optional().describe("Slide, counted from 0"),
      positionMs: z.number().int().min(0).optional().describe("Moment in the video, in milliseconds"),
    }),
  },
  {
    name: "edit_note",
    title: "Edit a note",
    description: "Replaces the text of one of my notes (plain text, one paragraph per line).",
    method: "PATCH",
    path: "/v1/notes/{noteId}",
    permission: "learn",
    input: z.object({ noteId: id("note"), text: z.string().trim().min(1).max(20_000).describe("The new text") }),
  },
  {
    name: "delete_note",
    title: "Delete a note",
    description: "Deletes one of my notes for good.",
    method: "DELETE",
    path: "/v1/notes/{noteId}",
    permission: "learn",
    input: z.object({ noteId: id("note"), confirm }),
    dangerous: true,
  },
  {
    name: "my_classes",
    title: "My classes",
    description:
      "The classes I belong to (as learner or teacher): name, description, teachers' names, how many learners and courses.",
    method: "GET",
    path: "/v1/me/classes",
    permission: "learn",
    input: empty,
  },
  {
    name: "get_my_class",
    title: "One of my classes",
    description:
      "A class I belong to: its courses with my own progress, due dates and whether they're overdue; its teachers; and fellow learners (name and picture only, and their ids, e.g. to start a group with add_group_member).",
    method: "GET",
    path: "/v1/me/classes/{classId}",
    permission: "learn",
    input: z.object({ classId: id("class") }),
  },
  {
    name: "my_downloads",
    title: "My downloads",
    description:
      "Every file I have from my courses (handouts), the live sessions I took part in or registered for, and my mentoring workspaces: name, size, date, source and a download path. Course and live-session paths are links that work for a while; mentoring files need my sign-in.",
    method: "GET",
    path: "/v1/me/resources",
    permission: "learn",
    input: empty,
  },
  {
    name: "ask_trainer",
    title: "Ask the trainers about a lesson",
    description:
      "Sends a question about a lesson to the course's trainers (and the teachers of my class); the answer arrives in my messages. Optionally say which slide (from 0) or video moment (positionMs) it is about.",
    method: "POST",
    path: "/v1/learning-objects/{learningObjectId}/questions",
    permission: "learn",
    input: z.object({
      learningObjectId: id("lesson (learning object)"),
      text: z.string().trim().min(1).max(10_000).describe("The question"),
      slide: z.number().int().min(0).max(10_000).optional(),
      positionMs: z.number().int().min(0).optional(),
    }),
  },
];
