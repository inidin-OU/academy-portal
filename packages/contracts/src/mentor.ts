import { cefrLevels } from "./api";
import { CourseFeatureKey, courseFeatureKeys, type CourseFeatureStatus } from "./course-features";
import { Locale } from "./languages";
import { z } from "zod";
import type { PriceVat } from "./vat";
import type { FigureFlag, MentorCalculation } from "./answer-checks";

export * from "./answer-checks";
import type { PublicQuestion } from "./learning";
import type { AnswerMood } from "./mascot";
import type { KnowledgeLocation } from "./knowledge-documents";

/** A course source the mentor cited, resolved to something the UI can link to. */
export interface MentorCitation {
  /** document: a passage of the organisation's knowledge (ADR 0020). */
  kind: "video" | "reading" | "live_qa" | "course" | "document";
  title: string;
  /** Null for documents. */
  courseId: string | null;
  learningObjectId: string | null;
  /** For video sources: where in the video the cited passage starts. */
  startMs: number | null;
  citedText: string;
  /** Documents: which, and where the original is (a web address or a file path). */
  documentId?: string | null;
  link?: string | null;
  /** Documents: where the cited passage stands in the original (page, slide, sheet and rows; ADR 0511, 0533). */
  location?: KnowledgeLocation | null;
  /** Documents: the document was read only in part, so it may say more than the passages show (ADR 0533). */
  partial?: boolean;
}

export interface MentorMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  citations: MentorCitation[];
  /** Assistant only: false when nothing in the course material backed the answer. */
  grounded: boolean | null;
  feedback: -1 | 1 | null;
  createdAt: string;
  /** Planning (ADR 0142), assistant only: what the answer offers to click. */
  ui?: PlanElement | null;
  /**
   * A language partner's answer (ADR 0219), assistant only: its passages with their language (null:
   * the person's own), so reading it aloud again takes the right voice for each.
   */
  parts?: { text: string; language: string | null }[];
  /** Assistant only (ADR 0368): the answer's mood from a fixed list, shown as the mascot's face. */
  mood?: AnswerMood;
  /**
   * Assistant only, answers from the knowledge (ADR 0540): a draft to be sent, written for this
   * sender. Its sender can be changed without a new answer (`POST /v1/mentor/messages/:id/sender`).
   */
  draft?: { sender: DraftSender };
  /**
   * Assistant only, answers from the knowledge (ADR 0540): the answer introduced itself or signed as
   * a person of the documents, and the server put a placeholder there.
   */
  senderChecked?: boolean;
  /**
   * Assistant only, answers from the knowledge (ADR 0542): the calculations the server did for the
   * answer, in order, each with its result or what was missing.
   */
  calculations?: MentorCalculation[];
  /**
   * Assistant only, answers from the knowledge (ADR 0542): figures of the answer that are neither in the
   * sources or the person's words nor the result of a calculation of the server. The answer stays as it is.
   */
  figuresChecked?: FigureFlag[];
}

/** A sender's name or role: one line, no markup and no brackets (the draft's places are written with them). */
const senderText = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\n\r<>{}[\]]*$/);

/**
 * Who a draft is from (ADR 0540), chosen by the person. The server writes it where the sender names
 * themself and signs; the model never learns the name or the role. A sender or a practice role is
 * text: it never changes what anyone may read or do.
 * - open: a placeholder in the person's language ("[Ihr Name]"), to fill in;
 * - me: the name of the person's account, with a role if given;
 * - named: a person or a role the person names, also one from the documents;
 * - practice: a role the person practises (a training exercise), with a name if given.
 */
export const DraftSender = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("open") }),
  z.object({ kind: z.literal("me"), role: senderText.optional() }),
  z.object({ kind: z.literal("named"), name: senderText, role: senderText.optional() }),
  z.object({ kind: z.literal("practice"), role: senderText, name: senderText.optional() }),
]);
export type DraftSender = z.infer<typeof DraftSender>;

/** A draft's sender changed: the same text, written for another sender (ADR 0540). */
export const ChangeDraftSenderRequest = z.object({ sender: DraftSender });
export type ChangeDraftSenderRequest = z.input<typeof ChangeDraftSenderRequest>;

export const mentorScopes = ["courses", "knowledge", "plan"] as const;
export type MentorScope = (typeof mentorScopes)[number];

export interface MentorConversation {
  id: string;
  /**
   * courses: the learner's course material; knowledge: the organisation's documents the person may
   * read; plan: working out with the companion what to learn (ADR 0142).
   */
  scope: MentorScope;
  courseId: string | null;
  title: string;
  createdAt: string;
  messages?: MentorMessage[];
  /** Planning: the learning wish worked out so far. */
  wish?: LearningWishView | null;
}

// ── Planning what to learn (ADR 0142) ───────────────────────────────────

/** Line icons a choice may carry (drawn by the web app). */
export const planIcons = [
  "web",
  "layout",
  "server",
  "layers",
  "blocks",
  "database",
  "palette",
  "phone",
  "chart",
  "robot",
  "cloud",
  "shield",
  "code",
  "book",
  "briefcase",
  "rocket",
  "puzzle",
  "cap",
  "clock",
  "people",
  "question",
  "star",
  "video",
  "headphones",
] as const;
export type PlanIcon = (typeof planIcons)[number];

export interface PlanOption {
  id: string;
  label: string;
  /** One sentence on what it means, for someone who doesn't know the word. */
  hint: string | null;
  icon: PlanIcon | null;
}

/** What an answer of the planning companion offers to click. */
export type PlanElement =
  | { type: "choice"; question: string; options: PlanOption[] }
  | { type: "multi"; question: string; options: PlanOption[] }
  | { type: "scale"; question: string; low: string; high: string }
  | { type: "summary"; question: string }
  /** After the wish is confirmed: the courses found for it (ADR 0144). */
  | { type: "courses"; question: string; courses: CourseMatch[] };

/** A course the companion found for a wish, and how well it fits. */
export interface CourseMatch {
  courseId: string;
  title: string;
  summary: string;
  /** mine: open to the person already; organisation: listed in their organisation, to join or buy; catalog: another organisation's, in the public catalog. */
  source: "mine" | "organisation" | "catalog";
  /** Who offers it (catalog). */
  organisation: string | null;
  /** Where it opens. */
  href: string;
  priceCents: number | null;
  currency: string | null;
  fit: "good" | "partly";
  /** Why it fits, in the person's language. */
  reason: string;
  /** What it leaves out of the wish, if anything. */
  gap: string | null;
  onPath: boolean;
}

/** The learning path: the courses the person means to take, in order (ADR 0144). */
export interface PathStep {
  id: string;
  courseId: string;
  title: string;
  reason: string | null;
  position: number;
  /** The share of the course done, 0–1. */
  progress: number;
  addedAt: string;
  doneAt: string | null;
}

export const AddPathStepRequest = z.object({
  courseId: z.uuid(),
  wishId: z.uuid().optional(),
  reason: z.string().trim().max(300).optional(),
});
export type AddPathStepRequest = z.input<typeof AddPathStepRequest>;

/** A placement question as the person sees it: without the answer. */
export interface PlacementQuestion {
  id: string;
  prompt: string;
  options: { id: string; text: string }[];
}

export interface Placement {
  id: string;
  wishId: string;
  questions: PlacementQuestion[];
}

export const AnswerPlacementRequest = z.object({ answers: z.record(z.string(), z.string().max(8)) });

/** Something the companion has to say (ADR 0145): a new course for a wish, a resting learning path. */
export interface CompanionNotice {
  id: string;
  kind: "course" | "path_reminder" | "course_ready" | "course_objectives" | "course_delayed" | "course_failed";
  courseId: string | null;
  courseTitle: string | null;
  wishId: string | null;
  /** The wish's topic it answers. */
  topic: string | null;
  createdAt: string;
  read: boolean;
}

export const UpdateNoticeRequest = z.object({
  read: z.boolean().optional(),
  dismiss: z.boolean().optional(),
  /** "No more of these": the wish leaves the radar. */
  mute: z.boolean().optional(),
});

export interface PlacementResult {
  score: number;
  level: "none" | "beginner" | "intermediate" | "advanced";
  results: {
    questionId: string;
    correct: boolean;
    correctOptionId: string;
    explanation: string;
    source: string | null;
  }[];
}

export const learningPurposes = ["study", "job", "career_change", "project", "hobby", "other"] as const;
export const learningLevels = ["none", "beginner", "intermediate", "advanced"] as const;
export const learningFormats = ["reading", "slides", "video", "audio", "practice", "live"] as const;

/** What the person wants to learn, as the planning conversation found out. */
export const LearningWish = z.object({
  topic: z.string().trim().max(200).nullable().default(null),
  /** What for, in the person's words. */
  goal: z.string().trim().max(500).nullable().default(null),
  purpose: z.enum(learningPurposes).nullable().default(null),
  /** The part of the field, e.g. frontend. */
  area: z.string().trim().max(200).nullable().default(null),
  technologies: z.array(z.string().trim().min(1).max(80)).max(12).default([]),
  level: z.enum(learningLevels).nullable().default(null),
  prior: z.string().trim().max(500).nullable().default(null),
  hoursPerWeek: z.number().min(0.5).max(60).nullable().default(null),
  deadline: z.iso.date().nullable().default(null),
  language: Locale.nullable().default(null),
  formats: z.array(z.enum(learningFormats)).max(6).default([]),
  context: z.string().trim().max(500).nullable().default(null),
  /** A subject, or a language to learn (ADR 0218): then the language, the one explanations come in, and those the person knows. */
  kind: z.enum(["subject", "language"]).default("subject"),
  targetLanguage: z
    .string()
    .regex(/^[a-z]{2}$/)
    .nullable()
    .default(null),
  helpLanguage: z
    .string()
    .regex(/^[a-z]{2}$/)
    .nullable()
    .default(null),
  knownLanguages: z
    .array(z.string().regex(/^[a-z]{2}$/))
    .max(8)
    .default([]),
});
export type LearningWish = z.infer<typeof LearningWish>;

export const wishStatuses = ["open", "confirmed", "matched", "no_match", "dropped"] as const;
export type WishStatus = (typeof wishStatuses)[number];

export interface LearningWishView {
  id: string;
  conversationId: string | null;
  status: WishStatus;
  wish: LearningWish;
  updatedAt: string;
  /** The person reported it to their organisation's trainers as anonymous demand (ADR 0146). */
  demandReported: boolean;
}

// ── Career in the organisation (ADR 0146), the person's alone ───────────

export interface CareerSkill {
  skillId: string;
  name: string;
  /** The level the role asks for, 1–5. */
  target: number;
  /** The latest assessment's level (managers assess, ADR 0070); a learning estimate never counts. */
  level: number | null;
  status: "met" | "gap" | "unknown" | "expired" | "withdrawn";
  /** The skill in the EU's skill map, when the organisation linked it. */
  esco: { uri: string; label: string } | null;
  /** Courses of the organisation that teach it. */
  courses: { id: string; title: string }[];
}

export interface CareerView {
  /** False for the platform's own learners: no role, no organisation. */
  inOrganisation: boolean;
  role: { profileId: string; name: string; skills: CareerSkill[] } | null;
  /** The role the person aims for: only they know. */
  target: { profileId: string; name: string; skills: CareerSkill[] } | null;
  /** Roles to aim for. */
  profiles: { id: string; name: string }[];
  /** Required trainings still to do, the most urgent first. */
  trainings: { courseId: string; title: string; dueAt: string | null; overdue: boolean }[];
}

export const SetCareerTargetRequest = z.object({ profileId: z.uuid().nullable() });
export const ReportDemandRequest = z.object({ report: z.boolean() });

/** What trainers see of the demand: a topic and how many asked, from 5 people on. */
export interface DemandTopic {
  topicKey: string;
  label: string;
  count: number;
}

export interface EscoMatch {
  uri: string;
  label: string;
}
export const LinkEscoRequest = z.object({
  uri: z.url().max(500).nullable(),
  label: z.string().trim().max(300).nullable(),
});

export const CreateConversationRequest = z.object({
  courseId: z.uuid().optional(),
  scope: z.enum(mentorScopes).default("courses"),
});

export const SendMentorMessageRequest = z.object({
  text: z.string().trim().min(1).max(2000),
  /** What the learner is looking at: lets the mentor answer "about this moment". */
  context: z
    .object({
      learningObjectId: z.uuid().optional(),
      positionMs: z.number().int().min(0).optional(),
    })
    .optional(),
  /**
   * Planning (ADR 0142): what the person clicked in the last answer's element. `text` says it in
   * words for the conversation; this says it exactly.
   */
  answer: z
    .object({
      choices: z.array(z.string().max(80)).max(12).optional(),
      scale: z.number().int().min(1).max(5).optional(),
      /** The summary fits: the wish is confirmed. */
      confirm: z.boolean().optional(),
    })
    .optional(),
  /**
   * Said in the conversation mode (ADR 0202): the answer is written for listening and comes as
   * speech too, sentence by sentence (`audio` events).
   */
  voice: z.boolean().optional(),
  /**
   * Questions about the knowledge only (ADR 0540): write the answer as a draft to be sent, from this
   * sender. Not with `voice`, `partner` or `sessionId`.
   */
  draft: z.object({ sender: DraftSender }).optional(),
  /** A practice session of the language trainer (ADR 0219): the server sets the partner from it. */
  sessionId: z.uuid().optional(),
  /**
   * A conversation partner in a language course (ADR 0204): the companion speaks the language at
   * the learner's level, corrects as strictly as asked, and plays the role play's card.
   */
  partner: z
    .object({
      language: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/),
      level: z.enum(cefrLevels).optional(),
      strictness: z.enum(["gentle", "normal", "strict"]).default("normal"),
      /** A placement conversation (ADR 0218): short tasks from easy to harder, no corrections; its estimate comes afterwards. */
      placement: z.boolean().optional(),
      /** When to correct (ADR 0219); replaces `strictness` when given. */
      correction: z.enum(["immediate", "after_turn", "after_activity", "on_request"]).optional(),
      focus: z.enum(["all", "grammar", "vocabulary", "pronunciation", "fluency"]).optional(),
      /** A practice session's mode and small goal (ADR 0219). */
      mode: z.enum(["guided", "situation", "free", "focus"]).optional(),
      goal: z.string().max(300).optional(),
      roleplay: z
        .object({
          scenario: z.string().max(500),
          aiRole: z.string().max(200),
          goal: z.string().max(300),
          phrases: z.array(z.string().max(200)).max(12).default([]),
        })
        .optional(),
    })
    .optional(),
});
export type SendMentorMessageRequest = z.input<typeof SendMentorMessageRequest>;

/**
 * A live conversation (speech-to-speech, ADR 0235) with the companion or the language partner:
 * a practice session's partner comes from the session, a language course's or placement's as given.
 */
export const VoiceAgentRequest = z.object({
  sessionId: SendMentorMessageRequest.shape.sessionId,
  partner: SendMentorMessageRequest.shape.partner,
});
export type VoiceAgentRequest = z.input<typeof VoiceAgentRequest>;

export const MentorFeedbackRequest = z.object({ rating: z.union([z.literal(1), z.literal(-1)]) });

/** Server-sent events of a streamed mentor reply. */
export type MentorStreamEvent =
  | { type: "delta"; text: string }
  | { type: "citation"; citation: MentorCitation }
  /** Planning: `wish` is the learning wish after this turn. */
  | {
      type: "done";
      message: MentorMessage;
      userMessageId: string;
      wish?: LearningWishView;
      /** A quick language question (ADR 0219 addendum): the language trainer is offered, for this language when named. */
      languageHelp?: { language: string | null };
    }
  /** After `done`: what the companion took note of from this exchange (ADR 0139). */
  | { type: "memory"; messageId: string; memories: CompanionMemory[] }
  /**
   * Conversation mode (ADR 0202): one sentence of the answer as speech, in order (`seq`), base64;
   * `upTo`: how many characters of the answer's text it reaches, shown as it starts to sound (ADR 0212).
   */
  | { type: "audio"; seq: number; contentType: string; data: string; upTo: number }
  /** Conversation mode: why the answer goes on in writing only (today's minutes used, or no voice). */
  | { type: "voice_off"; reason: "minutes" | "no_voice" | "failed" }
  | { type: "error"; code: string; message: string };

// ── The companion's memory (ADR 0139), the person's alone (ADR 0138) ─────

export const memoryKinds = [
  "goal",
  "interest",
  "prior",
  "preference",
  "tech",
  "constraint",
  "misconception",
  "career",
  "other",
] as const;
export type MemoryKind = (typeof memoryKinds)[number];

/** Something the companion keeps about the person: what they want, know, like, work with. */
export interface CompanionMemory {
  id: string;
  kind: MemoryKind;
  text: string;
  /** conversation: taken from a conversation; manual: the person wrote it. */
  source: "conversation" | "manual";
  conversationId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What a conversation was about, written once it rests. */
export interface CompanionSummary {
  conversationId: string;
  title: string;
  text: string;
  createdAt: string;
}

/** "What my companion knows about me". */
export interface CompanionMemoryView {
  /** The companion takes note of nothing new. */
  paused: boolean;
  /** Conversations untouched this many days go; null keeps them. */
  retentionDays: number | null;
  memories: CompanionMemory[];
  summaries: CompanionSummary[];
  /** What the person wants to learn, from planning conversations (ADR 0142). */
  wishes: LearningWishView[];
  /** The learning path (ADR 0144). */
  path: PathStep[];
  notices: CompanionNotice[];
  /** Emails that there is news (never what): only with the consent `course_recommendations` (ADR 0297). */
  notifyEmail: boolean;
}

export const SaveMemoryRequest = z.object({
  kind: z.enum(memoryKinds).default("other"),
  text: z.string().trim().min(2).max(500),
});
export type SaveMemoryRequest = z.input<typeof SaveMemoryRequest>;

export const UpdateMemoryRequest = z
  .object({ kind: z.enum(memoryKinds).optional(), text: z.string().trim().min(2).max(500).optional() })
  .refine((v) => v.kind !== undefined || v.text !== undefined, "nothing to change");
export type UpdateMemoryRequest = z.input<typeof UpdateMemoryRequest>;

export const CompanionSettingsRequest = z.object({
  paused: z.boolean().optional(),
  retentionDays: z.number().int().min(1).max(3650).nullable().optional(),
  /** The news email is promotional (ADR 0297): on, it is the consent `course_recommendations`, given to this text version. */
  notifyEmail: z.boolean().optional(),
  notifyEmailVersion: z.string().trim().min(1).max(40).optional(),
  /** The language the consent's text was shown in. */
  locale: z.string().trim().min(2).max(10).optional(),
});
export type CompanionSettingsRequest = z.input<typeof CompanionSettingsRequest>;

/** Forgetting everything: memories and summaries; conversations too when asked. */
export const ForgetAllRequest = z.object({
  confirm: z.literal("forget"),
  conversations: z.boolean().default(false),
});
export type ForgetAllRequest = z.input<typeof ForgetAllRequest>;

export const GeneratePracticeRequest = z.object({
  courseId: z.uuid(),
  count: z.number().int().min(1).max(10).default(5),
});
export type GeneratePracticeRequest = z.input<typeof GeneratePracticeRequest>;

export interface PracticeSet {
  id: string;
  courseId: string;
  /** Skills or topics the set targets, weakest first. */
  focus: string[];
  questions: PublicQuestion[];
  createdAt: string;
}

export const AnswerPracticeRequest = z.object({
  answers: z.record(z.string(), z.array(z.string()).max(8)),
});

export const ReviewDraftRequest = z.object({
  action: z.enum(["approve", "discard"]),
  /** Optional edited answer to publish instead of the draft. */
  answer: z.string().trim().min(1).max(4000).optional(),
});

/** What the portal offers the signed-in person. */
/** What an organisation hasn't set up for someone's companion (MyFeatures.companionOrgMissing). */
export type CompanionOrgMissing = "model" | "notOffered";

export interface MyFeatures {
  /** The person restricted the processing of their data (ADR 0293): the AI on it is off until they lift it. */
  processingRestricted: boolean;
  /**
   * The AI learning companion (chat): it runs on the platform's AI (ADR 0018), so it needs the
   * platform's AI switched on; and the person may use AI in the organisation (staff always,
   * students and mentees when the organisation turns it on).
   */
  aiCompanion: boolean;
  /**
   * The companion would be the person's, but it runs on the platform's AI and the platform hasn't
   * set that up (or switched it off): the portal says so, with a ticket to the platform, instead of
   * hiding the companion. Only for the platform's own learners, whose tickets reach the platform.
   */
  companionNotSetUp: boolean;
  /**
   * The companion would be the person's, but their organisation hasn't set it up: "model" when it has
   * no language model connected for it, "notOffered" when it doesn't offer AI to its learners. The
   * portal says so, with the way to the organisation's administrators, instead of hiding it. null
   * otherwise (also while the person restricts the AI themselves, and for the platform's learners).
   */
  companionOrgMissing: CompanionOrgMissing | null;
  /** The platform's AI for the companion is switched on (independent of the person). */
  platformAi: boolean;
  /** Practice questions from weak spots: the organisation's language model, for those the organisation offers AI to. */
  practice: boolean;
  /** The organisation connected a language model (Admin → Integrations); every AI feature but the companion needs one. */
  languageModel: boolean;
  /** Knowledge sources: the platform switched them on for the organisation and the person may manage it. */
  knowledgeSources: boolean;
  /** Courses from the organisation's knowledge: knowledge sources are on and the person makes courses. */
  companyKnowledge: boolean;
  /** Asking the companion about the organisation's knowledge (ADR 0020): staff, and learners when the organisation offers it. */
  askKnowledge: boolean;
  /** The companion reads its answers aloud: the companion is offered and its AI has a voice (speech output). */
  companionVoice: boolean;
  /** The companion answers on the organisation's own AI (whose account, whose AI): the page says so (ADR 0146). */
  companionOrganisationAi: boolean;
  /** Placement (language trainer, a wish's placement): the organisation hasn't switched it off (ADR 0291). */
  placement: boolean;
  /** Feedback on speaking, pronunciation and language conversations: the organisation hasn't switched it off (ADR 0291). */
  languageFeedback: boolean;
}

// ── Courses on request from the companion (ADR 0148) ────────────────────

/**
 * Sizes of a course on request: Kompakt, Standard, Intensiv. Their prices and course points are
 * kept under Platform → Pricing (ADR 0227); points can't be bought (there are no packs).
 */
export const orderSizes = ["short", "medium", "long"] as const;
export type OrderSize = (typeof orderSizes)[number];

/** What the companion can offer the person for a wish. */
export interface CourseOfferView {
  /** points: Pro; money: a single purchase; organisation: the person's organisation makes it (ADR 0166); none: not here (see reason). */
  pay: "points" | "money" | "organisation" | "none";
  /** organisation: the person's organisation doesn't offer courses on request; month_limit: its limit for this month is reached; unavailable: payments aren't set up. */
  reason: "organisation" | "month_limit" | "unavailable" | null;
  /** organisation: courses the person may still order this month, and how many a month; null: no limit. */
  month: { left: number; limit: number } | null;
  /** cents: what this person pays in money (Pro: less its discount); listCents: the price for everyone. */
  sizes: { size: OrderSize; points: number; cents: number; listCents: number }[];
  /** Pro: points left. */
  balance: number | null;
  /** Pro: may pay a course with money (at its discount) when the points don't reach. */
  money: boolean;
  /** Pro's discount on courses paid with money, in percent; null for everyone else. */
  discountPercent: number | null;
  currency: "EUR";
  /** What the price in money says about VAT (ADR 0287): the platform sells, by its Stripe Tax. */
  vat: PriceVat;
  /** Features that can come with the course (ADR 0437): per size what they cost this person. Empty for an organisation's courses. */
  features: { key: CourseFeatureKey; sizes: { size: OrderSize; points: number; cents: number; listCents: number }[] }[];
}

export const OrderCourseRequest = z.object({
  wishId: z.uuid(),
  size: z.enum(orderSizes),
  /** A single purchase: the person agrees the course is made at once and the right of withdrawal ends with it. */
  waiver: z.boolean().default(false),
  /** Paid with money (ADR 0285): the second box, that the right of withdrawal is lost once supply begins; `waiver` is the express consent. */
  waiverAcknowledged: z.boolean().optional(),
  /** A platform voucher's code (ADR 0222). */
  voucher: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{4,32}$/, "4 to 32 letters, digits or dashes")
    .optional(),
  /** Pro: pay this course with money at Pro's discount instead of with points (ADR 0227). */
  pay: z.enum(["points", "money"]).optional(),
  /** Features that come with the course (ADR 0437), paid the same way as the course. */
  features: z.array(CourseFeatureKey).max(courseFeatureKeys.length).optional(),
});
export type OrderCourseRequest = z.input<typeof OrderCourseRequest>;

export const orderStatuses = [
  "pending",
  "paid",
  "started",
  "done",
  "failed",
  "cancelled",
  "refunded",
  "expired",
] as const;
export type OrderStatus = (typeof orderStatuses)[number];

export interface CourseOrderView {
  id: string;
  wishId: string | null;
  topic: string | null;
  size: OrderSize;
  pay: "points" | "money" | "organisation";
  points: number | null;
  amountCents: number | null;
  status: OrderStatus;
  /** The course factory's order job (ADR 0251), and where it is: designing the topic, writing its blocks, making the course. */
  kitJobId: string | null;
  step: "design" | "blocks" | "compose" | null;
  courseId: string | null;
  createdAt: string;
  /** Until when the person can still withdraw from this order, decided by the server; null for none (paid with points, by the organisation, or the course being made after both statements). */
  withdrawableUntil: string | null;
  /** Features bought with the course (ADR 0437) and where each stands. */
  features: { key: CourseFeatureKey; status: CourseFeatureStatus }[];
}

/** After a conversation in a language (ADR 0204): what went well, what to practise, new words. Practice feedback, never a grade. */
export interface PartnerFeedback {
  good: string[];
  practise: { said: string; better: string; why: string }[];
  words: { word: string; meaning: string }[];
}

/** Feedback on a spoken answer to a speaking task (ADR 0204). */
export const SpeakingFeedbackRequest = z.object({
  questionId: z.string().min(1).max(64),
  said: z.string().trim().min(1).max(4000),
});
export type SpeakingFeedbackRequest = z.infer<typeof SpeakingFeedbackRequest>;
export interface SpeakingFeedback {
  /** Whether the answer does what the task asks. */
  fulfilled: boolean;
  feedback: string;
  /** The answer said better, at the learner's level. */
  better: string;
  /** The mascot's face for the feedback (ADR 0368), from the fixed list. */
  mood?: AnswerMood;
}
