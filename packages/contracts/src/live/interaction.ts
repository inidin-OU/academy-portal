/** Taking part in a live session: polls, questions, chat, shared files, reactions and my own notes. */
import { z } from "zod";
import { RichDoc, type RichNode } from "../presentations";

/** One answer of a poll, with its votes so far. */
export interface PollOption {
  id: string;
  text: string;
  votes: number;
}

/** A poll in a session, with my vote and (once closed) the correct answer. */
export interface Poll {
  id: string;
  question: string;
  options: PollOption[];
  status: "open" | "closed";
  /** Only revealed once the poll is closed (and always to hosts). */
  correctOptionId: string | null;
  myVote: string | null;
  totalVotes: number;
}

/** A question asked in a session, with its votes and answer. */
export interface Question {
  id: string;
  text: string;
  authorName: string;
  votes: number;
  votedByMe: boolean;
  status: "open" | "answered" | "dismissed";
  answer: string | null;
  /** AI-drafted answer awaiting moderator review (only shown to moderators). */
  aiDraft: string | null;
  createdAt: string;
}

/** A chat message in a session, optionally with a file attached. */
export interface ChatMessage {
  id: string;
  userId: string;
  name: string;
  text: string;
  createdAt: string;
  /** An attached file of the session (null once it was deleted). */
  file?: { id: string; name: string; sizeBytes: number } | null;
}

/**
 * A file shared in a session. `url` downloads it for a while, signed in (ADR 0337): the signed
 * address and the session together.
 */
export interface LiveFile {
  id: string;
  name: string;
  sizeBytes: number;
  uploadedBy: { userId: string; name: string } | null;
  createdAt: string;
  url: string;
  /** Made by a model: its uploader said so, or its Content Credentials do (ADR 0317). Absent: not known to be. */
  aiGenerated?: boolean;
}
/** What may be shared: documents, slides, spreadsheets, pictures, text and archives. */
export const LIVE_FILE_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  txt: "text/plain",
  csv: "text/csv",
  md: "text/markdown",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
  zip: "application/zip",
};
/** The largest file that may be shared in a session (50 MiB). */
export const LIVE_FILE_MAX_BYTES = 50 * 1024 * 1024;

/** A new poll: the question, two to six options, and optionally the correct one. */
export const CreatePollRequest = z.object({
  question: z.string().min(1).max(300),
  options: z.array(z.string().min(1).max(200)).min(2).max(6),
  /** Optional: makes the poll a knowledge check whose result feeds mastery. */
  correctOptionIndex: z.number().int().min(0).max(5).optional(),
});
/** The new poll as sent. */
export type CreatePollRequest = z.input<typeof CreatePollRequest>;

/** A vote for one option of a poll. */
export const VoteRequest = z.object({ optionId: z.string().min(1).max(64) });
/** A question asked in the session. */
export const AskQuestionRequest = z.object({ text: z.string().trim().min(3).max(500) });
/** A moderator answers, dismisses or reopens a question. */
export const AnswerQuestionRequest = z.object({
  status: z.enum(["answered", "dismissed", "open"]),
  answer: z.string().max(2000).optional(),
});
/** My notes in a session: one page, only for me, also after the end. */
export interface LiveNote {
  doc: RichNode;
  updatedAt: string;
}
/** Saves my notes page of a session. */
export const SaveLiveNoteRequest = z.object({ doc: RichDoc });
/** The notes page to save, as parsed. */
export type SaveLiveNoteRequest = z.infer<typeof SaveLiveNoteRequest>;

/** A chat message: some text, a file of the session, or both. */
export const ChatRequest = z
  .object({ text: z.string().trim().max(1000).default(""), fileId: z.uuid().optional() })
  .refine((b) => b.text.length > 0 || b.fileId, { message: "write something or attach a file" });

/** The emoji reactions people can send in a session. */
export const REACTIONS = ["👍", "👏", "🎉", "❤️", "😂", "🤔"] as const;

/** A question still open after its session ended: for the host (or admins) to follow up. */
export interface OpenLiveQuestion {
  id: string;
  text: string;
  authorName: string;
  votes: number;
  /** An AI-drafted answer waits for review. */
  hasDraft: boolean;
  createdAt: string;
  sessionId: string;
  sessionTitle: string;
  endedAt: string | null;
}
