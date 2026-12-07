// The live room's top bar: title, status pills, going live, managing, layout, full screen, side panel, leave.
"use client";

import Link from "next/link";
import type { LiveSessionState } from "@academy/contracts";
import type { MediaConnection } from "@/lib/livekit";
import { useI18n } from "@/lib/i18n";
import { VisibilityBadge } from "@/components/live-events";
import { BarButton, Icon, Pill } from "@/components/live-room/shell";
import { Button } from "@/components/ui";
import type { RoomActions } from "./use-live-session";
import type { RoomView } from "./use-room-view";

interface StatusProps {
  state: LiveSessionState;
  live: boolean;
  sfu: boolean;
  lead: boolean;
  /** This browser records right now. */
  recording: boolean;
  peopleHere: number;
  mediaConnection: MediaConnection | null;
  openTab: RoomView["openTab"];
}

/** Live or when it starts, series part, captions, recording (and my choice), people, visibility, connection. */
function StatusPills({ state, live, sfu, lead, recording, peopleHere, mediaConnection, openTab }: StatusProps) {
  const { t, time, dateTime } = useI18n();
  return (
    <div className="hidden items-center gap-2 sm:flex">
      {live ? (
        <Pill tone="live">{t("live.shell.live")}</Pill>
      ) : (
        <Pill tone="teal">
          {new Date(state.session.scheduledStart).toDateString() === new Date().toDateString()
            ? t("live.startsAt", { when: time(state.session.scheduledStart) })
            : t("live.startsOn", { when: dateTime(state.session.scheduledStart) })}
        </Pill>
      )}
      {state.session.series && (
        <Pill>{t("live.series.part", { index: state.session.series.index, count: state.session.series.count })}</Pill>
      )}
      {state.session.captions.on && live && (
        <Pill tone="teal">
          <Icon name="captions" className="size-3.5" />
          {t("live.captions.on")}
        </Pill>
      )}
      {(recording || state.session.recordingNow) && (
        <button type="button" onClick={() => openTab("info")} title={t("live.recordingConsent.open")}>
          <Pill tone="rec">
            <span className="size-2 rounded-full bg-[#ff6b5f]" aria-hidden />
            {state.recordingConsent.asked
              ? state.recordingConsent.decision === "agreed"
                ? t("live.recordingConsent.badgeRecorded")
                : t("live.recordingConsent.badgeNotRecorded")
              : t("live.room.recordingBadge")}
          </Pill>
        </button>
      )}
      <Pill>
        <Icon name="users" className="size-3.5" />
        {peopleHere}
      </Pill>
      <VisibilityBadge visibility={state.session.visibility} />
      {!sfu && lead && (
        <span title={t("live.shell.meshHint")}>
          <Pill tone="warn">{t("live.shell.mesh")}</Pill>
        </span>
      )}
      {(mediaConnection === "reconnecting" || mediaConnection === "disconnected") && (
        <span role="status">
          <Pill tone="warn">{t("live.room.mediaReconnecting")}</Pill>
        </span>
      )}
    </div>
  );
}

export function RoomHeader({
  view,
  actions,
  run,
  ...status
}: StatusProps & {
  view: Pick<
    RoomView,
    "showManage" | "setShowManage" | "layout" | "setLayout" | "monitorFull" | "toggleMonitor" | "sidebar" | "setSidebar"
  >;
  actions: RoomActions;
  run: (fn: () => Promise<unknown>) => Promise<void>;
}) {
  const { t } = useI18n();
  const { state, lead } = status;
  const { showManage, setShowManage, layout, setLayout, monitorFull, toggleMonitor, sidebar, setSidebar } = view;
  return (
    <header className="flex h-16 shrink-0 items-center gap-3 border-b border-[#e1e8f3] bg-white px-3 sm:px-5">
      <Link
        href="/live"
        aria-label={t("live.back")}
        title={t("live.back")}
        className="grid size-9 shrink-0 place-items-center rounded-lg bg-teal-500 text-sm font-bold text-[#06211f]"
      >
        A
      </Link>
      <div className="flex min-w-0 flex-col leading-tight">
        <h1 className="truncate text-sm font-semibold">{state.session.title}</h1>
        <span className="truncate text-xs text-[#5b6b84]">
          {state.session.courseTitle
            ? t("live.shell.course", { course: state.session.courseTitle })
            : t("live.hostedBy", { name: state.session.hostName })}
        </span>
      </div>
      <StatusPills {...status} />
      <div className="flex-1" />
      {lead && state.session.status === "scheduled" && (
        <Button className="shrink-0" onClick={() => run(() => actions.start())}>
          {t("live.room.goLive")}
        </Button>
      )}
      {lead && (
        <BarButton
          icon="calendar"
          label={t("live.manage.open")}
          onClick={() => setShowManage(true)}
          expanded={showManage}
          controls="live-manage"
        />
      )}
      <BarButton
        icon={layout === "speaker" ? "gallery" : "speaker"}
        label={layout === "speaker" ? t("live.shell.galleryView") : t("live.shell.speakerView")}
        onClick={() => setLayout(layout === "speaker" ? "gallery" : "speaker")}
      />
      {toggleMonitor && (
        <BarButton
          icon={monitorFull ? "fullscreenExit" : "fullscreen"}
          label={monitorFull ? t("live.stage.exitFullscreen") : t("live.shell.fullscreen")}
          onClick={toggleMonitor}
          active={monitorFull}
        />
      )}
      <BarButton
        icon="sidebar"
        label={t("live.shell.sidebar")}
        onClick={() => setSidebar(!sidebar)}
        active={sidebar}
        controls="live-side"
        expanded={sidebar}
      />
      <Link
        href="/live"
        className="hidden h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#eef3fa] px-3 text-sm font-medium hover:bg-[#dbe5f3] sm:inline-flex"
      >
        <Icon name="leave" className="size-4" />
        {t("live.shell.leave")}
      </Link>
    </header>
  );
}
