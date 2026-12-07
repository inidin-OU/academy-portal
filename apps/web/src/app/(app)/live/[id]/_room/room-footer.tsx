// The live room's bottom bar: clock and end time, microphone and camera, presenting, the hand,
// reactions, recording, ending the session and the media settings.
"use client";

import {
  REACTIONS,
  type LiveSessionState,
  type Participant,
  type Presenting,
  type TrackSource,
} from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import type { LocalMedia } from "@/lib/use-local-media";
import { ButtonGroup, Icon, RoundButton } from "@/components/live-room/shell";
import type { RoomActions } from "./use-live-session";
import type { RoomView } from "./use-room-view";

type Run = (fn: () => Promise<unknown>) => Promise<void>;

/** My microphone (locked when I may not speak) and camera. */
function MediaButtons({ allowed, media }: { allowed: TrackSource[]; media: LocalMedia }) {
  const { t } = useI18n();
  return (
    <ButtonGroup label={t("live.shell.media")}>
      <RoundButton
        icon={media.micOn ? "mic" : "micOff"}
        label={
          allowed.includes("microphone")
            ? media.micOn
              ? t("live.room.mute")
              : t("live.room.unmute")
            : t("live.room.micLocked")
        }
        tone={media.micOn ? "on" : "default"}
        pressed={media.micOn}
        disabled={!allowed.includes("microphone")}
        badge={allowed.includes("microphone") ? undefined : "lock"}
        onClick={() => media.setMicOn(!media.micOn)}
      />
      {allowed.includes("camera") && (
        <RoundButton
          icon={media.camOn ? "video" : "videoOff"}
          label={media.camOn ? t("live.room.stopVideo") : t("live.room.startVideo")}
          tone={media.camOn ? "on" : "default"}
          pressed={media.camOn}
          onClick={() => media.setCamOn(!media.camOn)}
        />
      )}
    </ButtonGroup>
  );
}

export interface PresentProps {
  state: LiveSessionState;
  me: Participant;
  moderator: boolean;
  canShare: boolean;
  canPresentContent: boolean;
  myScreen: MediaStream | null;
  presenting: Presenting | null;
  screen: { stopScreen: (announce: boolean) => void; shareScreen: () => Promise<void>; showBoard: () => Promise<void> };
  openTab: RoomView["openTab"];
}

/** Sharing my screen, content, the pen, polls and breakout rooms. */
function PresentButtons({
  state,
  me,
  moderator,
  canShare,
  canPresentContent,
  myScreen,
  presenting,
  screen,
  openTab,
}: PresentProps) {
  const { t } = useI18n();
  return (
    <ButtonGroup label={t("live.shell.present")}>
      {canShare && (
        <RoundButton
          icon="screen"
          label={
            myScreen
              ? t("live.stage.stopSharing")
              : presenting && presenting.userId !== me.userId
                ? t("live.stage.takeOver")
                : t("live.shell.shareScreen")
          }
          tone={myScreen ? "active" : "default"}
          pressed={Boolean(myScreen)}
          onClick={() => (myScreen ? screen.stopScreen(true) : void screen.shareScreen())}
        />
      )}
      {canPresentContent && (
        <RoundButton
          icon="layers"
          label={t("live.content.open")}
          tone={presenting && presenting.userId === me.userId && presenting.kind !== "screen" ? "active" : "default"}
          onClick={() => openTab("content")}
        />
      )}
      {canPresentContent && (
        <RoundButton
          icon="pen"
          label={t("live.shell.whiteboard")}
          tone={presenting?.kind === "whiteboard" ? "active" : "default"}
          onClick={() => void screen.showBoard()}
        />
      )}
      {moderator && <RoundButton icon="poll" label={t("live.shell.poll")} onClick={() => openTab("polls")} />}
      {moderator && (
        <RoundButton
          icon="rooms"
          label={t("live.people.breakouts")}
          tone={state.session.breakoutsOpen ? "active" : "default"}
          onClick={() => openTab("rooms")}
        />
      )}
    </ButtonGroup>
  );
}

/** An attendee's raised hand. */
function HandButton({ me, actions, run }: { me: Participant; actions: RoomActions; run: Run }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={() => run(() => actions.hand(!me.handRaised))}
      aria-pressed={me.handRaised}
      className={`inline-flex h-12 items-center gap-2 rounded-full px-5 text-sm font-bold transition ${me.handRaised ? "bg-brand-600 text-white" : "bg-teal-500 text-[#06211f] hover:bg-teal-600 hover:text-white"}`}
    >
      <Icon name="hand" />
      {me.handRaised ? t("live.room.lowerHand") : t("live.room.raiseHand")}
    </button>
  );
}

/** The reactions menu; a reaction goes to everyone in the room. */
function ReactionsButton({
  show,
  setShow,
  onReact,
}: {
  show: boolean;
  setShow: RoomView["setShowReactions"];
  onReact: (emoji: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="relative">
      <RoundButton
        icon="smile"
        label={t("live.room.reactions")}
        onClick={() => setShow((v) => !v)}
        expanded={show}
        controls="live-reactions"
      />
      {show && (
        <div
          id="live-reactions"
          role="group"
          aria-label={t("live.room.reactions")}
          className="absolute bottom-14 left-1/2 z-30 flex -translate-x-1/2 gap-1 rounded-full border border-[#e1e8f3] bg-white p-1.5 shadow-[0_8px_30px_rgba(26,56,101,0.15)]"
        >
          {REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                onReact(emoji);
                setShow(false);
              }}
              className="grid size-10 place-items-center rounded-full text-xl hover:bg-[#eef3fa]"
              aria-label={t("live.room.react", { emoji })}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export interface RecorderControls {
  recording: boolean;
  recorderActive: () => boolean;
  toggleRecording: () => Promise<void>;
  endSession: () => Promise<void>;
}

/** Recording: start, stop, or resume what this browser holds. */
function RecordButton({ recorder }: { recorder: RecorderControls }) {
  const { t } = useI18n();
  const { recording } = recorder;
  return (
    <RoundButton
      icon="record"
      label={
        recording
          ? t("live.room.stopRecording")
          : recorder.recorderActive()
            ? t("live.room.resumeRecording")
            : t("live.room.record")
      }
      tone={recording ? "danger" : "default"}
      pressed={recording}
      onClick={() => void recorder.toggleRecording()}
    />
  );
}

export function RoomFooter({
  state,
  me,
  live,
  lead,
  sfu,
  inBreakout,
  allowed,
  media,
  clock,
  view,
  recorder,
  actions,
  run,
  onReact,
  ...present
}: PresentProps & {
  live: boolean;
  lead: boolean;
  sfu: boolean;
  inBreakout: boolean;
  allowed: TrackSource[];
  media: LocalMedia;
  clock: string;
  view: Pick<RoomView, "showReactions" | "setShowReactions" | "showSettings" | "setShowSettings">;
  recorder: RecorderControls;
  actions: RoomActions;
  run: Run;
  onReact: (emoji: string) => void;
}) {
  const { t, time } = useI18n();
  const { canShare, canPresentContent } = present;
  // When the session is planned to end.
  const ends = new Date(
    new Date(state.session.startedAt ?? state.session.scheduledStart).getTime() +
      state.session.durationMinutes * 60_000,
  ).toISOString();
  return (
    <footer className="flex shrink-0 flex-wrap items-center gap-3 border-t border-[#e1e8f3] bg-white px-3 py-3 sm:px-5">
      <div className="hidden w-64 flex-col leading-tight md:flex">
        <span className="text-sm font-semibold">
          {clock} · {state.session.title}
        </span>
        <span className="text-xs text-[#5b6b84]">{t("live.shell.until", { when: time(ends) })}</span>
      </div>
      <div className="flex flex-1 flex-wrap items-center justify-center gap-2.5">
        {live && (allowed.length > 0 || sfu) && <MediaButtons allowed={allowed} media={media} />}
        {live && (canShare || canPresentContent) && <PresentButtons state={state} me={me} {...present} />}
        {live && me.role === "attendee" && !inBreakout && <HandButton me={me} actions={actions} run={run} />}
        {live && <ReactionsButton show={view.showReactions} setShow={view.setShowReactions} onReact={onReact} />}
        {live && lead && state.session.recordingMode !== "off" && !state.session.hasRecording && (
          <RecordButton recorder={recorder} />
        )}
        {live && lead && (
          <button
            type="button"
            onClick={recorder.endSession}
            className="h-12 rounded-full bg-[#ff6b5f] px-5 text-sm font-bold text-[#2b0805] hover:bg-[#f2554a]"
          >
            {t("live.room.endSession")}
          </button>
        )}
      </div>
      <div className="flex w-64 justify-end gap-1 max-md:w-auto">
        <button
          type="button"
          onClick={() => view.setShowSettings(true)}
          aria-expanded={view.showSettings}
          aria-controls="live-media-settings"
          className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-[#3d4f6b] hover:bg-[#eef3fa]"
        >
          <Icon name="sliders" className="size-4.5" />
          <span className="hidden sm:inline">{t("live.lobby.settings")}</span>
        </button>
      </div>
    </footer>
  );
}
