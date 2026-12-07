import { z } from "zod";

/**
 * Personal notifications (ADR 0425): a person's own news, apart from the organisation's activity
 * feed and from messages. Each entry says what happened and leads to where it happened.
 */
/** lab_environment_moved: a lab project or class task moved to its environment's newest version (ADR 0517). */
/** lab_image_security: one of the organisation's own lab images has a new high or critical finding (ADR 0528). */
export const NotificationKind = z.enum([
  "submission_graded",
  "lab_submission_graded",
  "lab_environment_moved",
  "lab_image_security",
]);
export type NotificationKind = z.infer<typeof NotificationKind>;

/** The kinds that can also come by email, each switchable by the person (on unless switched off). */
export const MailedNotificationKind = z.enum(["submission_graded"]);
export type MailedNotificationKind = z.infer<typeof MailedNotificationKind>;

/** A grading decision: passed, not passed, or returned for changes. */
export type GradeVerdict = "passed" | "failed" | "returned";

export interface NotificationView {
  id: string;
  kind: NotificationKind;
  createdAt: string;
  readAt: string | null;
  /** What was graded and how; never the feedback itself. Null for an entry that grades nothing. */
  verdict: GradeVerdict | null;
  title: string;
  courseTitle: string | null;
  /** Where it leads in the portal, a path such as /learn/<course>/<lesson>. */
  path: string;
}

export interface NotificationsList {
  notifications: NotificationView[];
  unread: number;
}

/** Marks the given entries read; without ids, all of the person's. */
export const MarkNotificationsRead = z.object({ ids: z.array(z.uuid()).min(1).max(200).optional() });
export type MarkNotificationsRead = z.infer<typeof MarkNotificationsRead>;

export interface NotificationSettingsView {
  email: Record<MailedNotificationKind, boolean>;
}

export const SaveNotificationSettings = z.object({
  email: z.object({ submission_graded: z.boolean() }).partial().strict(),
});
export type SaveNotificationSettings = z.infer<typeof SaveNotificationSettings>;
