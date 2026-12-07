// Tests of how session-channel events change the live room's state and where the other events go.
import { describe, expect, it, vi } from "vitest";
import type { LiveSessionState, Participant, Poll, Question, SessionEvent } from "@academy/contracts";
import { reduce, routeSessionEvent, type SessionEventHandlers } from "./session-events";

const me = { userId: "me", name: "Me", role: "attendee", onStage: false } as Participant;

function stateOf(over: Partial<LiveSessionState> = {}): LiveSessionState {
  return {
    session: { presenting: null, captions: { on: false, language: null } },
    me,
    participants: [me],
    polls: [],
    questions: [],
    chat: [],
    files: [],
    ...over,
  } as unknown as LiveSessionState;
}

const question = (id: string, votes: number, status: Question["status"], createdAt: string, votedByMe = false) =>
  ({ id, votes, status, createdAt, votedByMe, text: id }) as Question;

describe("reduce", () => {
  it("takes my own entry from a new participant list", () => {
    const meOnStage = { ...me, onStage: true };
    const next = reduce(stateOf(), { kind: "participants", participants: [meOnStage] });
    expect(next.me).toBe(meOnStage);
    // Not in the list (yet): I stay as I was.
    expect(reduce(stateOf(), { kind: "participants", participants: [] }).me).toBe(me);
  });

  it("keeps my vote and a known correct option on a poll update, and adds new polls", () => {
    const poll = { id: "p", myVote: "a", correctOptionId: "b", status: "open" } as Poll;
    const update = { id: "p", correctOptionId: null, status: "closed" } as unknown as Omit<Poll, "myVote">;
    const next = reduce(stateOf({ polls: [poll] }), { kind: "poll", poll: update });
    expect(next.polls).toEqual([{ id: "p", myVote: "a", correctOptionId: "b", status: "closed" }]);
    const added = reduce(stateOf(), { kind: "poll", poll: update });
    expect(added.polls).toEqual([{ id: "p", myVote: null, correctOptionId: null, status: "closed" }]);
  });

  it("keeps my upvote, drops dismissed questions, and sorts open ones first, then by votes and age", () => {
    const s = stateOf({
      questions: [question("a", 1, "open", "1", true), question("b", 5, "answered", "2")],
    });
    const next = reduce(s, { kind: "question", question: question("c", 3, "open", "3") });
    expect(next.questions.map((q) => q.id)).toEqual(["c", "a", "b"]);
    const upvoted = reduce(next, { kind: "question", question: question("a", 4, "open", "1") });
    expect(upvoted.questions.map((q) => [q.id, q.votedByMe])).toEqual([
      ["a", true],
      ["c", false],
      ["b", false],
    ]);
    const dismissed = reduce(upvoted, { kind: "question", question: question("a", 4, "dismissed", "1") });
    expect(dismissed.questions.map((q) => q.id)).toEqual(["c", "b"]);
  });

  it("adds a chat message once", () => {
    const message = { id: "m" } as never;
    const once = reduce(stateOf(), { kind: "chat", message });
    expect(once.chat).toEqual([message]);
    expect(reduce(once, { kind: "chat", message })).toBe(once);
  });

  it("updates the session's stage, recording and captions, and the files", () => {
    const presenting = { userId: "x", kind: "screen" } as never;
    expect(reduce(stateOf(), { kind: "stage", presenting }).session.presenting).toBe(presenting);
    expect(reduce(stateOf(), { kind: "recording", learningObjectId: "lo" }).session.recordingLearningObjectId).toBe(
      "lo",
    );
    const captions = { on: true, language: "de" };
    expect(reduce(stateOf(), { kind: "captions", captions }).session.captions).toBe(captions);
    expect(reduce(stateOf(), { kind: "files", files: [] }).files).toEqual([]);
  });

  it("leaves the state alone for events it does not hold", () => {
    const s = stateOf();
    expect(reduce(s, { kind: "recording_consents" })).toBe(s);
  });
});

describe("routeSessionEvent", () => {
  function handlers(): SessionEventHandlers & Record<string, ReturnType<typeof vi.fn>> {
    return {
      selfId: "me",
      board: vi.fn(),
      breakoutMessage: vi.fn(),
      moderation: vi.fn(),
      caption: vi.fn(),
      refreshRecordable: vi.fn(),
      reaction: vi.fn(),
      apply: vi.fn(),
    } as never;
  }

  it("passes others' strokes to the boards, not my own", () => {
    const on = handlers();
    routeSessionEvent({ kind: "board", from: "other", update: { u: 1 } as never }, on);
    routeSessionEvent({ kind: "board", from: "me", update: { u: 2 } as never }, on);
    expect(on.board).toHaveBeenCalledTimes(1);
    expect(on.board).toHaveBeenCalledWith({ u: 1 }, "other");
    expect(on.apply).not.toHaveBeenCalled();
  });

  it("follows only moderations aimed at me", () => {
    const on = handlers();
    routeSessionEvent({ kind: "moderation", userId: "other", action: "muted" }, on);
    routeSessionEvent({ kind: "moderation", userId: "me", action: "camera_off" }, on);
    expect(on.moderation).toHaveBeenCalledTimes(1);
    expect(on.moderation).toHaveBeenCalledWith("camera_off");
  });

  it("sends messages, captions, consents and reactions their own way", () => {
    const on = handlers();
    routeSessionEvent({ kind: "breakout_message", from: "Mod", text: "Back soon" }, on);
    const caption = { kind: "caption_translation", id: "l", language: "DE", text: "Hallo" } as SessionEvent;
    routeSessionEvent(caption, on);
    routeSessionEvent({ kind: "recording_consents" }, on);
    routeSessionEvent({ kind: "reaction", emoji: "👍", from: { userId: "x", name: "X" } }, on);
    expect(on.breakoutMessage).toHaveBeenCalledWith("Mod", "Back soon");
    expect(on.caption).toHaveBeenCalledWith(caption);
    expect(on.refreshRecordable).toHaveBeenCalledTimes(1);
    expect(on.reaction).toHaveBeenCalledWith("👍", "X");
    expect(on.apply).not.toHaveBeenCalled();
  });

  it("refreshes who may be recorded on a participant list, and applies it to the state too", () => {
    const on = handlers();
    const event: SessionEvent = { kind: "participants", participants: [] };
    routeSessionEvent(event, on);
    expect(on.refreshRecordable).toHaveBeenCalledTimes(1);
    expect(on.apply).toHaveBeenCalledWith(event);
  });

  it("applies every other event to the state", () => {
    const on = handlers();
    const event: SessionEvent = { kind: "files", files: [] };
    routeSessionEvent(event, on);
    expect(on.apply).toHaveBeenCalledWith(event);
    expect(on.refreshRecordable).not.toHaveBeenCalled();
  });
});
