// Tests of what the live room's stage, side tabs and rights show for a given state, me and streams.
import { describe, expect, it } from "vitest";
import type { BreakoutRoom, LiveSessionState, Participant, Presenting } from "@academy/contracts";
import type { I18n } from "@/lib/i18n";
import { buildSideTabs, buildStage, pickSideTab, presents, roomRights, type StageInput } from "./stage";

const t = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key} ${JSON.stringify(values)}` : key) as unknown as I18n["t"];

/** A stand-in for a MediaStream with the given number of video and audio tracks. */
function stream(video = 1, audio = 1): MediaStream {
  const tracks = [...Array(video).fill({ kind: "video" }), ...Array(audio).fill({ kind: "audio" })];
  return {
    getTracks: () => tracks,
    getVideoTracks: () => tracks.filter((x) => x.kind === "video"),
  } as unknown as MediaStream;
}

function person(userId: string, role: Participant["role"], extra: Partial<Participant> = {}): Participant {
  return {
    userId,
    name: userId.toUpperCase(),
    role,
    onStage: role !== "attendee",
    handRaised: false,
    maySpeak: false,
    breakoutRoom: null,
    ...extra,
  };
}

function stateOf(
  participants: Participant[],
  me: Participant,
  session: Record<string, unknown> = {},
): LiveSessionState {
  return {
    captionsAvailable: false,
    translationAvailable: false,
    session: {
      hostId: "host",
      presenting: null,
      breakoutsOpen: false,
      breakoutRooms: [],
      files: [],
      captions: { on: false, language: null },
      ...session,
    },
    me,
    participants,
    polls: [],
    questions: [],
    chat: [],
    files: [],
    media: { transport: "livekit", maxPublishers: 4 },
    recordingConsent: { asked: false, decision: null, decidedAt: null },
  } as unknown as LiveSessionState;
}

function input(over: Partial<StageInput> & Pick<StageInput, "state" | "me">): StageInput {
  return {
    local: null,
    remote: new Map(),
    screens: new Map(),
    myScreen: null,
    peers: [],
    sfu: true,
    inBreakout: false,
    t,
    renderBoard: (room: BreakoutRoom, name: string) => `board ${room.number} ${name}`,
    renderPresented: (p: Presenting) => `presented ${p.kind}`,
    ...over,
  };
}

const host = person("host", "host");
const presenter = person("pres", "presenter");
const attendee = person("att", "attendee");
const me = person("me", "attendee");

describe("buildStage in the main room", () => {
  it("features the host's camera when nobody presents, and puts the audience in the strip", () => {
    const state = stateOf([host, presenter, attendee, me], me);
    const remote = new Map([
      ["host", stream()],
      ["pres", stream()],
      ["att", stream()],
    ]);
    const view = buildStage(input({ state, me, remote }));
    expect(view.content).toBeNull();
    expect(view.featured?.userId).toBe("host");
    expect(view.stagePeople.map((p) => p.userId)).toEqual(["host", "pres"]);
    expect(view.strip.map((p) => p.userId)).toEqual(["pres", "att"]);
    expect(view.tileRole("pres")).toBe("tile");
    expect(view.tileRole("att")).toBe("audience");
  });

  it("features a presenter with a camera when the host sends only sound", () => {
    const state = stateOf([host, presenter, me], me);
    const remote = new Map([
      ["host", stream(0, 1)],
      ["pres", stream()],
    ]);
    expect(buildStage(input({ state, me, remote })).featured?.userId).toBe("pres");
  });

  it("leaves out streams without tracks, and through the mesh those of people not linked", () => {
    const state = stateOf([host, presenter, me], me);
    const remote = new Map([
      ["host", stream(0, 0)],
      ["pres", stream()],
    ]);
    expect(buildStage(input({ state, me, remote })).stagePeople.map((p) => p.userId)).toEqual(["pres"]);
    const mesh = buildStage(input({ state, me, remote: new Map([["pres", stream()]]), sfu: false, peers: [] }));
    expect(mesh.stagePeople).toEqual([]);
  });

  it("shows a shared screen with the presenter's camera featured", () => {
    const presenting = { userId: "pres", name: "Pres", startedAt: "2026-11-24T10:00:00Z", kind: "screen" } as const;
    const state = stateOf([host, presenter, me], me, { presenting });
    const screen = stream();
    const remote = new Map([
      ["host", stream()],
      ["pres", stream()],
    ]);
    const view = buildStage(input({ state, me, remote, screens: new Map([["pres", screen]]) }));
    expect(view.contentOwner).toBe("pres");
    expect(view.content).toEqual({
      stream: screen,
      label: 'live.stage.screenOf {"name":"Pres"}',
      waiting: 'live.stage.waitingForScreen {"name":"Pres"}',
    });
    expect(view.featured?.userId).toBe("pres");
    expect(view.strip.map((p) => p.userId)).toEqual(["host"]);
  });

  it("draws presented content other than a screen through the page", () => {
    const presenting = {
      userId: "host",
      name: "Host",
      startedAt: "2026-11-24T10:00:00Z",
      kind: "reading",
      learningObjectId: "lo",
      title: "Chapter 1",
    } as const;
    const state = stateOf([host, me], me, { presenting });
    const view = buildStage(input({ state, me }));
    expect(view.content).toEqual({ stream: null, node: "presented reading", label: "Chapter 1", waiting: "" });
  });

  it("puts my own camera in the strip when I am in the audience, on the stage when I present", () => {
    const local = stream();
    const state = stateOf([host, me], me);
    expect(buildStage(input({ state, me, local })).strip.map((p) => p.userId)).toEqual(["me"]);
    const meHost = person("me", "host");
    const asHost = buildStage(input({ state: stateOf([meHost], meHost), me: meHost, local }));
    expect(asHost.featured).toMatchObject({ userId: "me", local: true, name: "ME" });
    expect(asHost.strip).toEqual([]);
  });

  it("names someone not in the participant list a guest", () => {
    const state = stateOf([me], me, { hostId: "x" });
    const view = buildStage(input({ state, me, screens: new Map(), remote: new Map([["x", stream()]]) }));
    // Not in the list, so neither presenter nor audience: nothing to show.
    expect(view.strip).toEqual([]);
    const presenting = { userId: "x", name: "X", startedAt: "s", kind: "screen" } as const;
    const withScreen = buildStage(
      input({ state: stateOf([me], me, { presenting }), me, remote: new Map([["x", stream()]]) }),
    );
    expect(withScreen.featured?.name).toBe("live.room.guest");
  });
});

describe("buildStage in a breakout room", () => {
  const room: BreakoutRoom = { number: 2, name: null, whiteboardId: null, boardOpen: false };
  const meInRoom = person("me", "attendee", { breakoutRoom: 2 });
  const mate = person("mate", "attendee", { breakoutRoom: 2 });
  const other = person("other", "attendee", { breakoutRoom: 3 });

  it("shows everyone side by side without content, with my room mates named", () => {
    const state = stateOf([meInRoom, mate, other], meInRoom, { breakoutsOpen: true, breakoutRooms: [room] });
    const local = stream();
    const view = buildStage(
      input({ state, me: meInRoom, local, inBreakout: true, remote: new Map([["mate", stream()]]) }),
    );
    expect(view.presenting).toBeNull();
    expect(view.myRoomName).toBe('live.people.room {"room":2}');
    expect(view.content).toBeNull();
    expect(view.featured).toBeNull();
    expect(view.stagePeople.map((p) => p.userId)).toEqual(["me", "mate"]);
    expect(view.strip).toEqual([]);
    expect(view.roomMates.map((p) => p.userId)).toEqual(["mate"]);
    expect(view.tileRole("mate")).toBe("tile");
  });

  it("shows the room's open board", () => {
    const open = { ...room, name: "Team", whiteboardId: "wb", boardOpen: true };
    const state = stateOf([meInRoom], meInRoom, { breakoutsOpen: true, breakoutRooms: [open] });
    const view = buildStage(input({ state, me: meInRoom, inBreakout: true }));
    expect(view.content).toEqual({ stream: null, node: "board 2 Team", label: "Team", waiting: "" });
  });

  it("shows my own shared screen before anyone else's", () => {
    const state = stateOf([meInRoom, mate], meInRoom, { breakoutsOpen: true, breakoutRooms: [room] });
    const mine = stream();
    const view = buildStage(
      input({ state, me: meInRoom, inBreakout: true, myScreen: mine, screens: new Map([["mate", stream()]]) }),
    );
    expect(view.contentOwner).toBe("me");
    expect(view.content?.stream).toBe(mine);
  });
});

describe("roomRights", () => {
  it("lets presenters moderate and teachers present content in the main room while live", () => {
    expect(
      roomRights({
        lead: false,
        me: presenter,
        live: true,
        inBreakout: false,
        teaches: true,
        participantUploads: false,
      }),
    ).toEqual({ moderator: true, canPresentContent: true, sharesAsTrainer: true, sharesFiles: true });
    expect(
      roomRights({ lead: false, me: attendee, live: true, inBreakout: false, teaches: true, participantUploads: false })
        .canPresentContent,
    ).toBe(false);
  });

  it("lets attendees share files only while live and when the host allows it", () => {
    const rights = (live: boolean, participantUploads: boolean) =>
      roomRights({ lead: false, me: attendee, live, inBreakout: false, teaches: false, participantUploads })
        .sharesFiles;
    expect(rights(true, true)).toBe(true);
    expect(rights(false, true)).toBe(false);
    expect(rights(true, false)).toBe(false);
  });

  it("knows who presents", () => {
    expect([host, presenter, attendee, undefined].map(presents)).toEqual([true, true, false, false]);
  });
});

describe("buildSideTabs", () => {
  const base = {
    t,
    peopleHere: 3,
    moderator: false,
    live: true,
    inBreakout: false,
    canPresentContent: false,
    captionLines: 0,
  };

  it("shows the plain tabs to an attendee, and falls back to the chat for a tab not shown", () => {
    const tabs = buildSideTabs({ ...base, state: stateOf([me], me) });
    expect(tabs.map((x) => x.id)).toEqual(["people", "chat", "files", "qa", "polls", "notes", "info"]);
    expect(tabs[0]?.badge).toBe(3);
    expect(pickSideTab(tabs, "rooms")).toBe("chat");
    expect(pickSideTab(tabs, "notes")).toBe("notes");
  });

  it("adds rooms for moderators in the main room, content for who presents, the transcript once there are lines", () => {
    const state = stateOf([me], me, { breakoutsOpen: true, breakoutRooms: [{ number: 1 }, { number: 2 }] });
    const tabs = buildSideTabs({ ...base, state, moderator: true, canPresentContent: true, captionLines: 1 });
    expect(tabs.map((x) => x.id)).toEqual([
      "people",
      "rooms",
      "content",
      "chat",
      "files",
      "qa",
      "polls",
      "notes",
      "transcript",
      "info",
    ]);
    expect(tabs[1]?.badge).toBe(2);
    expect(buildSideTabs({ ...base, state, moderator: true, inBreakout: true }).some((x) => x.id === "rooms")).toBe(
      false,
    );
  });

  it("badges open questions and open polls", () => {
    const state = {
      ...stateOf([me], me),
      questions: [{ status: "open" }, { status: "answered" }, { status: "open" }],
      polls: [{ status: "open" }],
      files: [{}],
    } as unknown as LiveSessionState;
    const tabs = buildSideTabs({ ...base, state });
    const badge = (id: string) => tabs.find((x) => x.id === id)?.badge;
    expect([badge("qa"), badge("polls"), badge("files")]).toEqual([2, "•", 1]);
  });
});
