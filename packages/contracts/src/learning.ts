/** Defines learning content, quiz question validation and grading rules. */
import { z } from "zod";
import { RichDoc, type RichNode } from "./presentations";
import { LIVE_FILE_TYPES } from "./live";
import type { CourseNextStep, CourseSummary } from "./api";
import { QuizQuestion, type PublicQuestion } from "./quiz-questions";
import { StagePicture } from "./lesson-pictures";
export {
  questionTypes,
  QuestionType,
  spokenQuestionTypes,
  practiceQuestionTypes,
  isPracticeQuestion,
  RoleplayCard,
  SpokenLanguage,
  QuizQuestion,
  type PublicQuestion,
  shuffled,
  toPublicQuestion,
  gradeQuestion,
} from "./quiz-questions";

/** Questions drawn from the organisation's question banks for each attempt. */
export const QuizDraw = z.object({ bankIds: z.array(z.uuid()).min(1).max(20), count: z.number().int().min(1).max(50) });
export type QuizDraw = z.infer<typeof QuizDraw>;

export const QuizContent = z
  .object({
    questions: z.array(QuizQuestion).max(50),
    passThreshold: z.number().min(0).max(1).default(0.7),
    /** Questions and options in a new order for every attempt. */
    shuffle: z.boolean().optional(),
    /** Time for an attempt, from its start on the server. */
    timeLimitSeconds: z
      .number()
      .int()
      .min(30)
      .max(6 * 3600)
      .nullable()
      .optional(),
    /** Attempts per learner (per round of a required training). */
    maxAttempts: z.number().int().min(1).max(100).nullable().optional(),
    /** Minutes to wait after an attempt that did not pass. */
    cooldownMinutes: z
      .number()
      .int()
      .min(1)
      .max(7 * 24 * 60)
      .nullable()
      .optional(),
    draw: QuizDraw.nullable().optional(),
  })
  .refine((q) => new Set(q.questions.map((x) => x.id)).size === q.questions.length, {
    message: "question ids must be unique",
    path: ["questions"],
  })
  .refine((q) => q.questions.length > 0 || !!q.draw, {
    message: "a quiz needs questions or questions drawn from a bank",
    path: ["questions"],
  });
export type QuizContent = z.infer<typeof QuizContent>;

/** An attempt is started on the server (questions drawn, order and clock fixed) when the quiz asks for any of this. */
export const quizNeedsStart = (q: Pick<QuizContent, "shuffle" | "timeLimitSeconds" | "draw">) =>
  !!(q.shuffle || q.timeLimitSeconds || q.draw);

/** In-video knowledge check: playback pauses at `atMs` until the learner answers. */
export const Checkpoint = z.object({
  id: z.string().min(1).max(64),
  atMs: z.number().int().min(0),
  question: QuizQuestion,
});
export type Checkpoint = z.infer<typeof Checkpoint>;

export const VideoContent = z.object({
  videoAssetId: z.uuid().optional(),
  /** Set when the video is the recording of a live session. */
  liveSessionId: z.uuid().optional(),
  checkpoints: z.array(Checkpoint).max(50).default([]),
});
export type VideoContent = z.infer<typeof VideoContent>;

/** A reading's content: its Markdown text and its own picture (ADR 0556, 0592). */
export const ReadingContent = z.object({
  body: z
    .string()
    .max(100_000)
    .default("")
    .describe(
      "The lesson's text in Markdown (ADR 0556): ## and ### headings, **bold**, *italic*, lists, > quotes, `code`, code blocks with their language (```python), tables and [links](https://…). A quote whose first line is [!NOTE], [!TIP], [!IMPORTANT], [!WARNING] or [!CAUTION] is a callout box (ADR 0592). HTML is shown as text; links other than https, http and mailto are dropped.",
    ),
  /** The reading's own picture above or beside its text (ADR 0592). */
  picture: StagePicture.optional().describe(
    "A picture of the course's lesson pictures shown above the text (top) or beside it (side), with its description.",
  ),
});
export type ReadingContent = z.infer<typeof ReadingContent>;

export interface PublicQuizContent {
  /** Empty when attempts are started on the server: the questions come with the start. */
  questions: PublicQuestion[];
  passThreshold: number;
  requiresStart?: boolean;
  timeLimitSeconds?: number | null;
  maxAttempts?: number | null;
  cooldownMinutes?: number | null;
}
export interface PublicCheckpoint {
  id: string;
  atMs: number;
  question: PublicQuestion;
}

export const SubmitQuizAttempt = z.object({
  /** Answers per question: option ids; for order questions in order; for match `optionId=right`; for number and text the one value. */
  answers: z.record(z.string(), z.array(z.string().max(500)).max(8)),
  /** The attempt started on the server, when the quiz asks for a start. */
  sessionId: z.uuid().optional(),
});

/** An attempt started on the server: its questions, and until when answers are taken. */
export interface QuizStart {
  sessionId: string;
  questions: PublicQuestion[];
  deadlineAt: string | null;
  attemptsLeft: number | null;
  /** The server's time when it answered: a countdown that doesn't trust the device's clock (ADR 0564). */
  serverNow?: string;
}
export type SubmitQuizAttempt = z.infer<typeof SubmitQuizAttempt>;

export interface QuestionResult {
  questionId: string;
  correct: boolean;
  correctOptionIds: string[];
  explanation: string;
}

export interface QuizAttemptResult {
  attemptId: string;
  score: number;
  passed: boolean;
  results: QuestionResult[];
  /** Attempts still allowed after this one; null without a limit. */
  attemptsLeft?: number | null;
  /** After a failed attempt with a pause: from when the next one may start; otherwise null. */
  retryAt?: string | null;
}

export const AnswerCheckpoint = z.object({ optionIds: z.array(z.string()).min(1).max(8) });
export type AnswerCheckpoint = z.infer<typeof AnswerCheckpoint>;

export const UpdateProgress = z.object({
  positionMs: z.number().int().min(0).optional(),
  completed: z.boolean().optional(),
});
export type UpdateProgress = z.infer<typeof UpdateProgress>;

export interface CourseProgress {
  courseId: string;
  /** Completed lessons of the course, ways of branch points included. */
  completedLearningObjectIds: string[];
  positions: Record<string, number>;
  /** The first lesson not done on the main path, as before deep dives and choices existed (older apps rely on it). */
  nextLearningObjectId: string | null;
  /** Of what counts for the person: the main path and, at each choice, the ways that count (ADR 0559). */
  percentComplete: number;
  /** Per branch point: the ways the person chose and those they completed (ADR 0559). */
  branches?: CourseBranchProgress[];
  /** Only for a course with deep dives or choices: where to continue, a way's lesson included (ADR 0559). */
  nextStep?: CourseNextStep | null;
}

export interface CourseBranchProgress {
  branchPointId: string;
  chosenWayIds: string[];
  completedWayIds: string[];
}

/** Choosing a way at a choice point, or giving the choice up again (ADR 0559). */
export const ChooseWayRequest = z.object({ chosen: z.boolean() });
export type ChooseWayRequest = z.infer<typeof ChooseWayRequest>;

/** A learner's own note on a lesson, optionally on a slide (from 0) or a moment in a video. */
export interface LearnerNote {
  id: string;
  courseId: string;
  learningObjectId: string;
  learningObjectTitle: string;
  slide: number | null;
  positionMs: number | null;
  doc: RichNode;
  createdAt: string;
  updatedAt: string;
}

/** A course in "my courses": open and in progress, open and done, or (archived) no longer open to me. */
export interface MyCourse {
  course: CourseSummary;
  state: "active" | "done" | "archived";
  percent: number;
  completedAt: string | null;
  lastActivityAt: string | null;
  /** Where to continue on the main path; null when done or archived (as before deep dives and choices existed). */
  nextLearningObjectId: string | null;
  /** How many notes I have in it. */
  notes: number;
  /** Only for a course with deep dives or choices: where to continue, a way's lesson included (ADR 0559). */
  nextStep?: CourseNextStep | null;
}

/** "My learning" across every organisation the person learns in (one account, many organisations). */
export interface MyLearningOrganisation {
  slug: string;
  name: string;
  /** The organisation this session is in. */
  current: boolean;
  courses: MyCourse[];
  /** Live sessions the person registered for that haven't ended. */
  live: MyLiveRegistration[];
  /** Mentoring the person gets there, as mentee. */
  mentoring: MyMentoringSummary[];
  /** Certificates (Open Badges) the organisation issued to the person. */
  certificates: number;
  /** The person agreed to be emailed about this organisation's offers. */
  contactConsent: boolean;
}

export interface MyLiveRegistration {
  id: string;
  title: string;
  scheduledStart: string;
  status: "scheduled" | "live";
}

export interface MyMentoringSummary {
  /** The mentoring workspace. */
  id: string;
  title: string;
  mentor: string;
  /** Appointments left from bought packages; null without any. */
  sessionsLeft: number | null;
}

/** A handout of a course: a file its trainers add for the learners. */
export interface CourseFile {
  id: string;
  name: string;
  sizeBytes: number;
  createdAt: string;
  /** Download link; it works for a while. */
  url: string;
  /** Made by a model: its uploader said so, or its Content Credentials do (ADR 0317). Absent: not known to be. */
  aiGenerated?: boolean;
}
/** Handouts may be documents, slides, spreadsheets, pictures, text and archives: the kinds live sessions share. */
export const COURSE_FILE_TYPES: Record<string, string> = LIVE_FILE_TYPES;
export const COURSE_FILE_MAX_BYTES = 100 * 1024 * 1024;

/** A file in "my downloads": from a course, a live session I took part in, or my mentoring. */
export interface MyResource {
  id: string;
  name: string;
  sizeBytes: number;
  createdAt: string;
  source: "course" | "live" | "mentoring";
  sourceId: string;
  sourceTitle: string;
  uploadedBy: string | null;
  url: string;
  /** true: the link opens on its own for a while; false: fetch it with the sign-in (mentoring). */
  signed: boolean;
}

/** A note in the overview of all my notes: with the course it belongs to. */
export interface MyNote extends LearnerNote {
  courseTitle: string;
}

/** A note as formatted text from the editor (`doc`), or as plain text (`text`, e.g. from an AI agent). */
const NoteText = { doc: RichDoc.optional(), text: z.string().trim().min(1).max(20_000).optional() };
const oneOfDocText = (n: { doc?: unknown; text?: string }) => Boolean(n.doc) !== Boolean(n.text);

export const CreateNoteRequest = z
  .object({
    learningObjectId: z.uuid(),
    slide: z.number().int().min(0).max(10_000).optional(),
    positionMs: z.number().int().min(0).optional(),
    ...NoteText,
  })
  .refine(oneOfDocText, "give either doc or text");
export type CreateNoteRequest = z.infer<typeof CreateNoteRequest>;

export const UpdateNoteRequest = z.object(NoteText).refine(oneOfDocText, "give either doc or text");
export type UpdateNoteRequest = z.infer<typeof UpdateNoteRequest>;

/** Stars (1–5) for a finished course, with an optional comment for the trainers. */
export const RateCourseRequest = z.object({
  stars: z.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional(),
});
export type RateCourseRequest = z.infer<typeof RateCourseRequest>;

/** The caller's rating of a course, whether they may rate it yet (once finished), and the average. */
export interface MyCourseRating {
  mine: { stars: number; comment: string; updatedAt: string } | null;
  canRate: boolean;
  average: number | null;
  count: number;
}

/** For the course's trainers: how it was rated. Comments are anonymous. */
export interface CourseRatings {
  average: number | null;
  count: number;
  /** How many ratings had 1, 2, 3, 4 and 5 stars. */
  distribution: [number, number, number, number, number];
  comments: { stars: number; comment: string; updatedAt: string }[];
}

/** A question bank of the organisation (ADR 0050): quizzes draw questions from it. */
export const SaveQuestionBankRequest = z
  .object({
    title: z.string().trim().min(1).max(200),
    questions: z.array(QuizQuestion).max(500),
  })
  .strict();
export type SaveQuestionBankRequest = z.input<typeof SaveQuestionBankRequest>;

export interface QuestionBankSummary {
  id: string;
  title: string;
  questionCount: number;
  updatedAt: string;
}

export interface QuestionBankDetail extends QuestionBankSummary {
  questions: QuizQuestion[];
}

/** An assessed submission (ADR 0051): what learners hand in and how trainers grade it. */
export const AssignmentContent = z
  .object({
    instructions: z.string().max(20000).default(""),
    allowText: z.boolean().default(true),
    allowFile: z.boolean().default(false),
    /** Criteria with their highest points; empty: the trainer decides pass or fail. */
    rubric: z
      .array(
        z.object({
          id: z.string().min(1).max(64),
          criterion: z.string().trim().min(1).max(500),
          maxPoints: z.number().min(0).max(1000),
        }),
      )
      .max(20)
      .default([]),
    /** With a rubric: points needed to pass; null: the trainer decides. */
    passPoints: z.number().min(0).nullable().default(null),
  })
  .refine((a) => a.allowText || a.allowFile, { message: "allow text, a file or both", path: ["allowText"] })
  .refine((a) => new Set(a.rubric.map((r) => r.id)).size === a.rubric.length, {
    message: "criterion ids must be unique",
    path: ["rubric"],
  })
  .refine((a) => a.passPoints === null || a.passPoints <= a.rubric.reduce((n, r) => n + r.maxPoints, 0), {
    message: "passPoints is more than the rubric's maximum",
    path: ["passPoints"],
  });
export type AssignmentContent = z.infer<typeof AssignmentContent>;

export const SubmitAssignmentRequest = z
  .object({
    text: z.string().max(50000).default(""),
    /** From the file upload; the file must be the submitter's own for this item. */
    fileToken: z.string().max(2000).nullable().default(null),
  })
  .strict();
export type SubmitAssignmentRequest = z.input<typeof SubmitAssignmentRequest>;

export const GradeSubmissionRequest = z
  .object({
    decision: z.enum(["pass", "fail", "return"]),
    rubricScores: z.record(z.string(), z.number().min(0)).default({}),
    feedback: z.string().max(20000).default(""),
  })
  .strict();
export type GradeSubmissionRequest = z.input<typeof GradeSubmissionRequest>;

export interface SubmissionView {
  id: string;
  learningObjectId: string;
  attempt: number;
  text: string;
  file: { name: string; sizeBytes: number; url: string; aiGenerated?: boolean } | null;
  submittedAt: string;
  status: "submitted" | "passed" | "failed" | "returned";
  rubricScores: Record<string, number> | null;
  points: number | null;
  maxPoints: number | null;
  feedback: string;
  gradedAt: string | null;
  /** For trainers: who handed it in, and where. */
  learner?: { id: string; name: string; email: string };
  item?: { id: string; title: string; courseId: string; courseTitle: string };
}

/** A policy people confirm (ADR 0054): its text and the statement they agree to. */
export const PolicyContent = z
  .object({
    text: z.string().max(100000).default(""),
    statement: z.string().trim().max(1000).default(""),
  })
  .refine((p) => p.text.trim().length > 0, { message: "the policy needs its text", path: ["text"] })
  .refine((p) => p.statement.length > 0, { message: "the policy needs a statement to confirm", path: ["statement"] });
export type PolicyContent = z.infer<typeof PolicyContent>;
export const AcknowledgePolicyRequest = z.object({ confirmed: z.literal(true) }).strict();
export interface PolicyAcknowledgementView {
  id: string;
  person: { id: string; name: string; email: string } | null;
  version: number | null;
  statement: string;
  acknowledgedAt: string;
  /** Whether this confirmation is for the text as it reads now. */
  current: boolean;
}
export interface PolicyOverview {
  itemId: string;
  title: string;
  currentVersion: number | null;
  acknowledgements: PolicyAcknowledgementView[];
  /** People with an open round of a requirement on this course who have not confirmed since it opened. */
  pending: { id: string; name: string; email: string; dueAt: string }[];
}
