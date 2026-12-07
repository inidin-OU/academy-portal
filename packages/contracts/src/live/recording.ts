/** Recording live sessions (ADR 0309): how and whom a recording takes in, consent, and the recording itself. */
import { z } from "zod";

/** auto: recorded from the start; manual: when the host starts it; off: never (the default, ADR 0309). */
export const recordingModes = ["auto", "manual", "off"] as const;
/** One of the recording modes. */
export type RecordingMode = (typeof recordingModes)[number];

/**
 * Who a recording takes in (ADR 0309). consenting: everyone who agreed; presenters: only the host
 * and the presenters who agreed, and what they show; attendees are never recorded, and their
 * questions stay out of what is kept with the recording.
 */
export const recordingScopes = ["consenting", "presenters"] as const;
/** One of the recording scopes. */
export type RecordingScope = (typeof recordingScopes)[number];

/**
 * The words a participant agrees to before a live session records them (Art. 7(1) GDPR, ADR 0309).
 * {organisation} and {days} are filled in where it is shown; the record keeps this
 * version, the period and the way of recording. A new version asks everyone anew.
 */
export const LIVE_RECORDING_CONSENT = {
  version: "2026-11-10",
  text: "Record me in this live session of {organisation}: my picture and voice, my shared screen and my name on the picture while the recording runs, and what I say in live captions. The recording is for watching the session again later. Those who may see the session watch it (for a course session also in the course), and so do the organisation's trainers and administrators. It is kept for {days} days after the session, then deleted. My chat messages, questions and poll votes are not part of it. It is not published, not used for advertising and not used to train AI. I can take part without being recorded, and withdraw at any time, in the session or on its page afterwards: from then on I am not recorded, and a recording I am already in is hidden from viewers.",
} as const;

/** A participant's choice about being recorded, or to withdraw it (`agreed: false`). */
export const RecordingConsentRequest = z.object({
  agreed: z.boolean(),
  /** The version of the words the person was shown (needed to agree). */
  version: z.string().trim().min(1).max(40).optional(),
  locale: z.string().trim().min(2).max(10).optional(),
});
/** The recording choice as sent. */
export type RecordingConsentRequest = z.input<typeof RecordingConsentRequest>;

/** My choice about being recorded in a session. */
export interface MyRecordingConsent {
  /** Whether I am asked: recording is planned and it would take me in (presenters only: not attendees). */
  asked: boolean;
  /** null: not chosen yet, so not recorded. */
  decision: "agreed" | "declined" | null;
  decidedAt: string | null;
  /** The version of the words I agreed to. */
  version: string | null;
  /** I am in a recording already (the recording ran while I agreed). */
  inRecording: boolean;
  /** The organisation that records (named in the words). */
  organisation: string;
}

/** For the host's recorder: who may be recorded right now, and how many chose what. */
export interface RecordingConsents {
  recordable: string[];
  agreed: number;
  declined: number;
  pending: number;
}

/** The organisation's default period for live session recordings (Manage → Data retention). */
export const LiveRecordingSettings = z.object({ keepDays: z.number().int().min(1).max(3650) });
/** The recording period setting, as parsed. */
export type LiveRecordingSettings = z.infer<typeof LiveRecordingSettings>;

/** The host starts or stops recording (the browser records; everyone is told). */
export const RecordingStateRequest = z.object({ recording: z.boolean() });

/** A session's recording, to watch. */
export interface LiveRecording {
  status: "processing" | "ready" | "failed";
  playbackUrl: string | null;
  posterUrl: string | null;
  /** Hidden from viewers after a withdrawal; only the host and administrators get it (ADR 0309). */
  hidden?: boolean;
}
