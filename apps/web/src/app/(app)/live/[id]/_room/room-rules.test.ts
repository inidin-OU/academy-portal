// Tests of the live room's pure rules: what I may send, whom I link with, my media-server room, and recording.
import { describe, expect, it } from "vitest";
import type { LiveSessionState, Participant } from "@academy/contracts";
import { allowedSources, autoRecordDue, consentDue, linkedPeers, mediaRoomKeyOf } from "./room-rules";

const person = (userId: string, extra: Partial<Participant> = {}): Participant =>
  ({
    userId,
    name: userId,
    role: "attendee",
    onStage: false,
    maySpeak: false,
    breakoutRoom: null,
    ...extra,
  }) as Participant;

function stateOf(me: Participant, participants: Participant[] = [me], session: Record<string, unknown> = {}) {
  return {
    me,
    participants,
    session: {
      status: "live",
      hostId: "host",
      breakoutsOpen: false,
      recordingMode: "manual",
      recordingNow: false,
      recordingRan: false,
      hasRecording: false,
      ...session,
    },
    recordingConsent: { asked: true, decision: null },
  } as unknown as LiveSessionState;
}

describe("allowedSources", () => {
  const attendee = person("me");
  const presenter = person("me", { role: "presenter", onStage: true });

  it("allows nothing without a state, after the end, and to attendees before the start", () => {
    expect(allowedSources(null, attendee, { live: true, sfu: true, inBreakout: false })).toEqual([]);
    const ended = stateOf(presenter, [presenter], { status: "ended" });
    expect(allowedSources(ended, presenter, { live: false, sfu: true, inBreakout: false })).toEqual([]);
    expect(allowedSources(stateOf(attendee), attendee, { live: false, sfu: true, inBreakout: false })).toEqual([]);
  });

  it("lets presenters see themselves in the green room", () => {
    expect(allowedSources(stateOf(presenter), presenter, { live: false, sfu: false, inBreakout: false })).toEqual([
      "camera",
      "microphone",
    ]);
  });

  it("peer to peer, lets presenters and people in breakout rooms send everything", () => {
    const all = ["camera", "microphone", "screen_share", "screen_share_audio"];
    expect(allowedSources(stateOf(presenter), presenter, { live: true, sfu: false, inBreakout: false })).toEqual(all);
    expect(allowedSources(stateOf(attendee), attendee, { live: true, sfu: false, inBreakout: true })).toEqual(all);
    expect(allowedSources(stateOf(attendee), attendee, { live: true, sfu: false, inBreakout: false })).toEqual([]);
  });
});

describe("linkedPeers", () => {
  const host = person("host", { role: "host", onStage: true });
  const a = person("a");
  const b = person("b", { breakoutRoom: 1 });
  const c = person("c", { breakoutRoom: 1 });

  it("links an attendee in the main room with the people on stage who are present", () => {
    const me = person("me");
    const state = stateOf(me, [me, host, a, b]);
    expect(linkedPeers(state, me, new Set(["host", "a", "b"]), { live: true, inBreakout: false })).toEqual(["host"]);
    expect(linkedPeers(state, me, new Set(["a"]), { live: true, inBreakout: false })).toEqual([]);
  });

  it("links someone on stage with everyone in the main room", () => {
    const me = person("me", { role: "presenter", onStage: true });
    const state = stateOf(me, [me, host, a, b]);
    expect(linkedPeers(state, me, new Set(["host", "a", "b"]), { live: true, inBreakout: false })).toEqual([
      "host",
      "a",
    ]);
  });

  it("links everyone in a breakout room with each other, and nobody before the start", () => {
    const me = person("me", { breakoutRoom: 1 });
    const state = stateOf(me, [me, host, b, c]);
    const present = new Set(["host", "b", "c"]);
    expect(linkedPeers(state, me, present, { live: true, inBreakout: true })).toEqual(["b", "c"]);
    expect(linkedPeers(state, me, present, { live: false, inBreakout: true })).toEqual([]);
  });
});

describe("mediaRoomKeyOf", () => {
  const on = { sfu: true, live: true, removed: false, entered: true, inBreakout: false };

  it("names the main room or my breakout room, only through the media server, live, entered and not removed", () => {
    expect(mediaRoomKeyOf(person("me"), on)).toBe("main");
    expect(mediaRoomKeyOf(person("me", { breakoutRoom: 3 }), { ...on, inBreakout: true })).toBe("breakout-3");
    for (const off of [{ sfu: false }, { live: false }, { removed: true }, { entered: false }])
      expect(mediaRoomKeyOf(person("me"), { ...on, ...off })).toBeNull();
    expect(mediaRoomKeyOf(undefined, on)).toBeNull();
  });
});

describe("consentDue", () => {
  const me = person("me");

  it("asks once I am in and live, while recording runs, ran or starts by itself, and I have not chosen", () => {
    expect(consentDue(stateOf(me, [me], { recordingNow: true }), true, true)).toBe(true);
    expect(consentDue(stateOf(me, [me], { recordingRan: true }), true, true)).toBe(true);
    expect(consentDue(stateOf(me, [me], { recordingMode: "auto" }), true, true)).toBe(true);
    expect(consentDue(stateOf(me), true, true)).toBe(false);
    expect(consentDue(stateOf(me, [me], { recordingNow: true }), false, true)).toBe(false);
    expect(consentDue(stateOf(me, [me], { recordingNow: true, hasRecording: true }), true, true)).toBe(false);
    const chosen = {
      ...stateOf(me, [me], { recordingNow: true }),
      recordingConsent: { asked: true, decision: "agreed" },
    };
    expect(consentDue(chosen as LiveSessionState, true, true)).toBe(false);
    expect(consentDue(null, true, true)).toBe(false);
  });
});

describe("autoRecordDue", () => {
  it("starts by itself only for the host of a live session planned as automatic, without a recording yet", () => {
    const host = person("host", { role: "host" });
    expect(autoRecordDue(stateOf(host, [host], { recordingMode: "auto" }))).toBe(true);
    expect(autoRecordDue(stateOf(person("me"), [], { recordingMode: "auto" }))).toBe(false);
    expect(autoRecordDue(stateOf(host, [host], { recordingMode: "auto", hasRecording: true }))).toBe(false);
    expect(autoRecordDue(stateOf(host, [host], { recordingMode: "auto", status: "scheduled" }))).toBe(false);
    expect(autoRecordDue(stateOf(host, [host]))).toBe(false);
    expect(autoRecordDue(null)).toBe(false);
  });
});
