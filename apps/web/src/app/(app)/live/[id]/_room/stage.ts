// What the live room shows, worked out from the session state, me and the streams: the stage (content,
// featured camera, the strip below), my rights in the room, and the side panel's tabs.
import type { ReactNode } from "react";
import type { BreakoutRoom, LiveSessionState, Participant, Presenting } from "@academy/contracts";
import type { I18n } from "@/lib/i18n";
import type { StagePerson } from "@/components/live-stage";
import type { SideTab } from "@/components/live-room/shell";
import type { RoomTab } from "./use-room-view";

type T = I18n["t"];
/** Presented content the page draws itself (everything but a shared screen). */
export type ShownContent = Exclude<Presenting, { kind: "screen" }>;

/** What fills the stage: a shared screen (`stream`), or content drawn by the page itself (`node`). */
export interface StageContent {
  stream: MediaStream | null;
  node?: ReactNode;
  label: string;
  waiting: string;
}

export interface StageInput {
  state: LiveSessionState;
  me: Participant;
  /** What I send right now (camera and microphone), or null. */
  local: MediaStream | null;
  /** Others' cameras and microphones, and their shared screens, by user id. */
  remote: Map<string, MediaStream>;
  screens: Map<string, MediaStream>;
  /** My own shared screen while I share. */
  myScreen: MediaStream | null;
  /** Whom the mesh links me with (unused through the media server). */
  peers: string[];
  sfu: boolean;
  inBreakout: boolean;
  t: T;
  /** The breakout room's whiteboard, and presented content other than a screen. */
  renderBoard: (room: BreakoutRoom, name: string) => ReactNode;
  renderPresented: (presenting: ShownContent) => ReactNode;
}

export interface StageView {
  /** What is presented in the main room (null in a breakout room). */
  presenting: Presenting | null;
  myRoom: BreakoutRoom | null;
  myRoomName: string;
  /** Whose screen or content is on the stage (the recorder takes them in). */
  contentOwner: string | null;
  content: StageContent | null;
  stagePeople: StagePerson[];
  featured: StagePerson | null;
  strip: StagePerson[];
  galleryPeople: StagePerson[];
  roomMates: Participant[];
  /** How a tile in the strip is shown. */
  tileRole: (userId: string) => "tile" | "audience";
}

export const presents = (p: Participant | undefined) => p?.role === "host" || p?.role === "presenter";

/** My breakout room, its name, and whose screen its stage shows (mine first). */
function breakoutOf({ state, me, myScreen, screens, inBreakout, t }: StageInput) {
  const myRoom = inBreakout ? (state.session.breakoutRooms.find((r) => r.number === me.breakoutRoom) ?? null) : null;
  const myRoomName = myRoom ? (myRoom.name ?? t("live.people.room", { room: myRoom.number })) : "";
  const breakoutScreen = inBreakout ? (myScreen ? me.userId : ([...screens.keys()][0] ?? null)) : null;
  return { myRoom, myRoomName, breakoutScreen };
}

/** The room's open board, else presented content, else the shared screen of whoever owns the stage. */
function stageContent(
  input: StageInput,
  { myRoom, myRoomName, presenting, contentOwner, byId }: StageParts,
): StageContent | null {
  const { me, myScreen, screens, t } = input;
  return myRoom?.boardOpen && myRoom.whiteboardId
    ? { stream: null, node: input.renderBoard(myRoom, myRoomName), label: myRoomName, waiting: "" }
    : presenting && presenting.kind !== "screen"
      ? { stream: null, node: input.renderPresented(presenting), label: presenting.title, waiting: "" }
      : contentOwner
        ? {
            stream: contentOwner === me.userId ? myScreen : (screens.get(contentOwner) ?? null),
            label: t("live.stage.screenOf", { name: presenting?.name ?? byId.get(contentOwner)?.name ?? me.name }),
            waiting: t("live.stage.waitingForScreen", {
              name: presenting?.name ?? byId.get(contentOwner)?.name ?? "",
            }),
          }
        : null;
}

interface StageParts {
  myRoom: BreakoutRoom | null;
  myRoomName: string;
  presenting: Presenting | null;
  contentOwner: string | null;
  byId: Map<string, Participant>;
}

/** The big picture: the content owner's camera, else the host's (or another presenter's) camera. */
function featuredOf(
  state: LiveSessionState,
  { inBreakout, content, contentOwner, stagePeople, person }: FeaturedParts,
): StagePerson | null {
  return inBreakout && !content
    ? null
    : contentOwner
      ? person(contentOwner)
      : (stagePeople.find((p) => p.userId === state.session.hostId && p.stream.getVideoTracks().length > 0) ??
        stagePeople.find((p) => p.stream.getVideoTracks().length > 0) ??
        stagePeople[0] ??
        null);
}

interface FeaturedParts {
  inBreakout: boolean;
  content: StageContent | null;
  contentOwner: string | null;
  stagePeople: StagePerson[];
  person: (userId: string) => StagePerson | null;
}

/**
 * What the stage shows. In the main room: what is presented, with the presenter's camera
 * in the circle; else the host's camera (or another presenter's). In a breakout room: a
 * shared screen if there is one, else everyone in the room side by side.
 */
export function buildStage(input: StageInput): StageView {
  const { state, me, local, remote, peers, sfu, inBreakout, t } = input;
  const byId = new Map(state.participants.map((p) => [p.userId, p]));
  // The media server forwards whoever publishes in one's room; the mesh only links to `peers`.
  const streams = [...remote.entries()].filter(
    ([uid, stream]) => stream.getTracks().length > 0 && (sfu || peers.includes(uid)),
  );
  // Presenters on the stage; attendees who switched camera or microphone on in a row below it.
  const tiles = streams.filter(([uid]) => inBreakout || presents(byId.get(uid)));
  const audience = inBreakout ? [] : streams.filter(([uid]) => byId.has(uid) && !presents(byId.get(uid)));
  const localOnStage = Boolean(local && (inBreakout || presents(me)));
  const person = (userId: string): StagePerson | null => {
    if (userId === me.userId) return local ? { userId, stream: local, name: me.name, local: true } : null;
    const stream = remote.get(userId);
    return stream ? { userId, stream, name: byId.get(userId)?.name ?? t("live.room.guest") } : null;
  };
  const presenting = inBreakout ? null : state.session.presenting;
  const { myRoom, myRoomName, breakoutScreen } = breakoutOf(input);
  const contentOwner = presenting?.userId ?? breakoutScreen;
  const content = stageContent(input, { myRoom, myRoomName, presenting, contentOwner, byId });
  const stagePeople = [
    ...(localOnStage && local ? [person(me.userId)!] : []),
    ...tiles.map(([uid]) => person(uid)!).filter(Boolean),
  ];
  const featured = featuredOf(state, { inBreakout, content, contentOwner, stagePeople, person });
  // Everyone else who sends something: other presenters first, then the audience.
  const strip = [
    ...(inBreakout && !content ? [] : stagePeople.filter((p) => p.userId !== featured?.userId)),
    ...(local && !localOnStage ? [person(me.userId)!] : []),
    ...audience.map(([uid]) => person(uid)!).filter(Boolean),
  ];
  const roomMates = inBreakout
    ? state.participants.filter((p) => p.breakoutRoom === me.breakoutRoom && p.userId !== me.userId)
    : [];
  const galleryPeople = [...stagePeople, ...strip.filter((p) => !stagePeople.some((s) => s.userId === p.userId))];
  const tileRole = (userId: string) => (presents(byId.get(userId)) || inBreakout ? "tile" : "audience");
  return {
    presenting,
    myRoom,
    myRoomName,
    contentOwner,
    content,
    stagePeople,
    featured,
    strip,
    galleryPeople,
    roomMates,
    tileRole,
  };
}

/** What I may do in the room besides sending camera and microphone. */
export function roomRights({
  lead,
  me,
  live,
  inBreakout,
  teaches,
  participantUploads,
}: {
  lead: boolean;
  me: Participant;
  live: boolean;
  inBreakout: boolean;
  /** I may teach (`can(user, "teach")`). */
  teaches: boolean;
  participantUploads: boolean;
}) {
  // Presenters moderate with those who lead.
  const moderator = lead || me.role === "presenter";
  const canPresentContent = live && !inBreakout && presents(me) && teaches;
  // Trainers share files always; participants while live, if the host allows it.
  const sharesAsTrainer = moderator || me.role === "presenter" || teaches;
  const sharesFiles = sharesAsTrainer || (live && participantUploads);
  return { moderator, canPresentContent, sharesAsTrainer, sharesFiles };
}

/** The side panel's tabs: people, rooms and content only for who may use them, badges for what is new. */
export function buildSideTabs({
  state,
  t,
  peopleHere,
  moderator,
  live,
  inBreakout,
  canPresentContent,
  captionLines,
}: {
  state: LiveSessionState;
  t: T;
  peopleHere: number;
  moderator: boolean;
  live: boolean;
  inBreakout: boolean;
  canPresentContent: boolean;
  /** Caption lines received so far (the transcript tab shows once there are some). */
  captionLines: number;
}): SideTab[] {
  return [
    {
      id: "people",
      label: t("live.shell.tabs.people"),
      short: t("live.shell.short.people"),
      icon: "users",
      badge: peopleHere,
    },
    ...(moderator && live && !inBreakout
      ? [
          {
            id: "rooms",
            label: t("live.shell.tabs.rooms"),
            short: t("live.shell.short.rooms"),
            icon: "rooms" as const,
            badge: state.session.breakoutsOpen ? state.session.breakoutRooms.length : null,
          },
        ]
      : []),
    ...(canPresentContent
      ? [
          {
            id: "content",
            label: t("live.shell.tabs.content"),
            short: t("live.shell.short.content"),
            icon: "layers" as const,
          },
        ]
      : []),
    { id: "chat", label: t("live.shell.tabs.chat"), short: t("live.shell.short.chat"), icon: "chat" },
    {
      id: "files",
      label: t("live.shell.tabs.files"),
      short: t("live.shell.short.files"),
      icon: "clip",
      badge: state.files.length || null,
    },
    {
      id: "qa",
      label: t("live.shell.tabs.qa"),
      short: t("live.shell.short.qa"),
      icon: "question",
      badge: state.questions.filter((q) => q.status === "open").length || null,
    },
    {
      id: "polls",
      label: t("live.shell.tabs.polls"),
      short: t("live.shell.short.polls"),
      icon: "poll",
      badge: state.polls.some((p) => p.status === "open") ? "•" : null,
    },
    { id: "notes", label: t("live.shell.tabs.notes"), short: t("live.shell.short.notes"), icon: "notes" },
    ...(state.captionsAvailable || captionLines
      ? [
          {
            id: "transcript",
            label: t("live.captions.transcript"),
            short: t("live.captions.short"),
            icon: "captions" as const,
            badge: state.session.captions.on ? "•" : null,
          },
        ]
      : []),
    { id: "info", label: t("live.shell.tabs.info"), short: t("live.shell.short.info"), icon: "info" },
  ];
}

/** The tab shown: the chosen one while it is there, else the chat. */
export function pickSideTab(tabs: SideTab[], tab: RoomTab): RoomTab {
  return tabs.some((x) => x.id === tab) ? tab : "chat";
}
