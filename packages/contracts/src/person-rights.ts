import { z } from "zod";

// ── The rights of the person (ADR 0293): restriction (Art. 18 GDPR), objection to profiling
// (Art. 21), the recipients told of a change (Art. 19), and consents that can be proven (Art. 7) ──

/**
 * Why a person restricts the processing of their data, as Art. 18(1) GDPR lists the cases:
 * (a) they contest the data's accuracy, (b) the processing is unlawful and they want restriction
 * instead of erasure, (c) the controller no longer needs the data but they need it for a legal
 * claim, (d) they objected (Art. 21(1)) and the decision is pending.
 */
export const RESTRICTION_GROUNDS = ["accuracy", "unlawful", "legal_claims", "objection"] as const;
export type RestrictionGround = (typeof RESTRICTION_GROUNDS)[number];

/**
 * What a restriction covers (ADR 0297): the person chooses the purposes, all by default. Each maps
 * to the central places in the code that process for it:
 * - ai: an AI working with what the person writes, says or hands in, or with what is known about
 *   them (the companion and its memory, practice, placement, feedback on their language, learning
 *   evidence, dictation and reading aloud);
 * - evaluation: evaluating and profiling their learning (mastery estimate, adaptive path, estimates
 *   and analytics for teachers and the organisation, video watching, recommendations, the Pro report);
 * - reminders: reminders and notifications drawn from their learning data (required trainings and
 *   their escalation to managers, the companion's reminders and news mail, automation rules' mails);
 * - coursework: processing their course work (progress, quiz attempts, hand-ins and their grading,
 *   lab and Creative Space submissions, keeping speaking recordings);
 * - communications: their messages (sending messages and questions, and emails about messages).
 * Sign-in, the person's own access to their data, erasure, contracts and invoices are not among
 * them: a restriction of those is a request the controller handles (a data request or ticket).
 */
export const RESTRICTION_PURPOSES = ["ai", "evaluation", "reminders", "coursework", "communications"] as const;
export type RestrictionPurpose = (typeof RESTRICTION_PURPOSES)[number];

/** Restrict the processing of my data, change what it covers, or lift it (only the person, signed in). */
export const SetRestrictionRequest = z
  .object({
    restricted: z.boolean(),
    ground: z.enum(RESTRICTION_GROUNDS).optional(),
    /** What the restriction covers; default: every purpose. */
    purposes: z.array(z.enum(RESTRICTION_PURPOSES)).min(1).max(RESTRICTION_PURPOSES.length).optional(),
  })
  .refine((v) => !v.restricted || v.ground !== undefined, {
    message: "say why you restrict the processing",
    path: ["ground"],
  });
export type SetRestrictionRequest = z.input<typeof SetRestrictionRequest>;

/**
 * The cases in which restricted data may still be processed (Art. 18(2) GDPR), besides storing it:
 * the person's consent to that processing, legal claims, protecting another person's rights, an
 * important public interest. Only the controller records one, with its reason (ADR 0297).
 */
export const EXCEPTION_BASES = ["consent", "legal_claims", "protection_of_others", "public_interest"] as const;
export type ExceptionBasis = (typeof EXCEPTION_BASES)[number];

/** An exception for one purpose of a person's restriction (the organisation's administrators, or the platform). */
export const RestrictionExceptionRequest = z.object({
  purpose: z.enum(RESTRICTION_PURPOSES),
  basis: z.enum(EXCEPTION_BASES),
  reason: z.string().trim().min(10).max(2000),
});
export type RestrictionExceptionRequest = z.input<typeof RestrictionExceptionRequest>;

/** The controller lifts a restriction: the person is told first, and it ends after the notice period (Art. 18(3)). */
export const LiftRestrictionRequest = z.object({ reason: z.string().trim().min(10).max(2000) });
export type LiftRestrictionRequest = z.input<typeof LiftRestrictionRequest>;

/** Days between telling the person that the controller lifts their restriction and it ending (Art. 18(3), ADR 0297). */
export const LIFT_NOTICE_DAYS = 7;

/** An exception recorded under Art. 18(2): who decided (the organisation, or null for the platform), for what, why. */
export interface RestrictionExceptionView {
  id: string;
  purpose: RestrictionPurpose;
  basis: ExceptionBasis;
  reason: string;
  organisation: string | null;
  since: string;
}

/** The controller's lifting of a restriction: announced to the person, in effect from `effectiveAt`. */
export interface RestrictionLiftView {
  id: string;
  organisation: string | null;
  reason: string;
  announcedAt: string;
  effectiveAt: string;
  /** The notice period is over: the restriction no longer counts where this controller processes. */
  effective: boolean;
}

/** A person's restriction as the controller sees it (Manage → People; the platform for its accounts). */
export interface ControllerRestrictionView {
  restriction: {
    since: string;
    ground: RestrictionGround;
    purposes: RestrictionPurpose[];
    inEffect: RestrictionPurpose[];
  } | null;
  exceptions: RestrictionExceptionView[];
  lift: RestrictionLiftView | null;
  noticeDays: number;
}

/** Object to profiling (mastery estimate, adaptive path, recommendations), or withdraw the objection. */
export const SetProfilingObjectionRequest = z.object({ objected: z.boolean() });
export type SetProfilingObjectionRequest = z.input<typeof SetProfilingObjectionRequest>;

/** What the server applies to a person: a restricted evaluation means no profiling either. */
export interface PersonRightsState {
  /** Some purpose is restricted where this controller processes (its exceptions and a lifting in effect count). */
  restricted: boolean;
  profilingObjected: boolean;
  /** The person asked for a restriction, whatever this controller decided on it (ADR 0297); for its review. */
  restrictionRequested?: boolean;
}

/** The consents a person gives in the portal, each with its own text. */
export const CONSENT_KINDS = [
  "keep_recordings",
  "photo_public",
  "trainer_listing",
  "organisation_offers",
  "course_recommendations",
] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];

/**
 * The text each consent is given to, in English (the portal shows its translation, and the record
 * keeps which language it was shown in). A changed text is a new version: the record keeps the
 * version and the hash of this text, so it can be shown which words the person agreed to.
 * {organisation} is the organisation's name.
 */
export const CONSENT_TEXTS: Record<ConsentKind, { version: string; text: string }> = {
  keep_recordings: {
    version: "2026-11-10",
    text: "Keep my recordings of speaking tasks in language courses for 30 days, so I can listen to them again. They are encrypted with my own key: only I can play them, my teachers and my organisation never hear them. I can withdraw this at any time; the recordings kept are then deleted.",
  },
  photo_public: {
    version: "2026-11-10",
    text: "Show my profile photo on the public pages of {organisation}, such as my trainer profile and the course page, where people who are not signed in see it too. I can withdraw this at any time; the photo then moves to a new private address and the public pages stop showing it.",
  },
  trainer_listing: {
    version: "2026-11-10",
    text: "{organisation} may show me on its public course page, with a public profile page of my own: my name, headline, bio and public courses, and my photo if I made it public. Anyone on the internet can see it. I can withdraw this at any time; the entry and the page are then removed.",
  },
  organisation_offers: {
    version: "2026-11-10",
    text: "{organisation} may email me its offers, such as vouchers and new courses. Emails about my bookings, payments and sessions come anyway. I can withdraw this at any time under My account → My data, or with the unsubscribe link in each email, without signing in.",
  },
  course_recommendations: {
    version: "2026-11-10",
    text: "Email me when my learning companion has news for me: new courses that fit what I want to learn, also courses of other organisations from the public catalogue, and reminders of my learning path. At most one email a day; it only says that there is news, not what. I can withdraw this at any time under My account → My data, or with the unsubscribe link in each email, without signing in.",
  },
};

/**
 * The promotional emails and the consent each needs (ADR 0297): sent only while the person's
 * consent is in force, each with a link that unsubscribes without signing in. Every other email the
 * portal sends is a service email (needed for the contract or a legal duty) and carries no promotion.
 */
export const PROMOTIONAL_CONSENTS = [
  "course_recommendations",
  "organisation_offers",
] as const satisfies readonly ConsentKind[];
export type PromotionalConsent = (typeof PROMOTIONAL_CONSENTS)[number];

/**
 * How a consent ended: the person withdrew it, it was given again to a newer text, it was switched
 * off because its words were not on record (ADR 0297), the person unsubscribed by the link in an
 * email, or the membership was erased.
 */
export const CONSENT_ENDINGS = ["person", "replaced", "unproven", "unsubscribe_link", "erasure"] as const;
export type ConsentEnding = (typeof CONSENT_ENDINGS)[number];

/** Give or withdraw a consent; `version` is the text's version the person was shown (needed to give it). */
export const SetConsentRequest = z.object({
  given: z.boolean(),
  version: z.string().trim().min(1).max(40).optional(),
  /** The membership it is for (one of the person's organisations); default: the session's. */
  membershipId: z.uuid().optional(),
  /** The language the text was shown in. */
  locale: z.string().trim().min(2).max(10).optional(),
});
export type SetConsentRequest = z.input<typeof SetConsentRequest>;

/** One consent as the person sees it in My account → Data. */
export interface ConsentView {
  kind: ConsentKind;
  membershipId: string;
  organisation: string;
  given: boolean;
  givenAt: string | null;
  /** The text's version it was given to; "unrecorded" for a choice made before consents were recorded (ADR 0293). */
  version: string | null;
  /** The version the person would be asked to now. */
  currentVersion: string;
  /**
   * When an earlier choice was switched off because the words the person agreed to are not on
   * record (ADR 0297), while it has not been given again since; null otherwise.
   */
  suspendedAt: string | null;
}

/** A past consent, given and maybe withdrawn: the proof the person can see. */
export interface ConsentRecordView {
  kind: ConsentKind;
  organisation: string;
  version: string;
  locale: string | null;
  givenAt: string;
  givenVia: "account" | "booking" | "learning" | "migration";
  withdrawnAt: string | null;
  /** How it ended; null for one ended before this was recorded. */
  withdrawnVia: ConsentEnding | null;
}

/**
 * Who received the person's data (Art. 19 GDPR, last sentence): the person can ask, so they see it.
 * - organisation: an organisation they belong to or learn at;
 * - automation: the organisation's webhooks that receive person events (count only, no addresses);
 * - hr_system: the organisation's HR system that is linked to them;
 * - chat: the organisation's Slack or Microsoft Teams that delivered messages to them;
 * - calendar: their own calendar subscription;
 * - ai_service: an AI service that processed what they asked or wrote.
 */
export const RECIPIENT_KINDS = ["organisation", "automation", "hr_system", "chat", "calendar", "ai_service"] as const;
export type RecipientKind = (typeof RECIPIENT_KINDS)[number];

/** How a change reaches the recipient: a notice to its administrators, an event, or not automatically. */
export type RecipientNotified = "notice" | "event" | "not_automatic";

export interface RecipientView {
  kind: RecipientKind;
  /** The organisation's or the service's name. */
  name: string;
  /** The organisation the recipient belongs to; null for the platform's own. */
  organisation: string | null;
  /** E.g. "personio", "slack", the number of automations. */
  detail: string | null;
  notified: RecipientNotified;
}

/** The changes recipients are told of (Art. 19): rectification, erasure, restriction and its end. */
export const RIGHTS_CHANGES = ["rectified", "erased", "restricted", "restriction_lifted"] as const;
export type RightsChange = (typeof RIGHTS_CHANGES)[number];

/** A notice the platform sent for the person (Art. 19). */
export interface RightsNoticeView {
  change: RightsChange;
  /** The organisation told; null: the platform's team. */
  organisation: string | null;
  at: string;
}

/** My account → Data: my rights' state, my consents, who received my data and whom we told. */
export interface MyRightsView {
  restriction: {
    since: string;
    ground: RestrictionGround;
    purposes: RestrictionPurpose[];
    /** Who reviews the request: each organisation (its name), null for the platform (a platform account). */
    reviewers: (string | null)[];
    /** Exceptions the controllers recorded under Art. 18(2). */
    exceptions: RestrictionExceptionView[];
    /** A controller's lifting, announced or in effect. */
    lifts: RestrictionLiftView[];
  } | null;
  profilingObjected: { since: string } | null;
  consents: ConsentView[];
  history: ConsentRecordView[];
  recipients: RecipientView[];
  notices: RightsNoticeView[];
}
