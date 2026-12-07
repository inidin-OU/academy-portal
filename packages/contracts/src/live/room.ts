/** The live room: its full state, moderation and breakout rooms, and the events on the session channel. */
import { z } from "zod";
import type { LiveSession, Participant } from "./sessions";
import type { MyRecordingConsent } from "./recording";
import type { Presenting, BoardUpdate } from "./stage";
import type { ChatMessage, LiveFile, Poll, Question } from "./interaction";
import type { MediaConfig } from "./media";
import type { CaptionLanguage, LiveCaptions, TranscriptLine } from "./captions";

/** Everything a client needs to show the room on joining or reconnecting. */
export interface LiveSessionState {
  /** Speech recognition is set up on this platform, so captions can be turned on. */
  captionsAvailable: boolean;
  /** The organisation has DeepL connected, so captions can be shown in other languages. */
  translationAvailable: boolean;
  session: LiveSession;
  me: Participant;
  participants: Participant[];
  polls: Poll[];
  questions: Question[];
  chat: ChatMessage[];
  files: LiveFile[];
  media: MediaConfig;
  /** My choice about being recorded (ADR 0309). */
  recordingConsent: MyRecordingConsent;
}

/** The host brings someone on stage as a presenter, or back to the audience. */
export const StageRequest = z.object({ userId: z.uuid(), onStage: z.boolean() });
/** Raises or lowers my hand. */
export const HandRequest = z.object({ raised: z.boolean() });
/** A moderator lets an attendee speak, or takes it back. */
export const SpeakRequest = z.object({ allowed: z.boolean() });
/** `lock`: also take away the right to speak, so they cannot unmute themselves. */
export const MuteRequest = z.object({ lock: z.boolean().default(false) });
/** Opens breakout rooms: how many, whether people are spread across them, and for how long. */
export const OpenBreakoutsRequest = z.object({
  rooms: z.number().int().min(2).max(20),
  /** Spread the people present across the rooms; false: everyone stays, moderators assign. */
  distribute: z.boolean().default(true),
  /** How long the rooms run; without it, until a moderator closes them. */
  minutes: z.number().int().min(1).max(240).optional(),
});
/** The breakout rooms to open, as sent. */
export type OpenBreakoutsRequest = z.input<typeof OpenBreakoutsRequest>;

/** Sets the time left anew (e.g. 5 more minutes), or null: no set end. */
export const BreakoutTimerRequest = z.object({ minutes: z.number().int().min(1).max(240).nullable() });
/** The breakout timer as sent. */
export type BreakoutTimerRequest = z.input<typeof BreakoutTimerRequest>;

/** Moves people between rooms; room null: back to the main room. */
export const MoveToRoomsRequest = z.object({
  moves: z
    .array(z.object({ userId: z.uuid(), room: z.number().int().min(1).max(50).nullable() }))
    .min(1)
    .max(500),
});
/** The moves between rooms, as parsed. */
export type MoveToRoomsRequest = z.infer<typeof MoveToRoomsRequest>;

/** Gives a breakout room a name. */
export const RenameRoomRequest = z.object({ name: z.string().trim().min(1).max(80) });
/** A moderator's message to every breakout room. */
export const BroadcastRequest = z.object({ text: z.string().trim().min(1).max(500) });
/** Opens or closes the board on a breakout room's stage. */
export const RoomBoardRequest = z.object({ open: z.boolean() });

/** An open breakout room. */
export interface BreakoutRoom {
  number: number;
  /** Null: shown as "Room <number>". */
  name: string | null;
  /** The room's shared whiteboard, once someone opened one. */
  whiteboardId: string | null;
  /** The board fills the room's stage. */
  boardOpen: boolean;
}

/**
 * Events on the session channel `tenant:{t}/session:{id}`. Clients apply them
 * to their local state; a reconnecting client refetches the full state.
 */
export type SessionEvent =
  | { kind: "status"; session: LiveSession }
  /** The stage changed: someone started or stopped presenting. */
  | { kind: "stage"; presenting: Presenting | null }
  | { kind: "participants"; participants: Participant[] }
  | { kind: "poll"; poll: Omit<Poll, "myVote"> }
  | { kind: "question"; question: Omit<Question, "votedByMe"> }
  | { kind: "chat"; message: ChatMessage }
  | { kind: "reaction"; emoji: string; from: { userId: string; name: string } }
  | { kind: "recording"; learningObjectId: string }
  /** Someone chose about being recorded: the recorder asks who may be recorded now (no names here). */
  | { kind: "recording_consents" }
  /** The session's files changed (one added or removed): the whole list. */
  | { kind: "files"; files: LiveFile[] }
  /** Whiteboard strokes relayed by the server (when there is no media server to carry them). */
  | { kind: "board"; from: string; update: BoardUpdate }
  /** A moderator's message to every breakout room. */
  | { kind: "breakout_message"; text: string; from: string }
  /** A moderator acted on one person; their browser follows (stops the track, leaves the room). */
  | { kind: "moderation"; userId: string; action: ModerationAction }
  /** Captions were turned on or off, or the spoken language changed. */
  | { kind: "captions"; captions: LiveCaptions }
  /** A new line of what was said (in the spoken language). */
  | { kind: "caption"; line: TranscriptLine }
  /** A line in a language someone in the room reads captions in. */
  | { kind: "caption_translation"; id: string; language: CaptionLanguage; text: string };

/** What a moderator did to one person in the room. */
export type ModerationAction = "muted" | "camera_off" | "removed" | "speak_allowed" | "speak_revoked";
