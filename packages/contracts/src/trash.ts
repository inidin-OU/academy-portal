/**
 * The trash for content (ADR 0325, 0326). Deleted content waits here before it is deleted for good: the
 * person who deleted it (or whose it is) restores it for 30 days, an organisation's administrators
 * restore the organisation's content for 60 days. Then it is deleted definitively, with its files
 * and its copies at providers. Accounts are never in the trash.
 */

/** What can be in the trash. */
export const TRASH_KINDS = [
  "presentation",
  "video",
  "whiteboard",
  "diagram",
  "question_bank",
  "slide_design",
  "note",
  "pro_document",
  "pro_deck",
  "community_post",
  // ADR 0326
  "learning_object",
  "course_module",
  "course_file",
  "collab_doc",
  "mentoring_file",
  "live_file",
  "translation_document",
  "lab_project",
  "git_repo",
  "creative_draft",
  // ADR 0566: a whole course, with everything it holds.
  "course",
] as const;
export type TrashKind = (typeof TRASH_KINDS)[number];

/** Days the person who deleted it (or the owner) can restore it. */
export const TRASH_PERSON_DAYS = 30;
/** Days an organisation's administrators can restore the organisation's content; it is deleted for good after that. */
export const TRASH_ORGANISATION_DAYS = 60;

export interface TrashItemView {
  id: string;
  kind: TrashKind;
  title: string;
  /** `organisation`: the organisation's content (its administrators restore it for 60 days); `personal`: only the person's. */
  scope: "organisation" | "personal";
  /** Who deleted it; null when that person's account is gone. */
  deletedBy: string | null;
  deletedByMe: boolean;
  deletedAt: string;
  /** Until when the person looking can restore it (or delete it for good). */
  restoreUntil: string;
  /** Whole days left until then (0 on the last day). */
  daysLeft: number;
  /** When it is deleted for good. */
  purgeAt: string;
}

export interface TrashList {
  items: TrashItemView[];
}
