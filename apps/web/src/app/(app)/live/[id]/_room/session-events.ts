// The live room's session channel: how its events change the local state (`reduce`), and where the
// events that are not state go (`routeSessionEvent`).
import type { BoardUpdate, LiveSessionState, ModerationAction, Poll, Question, SessionEvent } from "@academy/contracts";

/** A poll update; my own vote is kept (broadcasts carry no per-viewer fields). */
function applyPoll(s: LiveSessionState, update: Omit<Poll, "myVote">): LiveSessionState {
  const existing = s.polls.find((p) => p.id === update.id);
  const poll: Poll = {
    ...update,
    myVote: existing?.myVote ?? null,
    correctOptionId: update.correctOptionId ?? existing?.correctOptionId ?? null,
  };
  return { ...s, polls: existing ? s.polls.map((p) => (p.id === poll.id ? poll : p)) : [...s.polls, poll] };
}

/** A question update; my own upvote is kept, dismissed ones go, open ones first, then by votes. */
function applyQuestion(s: LiveSessionState, update: Omit<Question, "votedByMe">): LiveSessionState {
  if (update.status === "dismissed") return { ...s, questions: s.questions.filter((q) => q.id !== update.id) };
  const existing = s.questions.find((q) => q.id === update.id);
  const question: Question = { ...update, votedByMe: existing?.votedByMe ?? false };
  const questions = existing
    ? s.questions.map((q) => (q.id === question.id ? question : q))
    : [...s.questions, question];
  return {
    ...s,
    questions: questions.sort(
      (a, b) =>
        Number(a.status !== "open") - Number(b.status !== "open") ||
        b.votes - a.votes ||
        a.createdAt.localeCompare(b.createdAt),
    ),
  };
}

/** Applies a session-channel event to local state. Per-viewer fields (my vote, my upvote) are kept. */
export function reduce(s: LiveSessionState, e: SessionEvent): LiveSessionState {
  switch (e.kind) {
    case "status":
      return { ...s, session: e.session };
    case "stage":
      return { ...s, session: { ...s.session, presenting: e.presenting } };
    case "participants": {
      const me = e.participants.find((p) => p.userId === s.me.userId) ?? s.me;
      return { ...s, participants: e.participants, me };
    }
    case "poll":
      return applyPoll(s, e.poll);
    case "question":
      return applyQuestion(s, e.question);
    case "chat":
      return s.chat.some((m) => m.id === e.message.id) ? s : { ...s, chat: [...s.chat, e.message] };
    case "recording":
      return { ...s, session: { ...s.session, recordingLearningObjectId: e.learningObjectId } };
    case "files":
      return { ...s, files: e.files };
    case "captions":
      return { ...s, session: { ...s.session, captions: e.captions } };
    default:
      return s;
  }
}

type CaptionEvent = Extract<SessionEvent, { kind: "caption" | "caption_translation" }>;

/** Where the session channel's events go besides the state. */
export interface SessionEventHandlers {
  /** My own user id (my own strokes and moderations are told apart by it). */
  selfId: string | undefined;
  board: (update: BoardUpdate, from: string) => void;
  breakoutMessage: (from: string, text: string) => void;
  moderation: (action: ModerationAction) => void;
  caption: (event: CaptionEvent) => void;
  refreshRecordable: () => void;
  reaction: (emoji: string, name: string) => void;
  /** Everything else changes the state (see `reduce`). */
  apply: (event: SessionEvent) => void;
}

/** Sends one session-channel event where it belongs. */
export function routeSessionEvent(event: SessionEvent, on: SessionEventHandlers): void {
  if (event.kind === "board") {
    // Relayed by the server (no media server); one's own strokes come back too.
    if (event.from !== on.selfId) on.board(event.update, event.from);
    return;
  }
  if (event.kind === "breakout_message") {
    on.breakoutMessage(event.from, event.text);
    return;
  }
  if (event.kind === "moderation") {
    if (event.userId === on.selfId) on.moderation(event.action);
    return;
  }
  if (event.kind === "caption" || event.kind === "caption_translation") {
    on.caption(event);
    return;
  }
  if (event.kind === "recording_consents") {
    on.refreshRecordable();
    return;
  }
  if (event.kind === "participants") on.refreshRecordable();
  if (event.kind === "reaction") {
    on.reaction(event.emoji, event.from.name);
    return;
  }
  on.apply(event);
}
