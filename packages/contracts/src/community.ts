import { z } from "zod";
import { DECISION_GROUNDS, NOTICE_CATEGORIES, NOTICE_GROUNDS } from "./notices";

/**
 * The community board (ADR 0082, 0105): one board whose areas each have a closed audience — the
 * platform's open learners (general, the public areas), one organisation's internal members, one
 * class, or one Creative Space class room. People write with the account of their session.
 */
export const CommunityAreaKind = z.enum(["general", "organisation", "class", "creative"]);
export type CommunityAreaKind = z.infer<typeof CommunityAreaKind>;

export interface CommunityArea {
  id: string;
  kind: CommunityAreaKind;
  title: string;
  description: string;
  /** Only moderators open topics (announcements). */
  moderatorsPost: boolean;
  /** Answers can be marked as the solution. */
  questions: boolean;
  archived: boolean;
  /** The class or Creative Space room it belongs to. */
  classId: string | null;
  spaceId: string | null;
  topics: number;
  unread: number;
  canPost: boolean;
  canModerate: boolean;
  /** Muted here until then. */
  mutedUntil: string | null;
}

export interface CommunityBoard {
  areas: CommunityArea[];
  /** The DeepL target language this person can translate posts into, or null when no one pays for it here. */
  translate: string | null;
  /** What this person may manage on the board. */
  manage: {
    /** Administrators of the session's organisation: its areas and its settings. */
    organisation: boolean;
    /** The organisation lets its members translate posts (with its DeepL key). */
    translate: boolean;
    /** Classes this person teaches that have no area yet. */
    classes: { id: string; name: string }[];
  };
  /** Open reports in areas this person moderates. */
  reports: number;
}

export interface CommunityAuthor {
  id: string | null;
  name: string;
  /** Profile picture (an API path), where the person has one and may be shown here. */
  avatarUrl: string | null;
  /** The organisation of an organisation's account, shown in general areas. */
  organisation: string | null;
  moderator: boolean;
}

export interface CommunityTopicSummary {
  id: string;
  areaId: string;
  title: string;
  author: CommunityAuthor;
  pinned: boolean;
  closed: boolean;
  solved: boolean;
  posts: number;
  lastPostAt: string;
  createdAt: string;
  unread: boolean;
  /** The start of the opening post's text, for the list (null outside it, or when that post was removed). */
  excerpt: string | null;
  /** Likes of all its posts (0 outside the list). */
  likes: number;
}

/** A file of a post: pictures appear in the text, other files below it. */
export interface CommunityFile {
  id: string;
  filename: string;
  mime: string;
  bytes: number;
  image: boolean;
  /** Made by a model: its uploader said so, or its Content Credentials do (ADR 0317). */ aiGenerated?: boolean;
}

export interface CommunityPost {
  id: string;
  author: CommunityAuthor;
  /** Plain text (rich posts) or Markdown (older posts). */
  body: string;
  format: "markdown" | "rich";
  /** The checked TipTap document of a rich post. */
  doc: unknown | null;
  files: CommunityFile[];
  /** Open reports of this post, for the area's moderators (otherwise 0). */
  reports: number;
  replyTo: { id: string; author: string; excerpt: string } | null;
  likes: number;
  liked: boolean;
  mine: boolean;
  hidden: boolean;
  deleted: boolean;
  edited: boolean;
  solution: boolean;
  createdAt: string;
}

export interface CommunityTopic {
  topic: CommunityTopicSummary;
  area: CommunityArea;
  posts: CommunityPost[];
  /** More than the shown posts exist (the oldest are left out). */
  truncated: boolean;
}

export interface CommunityReport {
  id: string;
  areaId: string;
  areaTitle: string;
  topicId: string;
  topicTitle: string;
  postId: string;
  author: CommunityAuthor;
  body: string;
  reason: string;
  reporter: string;
  createdAt: string;
}

export const CommunityTopicsQuery = z.object({
  area: z.uuid().optional(),
  q: z.string().trim().max(200).optional(),
  before: z.iso.datetime().optional(),
});
/** A post's text: a TipTap document (with the files it uses), or Markdown from older clients. */
const PostText = z
  .object({
    doc: z.unknown().optional(),
    body: z.string().trim().max(20000).optional(),
    files: z.array(z.uuid()).max(10).default([]),
  })
  .refine((p) => p.doc !== undefined || !!p.body, { message: "doc or body" });
export const CreateCommunityTopic = z
  .object({ areaId: z.uuid(), title: z.string().trim().min(1).max(200) })
  .and(PostText);
export const CreateCommunityPost = z.object({ replyTo: z.uuid().nullable().default(null) }).and(PostText);
export const UpdateCommunityPost = PostText;
export const COMMUNITY_FILE_MAX = 10 * 1024 * 1024;
export const UpdateCommunityTopic = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  pinned: z.boolean().optional(),
  closed: z.boolean().optional(),
  areaId: z.uuid().optional(),
  solutionId: z.uuid().nullable().optional(),
});
/**
 * Reporting a post (ADR 0082, and since ADR 0332 a notice under Art. 16 DSA): the shared report
 * dialog sends the ground, the category and the statement of good faith; `reason` is the explanation.
 */
export const ReportCommunityPost = z.object({
  reason: z.string().trim().min(1).max(1000),
  ground: z.enum(NOTICE_GROUNDS).default("terms"),
  category: z.enum(NOTICE_CATEGORIES).default("terms_other"),
  goodFaith: z.boolean().default(false),
});
/**
 * A moderator's decision on a reported post. Hiding it is a measure: the author gets a statement of
 * reasons (ADR 0332), so it takes the facts and the rule it breaks.
 */
export const ResolveCommunityReport = z.object({
  outcome: z.enum(["kept", "hidden"]),
  facts: z.string().trim().max(3000).default(""),
  ground: z.enum(DECISION_GROUNDS).default("terms"),
  rule: z.string().trim().max(500).default(""),
});
export const MuteCommunityAuthor = z.object({
  accountId: z.uuid(),
  days: z.number().int().min(1).max(365),
  reason: z.string().trim().min(1).max(500),
  /** The rule the author broke, for the statement of reasons (ADR 0332); the terms of use when empty. */
  rule: z.string().trim().max(500).default(""),
});
export const SaveCommunityArea = z.object({
  kind: z.enum(["general", "organisation", "class"]),
  classId: z.uuid().nullable().default(null),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).default(""),
  moderatorsPost: z.boolean().default(false),
  questions: z.boolean().default(false),
});
export const UpdateCommunityArea = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(2000).optional(),
  moderatorsPost: z.boolean().optional(),
  questions: z.boolean().optional(),
  archived: z.boolean().optional(),
  position: z.number().int().min(0).max(1000).optional(),
});
export const SaveCommunityOrgSettings = z.object({ translate: z.boolean().optional() });
export interface CommunityTranslation {
  postId: string;
  lang: string;
  body: string;
  doc: unknown | null;
}
export interface CommunityLinkPreview {
  url: string;
  title: string;
  description: string | null;
  site: string;
}
