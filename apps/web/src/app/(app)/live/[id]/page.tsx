"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { topics, type SessionEvent } from "@academy/contracts";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useRealtimeClient, useTopic } from "@/lib/realtime";
import { LiveLobby } from "@/components/live-media";
import { PresentedView, RoomBoard } from "@/components/live-content";
import { useLiveErrorText } from "@/components/live-panels";
import { RoomShell } from "@/components/live-room/shell";
import { ErrorText } from "@/components/ui";
import { EndedView } from "./_room/ended-view";
import { RemovedView } from "./_room/removed-view";
import { RoomFooter } from "./_room/room-footer";
import { RoomHeader } from "./_room/room-header";
import { RoomMain, RoomNotice } from "./_room/room-main";
import { RoomOverlays } from "./_room/room-overlays";
import { RoomSidePanel } from "./_room/room-side-panel";
import { reduce, routeSessionEvent } from "./_room/session-events";
import { buildSideTabs, buildStage, pickSideTab, roomRights } from "./_room/stage";
import { useBreakoutTimer } from "./_room/use-breakout-timer";
import { useLiveSession } from "./_room/use-live-session";
import { useMediaTransport } from "./_room/use-media-transport";
import { useRecordingConsent } from "./_room/use-recording-consent";
import { useRoomCaptions } from "./_room/use-room-captions";
import { useRoomMedia } from "./_room/use-room-media";
import { useRoomView } from "./_room/use-room-view";
import { useScreenShare } from "./_room/use-screen-share";
import { useStageRecorder } from "./_room/use-stage-recorder";

export default function LiveRoomPage() {
  const { id } = useParams<{ id: string }>();
  const { session: auth } = useAuth();
  const client = useRealtimeClient();
  const { t, locale } = useI18n();
  const errorText = useLiveErrorText();
  const view = useRoomView();
  // Through the lobby yet: nothing is sent before.
  const [entered, setEntered] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const session = useLiveSession({ id, auth, entered, errorText });
  const { state, actions, live, me, lead, inBreakout, sfu, removed, error, setError, run } = session;
  const { allowed, media, onModeration } = useRoomMedia({
    state,
    me,
    live,
    sfu,
    inBreakout,
    entered,
    prefs: view.prefs,
    t,
    setError,
    setNotice,
    setRemoved: session.setRemoved,
  });
  const captions = useRoomCaptions({ auth, id, state, me, media, live, inBreakout, entered, removed });

  const sessionTopic = auth && state && !removed ? topics.session(auth.user.tenantId, id) : null;
  const { members } = useTopic(sessionTopic, (data) => onSessionEvent(data as SessionEvent), { presence: true });
  const transport = useMediaTransport({
    auth,
    client,
    id,
    state,
    me,
    live,
    sfu,
    inBreakout,
    entered,
    removed,
    members,
    media,
    actions,
    setRemoved: session.setRemoved,
  });
  const breakoutLeft = useBreakoutTimer({ auth, state, actions, t, setNotice });
  const screen = useScreenShare({ auth, state, me, allowed, actions, transport, run });
  const consent = useRecordingConsent({
    actions,
    state,
    setState: session.setState,
    lead,
    entered,
    live,
    i18n: { t, locale },
    setError,
    errorText,
  });
  const recorder = useStageRecorder({ actions, state, entered, consent, t, setError, errorText, run });

  /** An event on the session channel (it arrives after this render, so every hook above is there). */
  function onSessionEvent(event: SessionEvent) {
    routeSessionEvent(event, {
      selfId: auth?.user.id,
      board: transport.deliverBoard,
      breakoutMessage: (from, text) => setNotice(t("live.breakouts.fromModerator", { name: from, text })),
      moderation: onModeration,
      caption: captions.onEvent,
      refreshRecordable: consent.refreshRecordable,
      reaction: view.addReaction,
      apply: (e) => session.setState((s) => (s ? reduce(s, e) : s)),
    });
  }

  if (session.ended || state?.session.status === "ended") {
    return (
      <>
        <ErrorText error={error} />
        <EndedView id={id} uploadPct={recorder.uploadPct} />
      </>
    );
  }
  if (removed) return <RemovedView />;
  if (!state || !auth || !actions || !me)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("live.joining")}</p>;
  if (!entered) {
    return (
      <RoomShell shellRef={view.shellRef}>
        <LiveLobby
          session={state.session}
          waiting={members.length}
          media={media}
          prefs={view.prefs}
          onPrefs={view.setPrefs}
          canSpeak={me.role !== "attendee" || me.maySpeak || !sfu}
          canPresent={me.role !== "attendee"}
          onEnter={() => setEntered(true)}
        />
      </RoomShell>
    );
  }

  const { participantUploads } = state.session;
  const rights = roomRights({ lead, me, live, inBreakout, teaches: can(auth.user, "teach"), participantUploads });
  const stage = buildStage({
    state,
    me,
    local: media.stream,
    remote: transport.remote,
    screens: transport.screens,
    myScreen: transport.myScreen,
    peers: transport.peers,
    sfu,
    inBreakout,
    t,
    renderBoard: (room, name) => (
      <RoomBoard
        key={room.whiteboardId}
        room={room.number}
        name={name}
        actions={actions}
        board={transport.boardChannel}
      />
    ),
    renderPresented: (presenting) => (
      <PresentedView
        key={presenting.startedAt}
        presenting={presenting}
        mine={presenting.userId === me.userId}
        actions={actions}
        token={auth.token}
        board={transport.boardChannel}
      />
    ),
  });
  recorder.setContentOwner(stage.contentOwner);

  const peopleHere = state.participants.filter((p) => transport.present.has(p.userId)).length || members.length;
  const { moderator, canPresentContent } = rights;
  const sideTabs = buildSideTabs({
    state,
    t,
    peopleHere,
    moderator,
    live,
    inBreakout,
    canPresentContent,
    captionLines: captions.lines.length,
  });
  const gallery = view.layout === "gallery" && !stage.content;
  const { mediaConnection, myScreen } = transport;
  const { presenting } = stage;

  return (
    <RoomShell shellRef={view.shellRef}>
      <RoomHeader
        view={view}
        actions={actions}
        run={run}
        state={state}
        live={live}
        sfu={sfu}
        lead={lead}
        recording={recorder.recording}
        peopleHere={peopleHere}
        mediaConnection={mediaConnection}
        openTab={view.openTab}
      />
      <RoomNotice
        notice={notice}
        error={error}
        onClose={() => {
          setNotice(null);
          setError(null);
        }}
      />
      <div className="relative flex min-h-0 flex-1 gap-4 p-3 sm:p-4">
        <RoomMain
          state={state}
          me={me}
          live={live}
          moderator={moderator}
          inBreakout={inBreakout}
          local={media.stream}
          stage={stage}
          gallery={gallery}
          captions={captions}
          reactions={view.reactions}
          breakoutLeft={breakoutLeft}
          actions={actions}
          run={run}
        />
        {view.sidebar && (
          <RoomSidePanel
            id={id}
            token={auth.token}
            state={state}
            me={me}
            members={members}
            actions={actions}
            live={live}
            lead={lead}
            moderator={moderator}
            sharesFiles={rights.sharesFiles}
            sharesAsTrainer={rights.sharesAsTrainer}
            presenting={presenting}
            captions={captions}
            tabs={sideTabs}
            tab={pickSideTab(sideTabs, view.tab)}
            setTab={view.setTab}
            run={run}
            consent={consent}
          />
        )}
        <RoomOverlays auth={auth} state={state} me={me} lead={lead} media={media} view={view} consent={consent} />
      </div>
      <RoomFooter
        state={state}
        me={me}
        live={live}
        lead={lead}
        sfu={sfu}
        moderator={moderator}
        inBreakout={inBreakout}
        allowed={allowed}
        media={media}
        canShare={screen.canShare}
        canPresentContent={canPresentContent}
        myScreen={myScreen}
        presenting={presenting}
        screen={screen}
        clock={view.clock}
        view={view}
        recorder={recorder}
        actions={actions}
        run={run}
        openTab={view.openTab}
        onReact={(emoji) => {
          if (sessionTopic) client?.publish(sessionTopic, { kind: "reaction", emoji });
        }}
      />
    </RoomShell>
  );
}
