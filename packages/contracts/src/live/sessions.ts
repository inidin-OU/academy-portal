/** Live sessions and series: planning them, who takes part, and how the catalog and registration show them. */
import { z } from "zod";
import type { PriceVat, SoldBy } from "../vat";
import { recordingModes, recordingScopes, type RecordingMode, type RecordingScope } from "./recording";
import type { LiveCaptions } from "./captions";
import type { Presenting } from "./stage";
import type { BreakoutRoom } from "./room";

/** The states a live session goes through. */
export const liveSessionStatuses = ["scheduled", "live", "ended", "cancelled"] as const;
/** One of the live session states. */
export type LiveSessionStatus = (typeof liveSessionStatuses)[number];

/**
 * Who a session is for. internal: the organisation's members (or the course's learners);
 * public: also listed in the organisation's public catalog, anyone can register;
 * invite: only people with the invite link. The invite link works for every kind.
 */
export const liveVisibilities = ["internal", "public", "invite"] as const;
/** One of the live session visibilities. */
export type LiveVisibility = (typeof liveVisibilities)[number];

const SessionFields = {
  waitlistEnabled: z.boolean(),
  resourceIds: z.array(z.uuid()).max(20),
  kind: z.enum(["online", "in_person"]),
  location: z.string().trim().max(500),
  attendancePercent: z.number().int().min(1).max(100),
  attendanceMinutes: z.number().int().min(1).max(1440).nullable(),
  title: z.string().trim().min(2).max(200),
  description: z.string().max(4000),
  scheduledStart: z.iso.datetime({ offset: true }),
  durationMinutes: z.number().int().min(5).max(1440),
  visibility: z.enum(liveVisibilities),
  /** At most this many registrations; null: no limit. */
  capacity: z.number().int().min(1).max(100_000).nullable(),
  /** Further trainers who present with the host from the start. */
  presenterIds: z.array(z.uuid()).max(20),
  /** Paid sessions: registration goes through checkout, like buying a course. Null: free. */
  priceCents: z.number().int().min(50).max(10_000_000).nullable(),
  currency: z.string().regex(/^[a-z]{3}$/),
  recordingMode: z.enum(recordingModes),
  recordingScope: z.enum(recordingScopes),
  /** Days the recording is kept after the session; default: the organisation's period. */
  recordingKeepDays: z.number().int().min(1).max(3650),
};

/** A new live session, with the defaults a plain online session gets. */
export const CreateLiveSessionRequest = z.object({
  ...SessionFields,
  waitlistEnabled: SessionFields.waitlistEnabled.default(false),
  resourceIds: SessionFields.resourceIds.default([]),
  kind: SessionFields.kind.default("online"),
  location: SessionFields.location.default(""),
  attendancePercent: SessionFields.attendancePercent.default(80),
  attendanceMinutes: SessionFields.attendanceMinutes.default(null),
  description: SessionFields.description.default(""),
  durationMinutes: SessionFields.durationMinutes.default(60),
  visibility: SessionFields.visibility.default("internal"),
  capacity: SessionFields.capacity.default(null),
  presenterIds: SessionFields.presenterIds.default([]),
  priceCents: SessionFields.priceCents.default(null),
  currency: SessionFields.currency.default("eur"),
  recordingMode: SessionFields.recordingMode.default("off"),
  recordingScope: SessionFields.recordingScope.default("consenting"),
  recordingKeepDays: SessionFields.recordingKeepDays.optional(),
  courseId: z.uuid().optional(),
});
/** The new live session as sent, before defaults apply. */
export type CreateLiveSessionRequest = z.input<typeof CreateLiveSessionRequest>;

/**
 * A series: the same session on several dates (each start; the planning's `scheduledStart` is
 * ignored). One registration, and for paid series one payment, covers every date.
 */
export const CreateLiveSeriesRequest = CreateLiveSessionRequest.omit({ scheduledStart: true }).extend({
  starts: z
    .array(SessionFields.scheduledStart)
    .min(2)
    .max(52)
    .refine((xs) => new Set(xs.map((x) => Date.parse(x))).size === xs.length, { message: "each date once" }),
});
/** The new series as sent, before defaults apply. */
export type CreateLiveSeriesRequest = z.input<typeof CreateLiveSeriesRequest>;

/** Where a session stands in its series. */
export interface SeriesPart {
  id: string;
  /** 1-based, by date. */
  index: number;
  count: number;
}

/** Changes to a live session: any of its fields, at least one. */
export const UpdateLiveSessionRequest = z
  .object({ ...SessionFields, courseId: z.uuid().nullable(), participantUploads: z.boolean() })
  .partial()
  .refine((b) => Object.keys(b).length > 0, { message: "nothing to change" });
/** The live session changes as sent. */
export type UpdateLiveSessionRequest = z.input<typeof UpdateLiveSessionRequest>;

/** What someone is in a live session: the host, a presenter or an attendee. */
export type ParticipantRole = "host" | "presenter" | "attendee";

/** Someone in a live session, with what they may do there right now. */
export interface Participant {
  userId: string;
  name: string;
  /** host: leads the session; presenter: presents and moderates; attendee: takes part. */
  role: ParticipantRole;
  /** Host or presenter (kept for older clients: "on stage" meant "presenting"). */
  onStage: boolean;
  handRaised: boolean;
  /** An attendee may switch their microphone on (hosts and presenters always may). */
  maySpeak: boolean;
  /** Breakout room number, or null when in the main room. */
  breakoutRoom: number | null;
}

/** A live session as the people who may see it get it: plan, state, stage, recording and registrations. */
export interface LiveSession {
  waitlistEnabled?: boolean;
  resourceIds?: string[];
  kind: "online" | "in_person";
  location: string;
  attendancePercent: number;
  attendanceMinutes: number | null;
  id: string;
  title: string;
  description: string;
  status: LiveSessionStatus;
  scheduledStart: string;
  startedAt: string | null;
  endedAt: string | null;
  courseId: string | null;
  /** Title of the course the session belongs to, so people know where they are. */
  courseTitle: string | null;
  hostId: string;
  hostName: string;
  breakoutsOpen: boolean;
  /** Participants may share files (trainers always may). */
  participantUploads: boolean;
  /** While breakouts are open for a set time: when they close. */
  breakoutsEndAt: string | null;
  recordingMode: RecordingMode;
  /** Live captions: on for everyone, and the language spoken (ISO 639-1). */
  captions: LiveCaptions;
  /** Being recorded right now (everyone in the session is shown this). */
  recordingNow: boolean;
  /** A recording was uploaded; it plays for those who may see the session. */
  hasRecording: boolean;
  /** Learning object holding the processed recording, once uploaded (course sessions). */
  recordingLearningObjectId: string | null;
  /** Who the recording takes in (ADR 0309). */
  recordingScope: RecordingScope;
  /** Days the recording is kept after the session; null: no period (recorded before periods existed). */
  recordingKeepDays: number | null;
  /** The recording ran at some point (participants who come later are asked too). */
  recordingRan: boolean;
  /** Someone in the recording withdrew: only the host and administrators can still open it. */
  recordingHidden: boolean;
  /** The period passed: the recording was deleted. */
  recordingExpired: boolean;
  /** Invite-only (e.g. a 1:1 mentoring session). */
  private: boolean;
  /** The mentoring workspace this room belongs to (only its two members can open it), or null. */
  mentoringWorkspaceId: string | null;
  /** What a presenter shows on the stage right now; null: the presenter's camera fills it. */
  presenting: Presenting | null;
  durationMinutes: number;
  visibility: LiveVisibility;
  capacity: number | null;
  /** Active registrations. */
  registrations: number;
  /** The viewer registered for it. */
  registered: boolean;
  /** Null: free. */
  priceCents: number | null;
  currency: string;
  /** While breakouts are open. */
  breakoutRooms: BreakoutRoom[];
  /** Part of a series (null: a single date). */
  series: SeriesPart | null;
}

/** For the host and admins: the invite link's code, who registered, who presents. */
export interface LiveSessionManagement {
  inviteCode: string;
  registrations: {
    userId: string;
    name: string;
    email: string;
    source: "catalog" | "invite" | "purchase";
    createdAt: string;
  }[];
  presenters: { userId: string; name: string }[];
}

/** A session on the public catalog page, or opened through an invite link. */
export interface PublicLiveEvent {
  waitlistEnabled?: boolean;
  kind: "online" | "in_person";
  location: string;
  id: string;
  title: string;
  description: string;
  scheduledStart: string;
  durationMinutes: number;
  status: LiveSessionStatus;
  hostName: string;
  courseTitle: string | null;
  /** Places left, or null without a limit. */
  seatsLeft: number | null;
  /** Only reachable through the invite link (not listed). */
  inviteOnly: boolean;
  /** Null: free. */
  priceCents: number | null;
  currency: string;
  /** Recorded from the start (said before people register). */
  recordedAutomatically: boolean;
  /** Ended with a recording to watch (for those who may see the session). */
  replay: boolean;
  series: SeriesPart | null;
}

/** A public session's own page: its series dates, seller, payment and VAT. */
export interface PublicLiveEventDetail extends PublicLiveEvent, SoldBy {
  /** Every date of the series (one registration covers them all). */
  seriesDates: { id: string; scheduledStart: string; durationMinutes: number; status: LiveSessionStatus }[];
  organisation: { slug: string; name: string };
  /** Whether online payment is set up (paid sessions can only be booked then). */
  payments: boolean;
  /** What the price says about VAT (ADR 0287), from how the organisation set up tax. */
  vat: PriceVat;
}

/** Signed-in people register themselves. */
export const RegisterSelfRequest = z.object({
  invite: z.string().max(64).optional(),
  timeZone: z.string().max(64).optional(),
});
/** The self-registration, as parsed. */
export type RegisterSelfRequest = z.infer<typeof RegisterSelfRequest>;
