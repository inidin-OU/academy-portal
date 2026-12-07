import { z } from "zod";

/*
 * Notices about content and statements of reasons (ADR 0332; Reg. (EU) 2022/2065, the Digital
 * Services Act, Art. 16 and 17). A signed-in person reports what they see in the portal; someone
 * without an account emails the address on the website's contact point page, and the platform's
 * team enters that notice in the admin console. Each notice is decided by a person; every measure
 * against content or an account comes with a statement of reasons to the person it concerns.
 */

/** What can be reported: every kind of content people see in the portal. */
export const NOTICE_ITEM_KINDS = [
  "course",
  "lesson",
  "course_file",
  "video",
  "presentation",
  "creative_artifact",
  "mentoring_file",
  "trainer_profile",
  "mentor_profile",
  "message",
  "organisation",
  "community_post",
] as const;
export type NoticeItemKind = (typeof NOTICE_ITEM_KINDS)[number];
/** An emailed notice may point at something the console can't name (a link, a description). */
export const NOTICE_ENTERED_KINDS = [...NOTICE_ITEM_KINDS, "other"] as const;
export type NoticeEnteredKind = (typeof NOTICE_ENTERED_KINDS)[number];

/** Why: illegal content (with its kind, after the categories of the DSA transparency database) or a breach of the terms. */
export const NOTICE_GROUNDS = ["illegal", "terms"] as const;
export type NoticeGround = (typeof NOTICE_GROUNDS)[number];
export const ILLEGAL_CATEGORIES = [
  "illegal_hate_violence",
  "illegal_intellectual_property",
  "illegal_privacy",
  "illegal_child_safety",
  "illegal_scam_fraud",
  "illegal_terrorism",
  "illegal_non_consensual_image",
  "illegal_other",
] as const;
export const TERMS_CATEGORIES = [
  "terms_harassment",
  "terms_spam",
  "terms_inappropriate",
  "terms_misleading",
  "terms_other",
] as const;
export const NOTICE_CATEGORIES = [...ILLEGAL_CATEGORIES, ...TERMS_CATEGORIES] as const;
export type NoticeCategory = (typeof NOTICE_CATEGORIES)[number];
export const categoryFits = (ground: NoticeGround, category: string) =>
  ground === "illegal"
    ? (ILLEGAL_CATEGORIES as readonly string[]).includes(category)
    : (TERMS_CATEGORIES as readonly string[]).includes(category);

/** The report dialog (Art. 16(2)): where (the item), why, an explanation, and the statement of good faith. The server checks that the category fits the ground (categoryFits). */
export const ReportContentRequest = z
  .object({
    kind: z.enum(NOTICE_ITEM_KINDS),
    /** The item; an organisation's public page may name itself by its address (`slug`) instead, as public pages carry no ids. */
    id: z.uuid().optional(),
    slug: z.string().trim().min(1).max(100).optional(),
    ground: z.enum(NOTICE_GROUNDS),
    category: z.enum(NOTICE_CATEGORIES),
    explanation: z.string().trim().min(10).max(5000),
    goodFaith: z.literal(true),
  })
  .refine((r) => !!r.id || (r.kind === "organisation" && !!r.slug), {
    message: "name the item by its id",
    path: ["id"],
  });
export type ReportContentRequest = z.input<typeof ReportContentRequest>;

/** Who decides: the organisation responsible for the content first, the platform's team for its own and the free learners' content, and after the deadline. */
export const NOTICE_HANDLERS = ["organisation", "platform"] as const;
export type NoticeHandler = (typeof NOTICE_HANDLERS)[number];
export const NOTICE_DECISIONS = [
  "removed",
  "restricted",
  "account_restricted",
  "account_suspended",
  "no_action",
] as const;
export type NoticeDecision = (typeof NOTICE_DECISIONS)[number];
/** What an organisation decides itself; measures on an account are the platform's. */
export const ORGANISATION_DECISIONS = ["removed", "restricted", "no_action"] as const;
/** Measures against content or an account, as a statement of reasons names them (Art. 17(1)). */
export const STATEMENT_ACTIONS = [
  "content_removed",
  "content_hidden",
  "visibility_restricted",
  "muted",
  "account_restricted",
  "account_suspended",
  "seller_restricted",
  "video_hidden",
] as const;
export type StatementAction = (typeof STATEMENT_ACTIONS)[number];
/** The ground of a decision: a provision of law (Art. 17(3)(d)) or a clause of the terms (Art. 17(3)(e)). */
export const DECISION_GROUNDS = ["law", "terms"] as const;
export type DecisionGround = (typeof DECISION_GROUNDS)[number];

/** Which decisions fit a kind: removing and restricting what the platform can do to it. */
export const DECISIONS_FOR: Record<NoticeEnteredKind, readonly NoticeDecision[]> = {
  course: ["removed", "restricted", "account_restricted", "account_suspended", "no_action"],
  lesson: ["removed", "account_restricted", "account_suspended", "no_action"],
  course_file: ["removed", "account_restricted", "account_suspended", "no_action"],
  video: ["removed", "account_restricted", "account_suspended", "no_action"],
  presentation: ["removed", "account_restricted", "account_suspended", "no_action"],
  creative_artifact: ["removed", "restricted", "account_restricted", "account_suspended", "no_action"],
  mentoring_file: ["removed", "account_restricted", "account_suspended", "no_action"],
  trainer_profile: ["restricted", "account_restricted", "account_suspended", "no_action"],
  mentor_profile: ["restricted", "account_restricted", "account_suspended", "no_action"],
  message: ["account_restricted", "account_suspended", "no_action"],
  organisation: ["restricted", "no_action"],
  community_post: ["removed", "restricted", "account_restricted", "account_suspended", "no_action"],
  other: ["no_action"],
};

/** A decision on a notice: what is done, the facts, the ground and the provision or clause, and whether automated means were used. A measure needs its ground and a rule (checked by the server). */
export const DecideNoticeRequest = z.object({
  decision: z.enum(NOTICE_DECISIONS),
  facts: z.string().trim().min(10).max(3000),
  ground: z.enum(DECISION_GROUNDS).nullable().default(null),
  rule: z.string().trim().max(500).default(""),
  automated: z.boolean().default(false),
  /** For a measure on an account: until when; none for good. */
  until: z.iso.datetime().nullable().default(null),
});
export type DecideNoticeRequest = z.input<typeof DecideNoticeRequest>;

export interface NoticeDecisionView {
  decision: NoticeDecision;
  decidedBy: NoticeHandler;
  facts: string;
  ground: DecisionGround | null;
  rule: string;
  automated: boolean;
  createdAt: string;
}

/** A notice as the organisation's administrators see it in the portal (Manage → Reported content). */
export interface OrganisationNoticeView {
  id: string;
  ref: number;
  kind: NoticeEnteredKind;
  itemId: string | null;
  itemLabel: string;
  link: string | null;
  ground: NoticeGround;
  category: NoticeCategory;
  explanation: string;
  /** The reported text where it can't be opened from here (a message, a post). */
  excerpt: string | null;
  /** How it came; who reported it stays with the platform (data minimisation): the decision doesn't depend on it. */
  source: "portal" | "email";
  receivedAt: string;
  handler: NoticeHandler;
  escalatedAt: string | null;
  /** When the platform's team takes it over if nobody here decides. */
  dueAt: string;
  status: "open" | "decided";
  decisions: NoticeDecisionView[];
  /** The decisions this organisation may take on this kind. */
  allowed: NoticeDecision[];
}

/** A person's own reports (Help → My reports). */
export interface MyNoticeView {
  id: string;
  ref: number;
  kind: NoticeEnteredKind;
  itemLabel: string;
  ground: NoticeGround;
  category: NoticeCategory;
  receivedAt: string;
  status: "open" | "decided";
  decision: NoticeDecision | null;
  decidedAt: string | null;
}
