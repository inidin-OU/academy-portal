/** The shapes of the mail texts: the kinds, the values a mail fills in, and one language's texts. */
import type { TextLocale } from "@academy/contracts";

/** The transactional messages available to the branded mail renderer. */
export type Kind =
  | "magic"
  | "reset"
  | "invite"
  | "organisation_confirm"
  | "account_deletion_scheduled"
  | "message"
  | "registered"
  | "cancelled"
  | "rescheduled"
  | "mentoring_booked"
  | "mentoring_cancelled"
  | "welcome"
  | "sso_expiry"
  | "training_assigned"
  | "training_suggested"
  | "training_due"
  | "training_overdue"
  | "compliance_digest"
  | "account_deleted"
  | "account_inactive"
  | "account_inactive_erased"
  | "course_sources_changed"
  | "platform_invite"
  | "voucher"
  | "email_changed"
  | "email_change_confirm"
  | "email_change_taken"
  | "email_change_notice"
  | "passkey_added"
  | "device_paired"
  | "webhook_paused"
  | "premium_cancelled"
  | "premium_withdrawn"
  | "premium_review"
  | "declaration_received"
  | "premium_started"
  | "premium_trial_ending"
  | "premium_year_ending"
  | "plan_usage"
  | "plan_change_blocked"
  | "beta_plan_ending"
  | "pro_monthly"
  | "companion_news"
  | "marketplace_seller_missing"
  | "purchase_confirmed"
  | "contract_new_version"
  | "contract_to_accept"
  | "restriction_notice"
  | "restriction_lifted"
  | "mascot_block_lifted"
  | "export_ready"
  | "maintenance_announced"
  | "maintenance_changed"
  | "maintenance_cancelled"
  | "maintenance_live_affected"
  | "rights_exception"
  | "rights_lift_announced"
  | "support_action"
  | "support_action_admins"
  | "organisation_erasure_notice"
  | "organisation_erased"
  | "marketplace_terms_changed"
  | "marketplace_terms_withdrawn"
  | "notice_received"
  | "notice_decided"
  | "statement_of_reasons"
  | "notice_to_organisation"
  | "knowledge_upload_decided"
  | "knowledge_uploads_waiting"
  | "submission_graded"
  | "lms_guests_erasure"
  | "lms_link_request";
export type TemplateKind = Kind | "hr_sync_failed";
export interface Vars {
  tenantId?: string;
  name: string;
  organisation: string;
  link: string;
  inviter?: string;
  /** For "message": the conversation's subject (never the message itself); for "registered" and "cancelled": the session's title; for "sso_expiry": the connection's name; for "platform_invite": the role; for "ticket_*": the ticket (number and subject); for "email_changed" and "email_change_confirm": the new address; for "email_change_notice": the new one shortened, and `inviter` is whom to write to. */
  topic?: string;
  /** For "registered" and "cancelled": when the session starts, formatted for the person; for "sso_expiry": the expiry date; for "ticket_update": what changed. */
  when?: string;
  /** For "course_sources_changed": how many lessons are flagged; for "notice_to_organisation": the days the organisation has to decide (ADR 0351); for "knowledge_uploads_waiting": how many uploads wait (ADR 0400). */
  count?: number;
  /** For "ticket_*": answering by replying to the email reaches the ticket (ADR 0030). */
  replyable?: boolean;
  /** For "premium_*": the contract's or the declaration's details, one paragraph per line (ADR 0092). */
  details?: string;
  /** For appointments (ADR 0091): where the calendar entry is, said in a line of its own. */
  calendar?: CalendarNote;
  /**
   * A promotional email (ADR 0297): the link that unsubscribes without signing in. Shown in the
   * email and given as List-Unsubscribe with one-click unsubscribing (RFC 8058).
   */
  unsubscribe?: string;
}

/** The lines of a maintenance announcement under its intro (ADR 0284). */
export interface MaintenanceLines {
  save: (start: string) => string;
  courses: string;
  lab: string;
  live: string;
  liveHost: string;
  liveGuest: string;
  payments: string;
  note: (n: string) => string;
}

export type CalendarNote = "attached" | "outlook" | "removed" | "removed_outlook";

export interface Copy {
  subject: (v: Vars) => string;
  intro: (v: Vars) => string;
  button: string;
  expiry: string;
  ignore: string;
}

/** One language's texts: each kind's copy, and the lines every mail shares. */
export type Lang = Record<TemplateKind, Copy> & {
  hello: (n: string) => string;
  fallback: string;
  replyByMail: string;
  calendar: Record<CalendarNote, string>;
  maintenance: MaintenanceLines;
  unsubscribe: { line: string; link: string };
};

/** All languages' texts. */
export type Texts = Record<TextLocale, Lang>;
