// The live room's side panel: its tabs and the panel of the tab shown (chat, files, Q&A, polls, notes,
// transcript, people, rooms, content, info).
"use client";

import type { LiveSessionState, Participant, PresenceMember, Presenting, SetCaptionsRequest } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { ContentPicker } from "@/components/live-content";
import { RoomsPanel } from "@/components/live-rooms";
import { FilesPanel } from "@/components/live-files";
import { ChatPanel, NotesPanel, PeoplePanel, PollsPanel, QuestionsPanel } from "@/components/live-panels";
import { TranscriptPanel, type useLiveCaptions } from "@/components/live-captions";
import { RecordingConsentStatus } from "@/components/live-recording-consent";
import { SideTabs, type SideTab } from "@/components/live-room/shell";
import { Button } from "@/components/ui";
import { SessionInfo } from "./session-info";
import type { RoomActions } from "./use-live-session";
import type { RecordingConsent } from "./use-recording-consent";
import type { RoomTab } from "./use-room-view";

export interface SidePanelProps {
  id: string;
  token: string;
  state: LiveSessionState;
  me: Participant;
  members: PresenceMember[];
  actions: RoomActions;
  live: boolean;
  lead: boolean;
  moderator: boolean;
  sharesFiles: boolean;
  sharesAsTrainer: boolean;
  presenting: Presenting | null;
  captions: ReturnType<typeof useLiveCaptions>;
  tabs: SideTab[];
  tab: RoomTab;
  setTab: (tab: RoomTab) => void;
  run: (fn: () => Promise<unknown>) => Promise<void>;
  consent: Pick<RecordingConsent, "consentBusy" | "consentCounts" | "setConsentAsk" | "withdrawRecording">;
}

export function RoomSidePanel(props: SidePanelProps) {
  const { id, token, state, me, members, actions, live, lead, moderator, captions, tabs, tab, setTab } = props;
  const { t } = useI18n();
  return (
    <aside
      id="live-side"
      className="absolute inset-y-3 right-3 z-20 flex w-[min(380px,calc(100%-1.5rem))] flex-col overflow-hidden rounded-2xl border border-[#e1e8f3] bg-white shadow-[0_4px_24px_rgba(26,56,101,0.12)] lg:static lg:z-auto lg:w-[380px] lg:shrink-0"
    >
      <SideTabs tabs={tabs} value={tab} onChange={(v) => setTab(v as RoomTab)} label={t("live.room.tabs")} />
      <div
        id="live-side-panel"
        role="tabpanel"
        aria-labelledby={`live-tab-${tab}`}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {tab === "chat" && (
          <ChatPanel
            messages={state.chat}
            files={state.files}
            live={live}
            canAttach={props.sharesFiles}
            actions={actions}
            selfId={me.userId}
          />
        )}
        {tab === "files" && (
          <FilesPanel
            state={state}
            token={token}
            trainer={props.sharesAsTrainer}
            moderator={moderator}
            lead={lead}
            actions={actions}
          />
        )}
        {tab === "qa" && (
          <QuestionsPanel questions={state.questions} live={live} moderator={moderator} actions={actions} />
        )}
        {tab === "polls" && <PollsPanel polls={state.polls} live={live} moderator={moderator} actions={actions} />}
        {tab === "notes" && <NotesPanel actions={actions} />}
        {tab === "transcript" && (
          <TranscriptPanel
            token={token}
            sessionId={id}
            captions={captions}
            state={state.session.captions}
            lead={moderator}
            available={state.captionsAvailable}
            translation={state.translationAvailable}
            onSwitch={async (on, language) => {
              await actions.setCaptions({ on, language: language as SetCaptionsRequest["language"] });
            }}
          />
        )}
        {tab === "people" && (
          <PeoplePanel state={state} members={members} moderator={moderator} lead={lead} actions={actions} />
        )}
        {tab === "rooms" && <RoomsPanel state={state} members={members} lead={lead} actions={actions} />}
        {tab === "content" && <ContentTab {...props} />}
        {tab === "info" && <InfoTab state={state} lead={lead} consent={props.consent} />}
      </div>
    </aside>
  );
}

/** Content to present: stopping what I present, and the picker. */
function ContentTab({ token, state, me, actions, presenting, setTab, run }: SidePanelProps) {
  const { t } = useI18n();
  return (
    <div className="space-y-3 p-3">
      {presenting && presenting.userId === me.userId && presenting.kind !== "screen" && (
        <Button variant="secondary" className="w-full" onClick={() => run(() => actions.stopPresenting())}>
          {t("live.content.stop")}
        </Button>
      )}
      <ContentPicker
        token={token}
        actions={actions}
        courseId={state.session.courseId}
        sessionTitle={state.session.title}
        onDone={() => setTab("chat")}
        embedded
      />
    </div>
  );
}

/** The session's key facts, and being recorded: my choice, and for those leading, the counts. */
function InfoTab({
  state,
  lead,
  consent: { consentBusy, consentCounts, setConsentAsk, withdrawRecording },
}: {
  state: LiveSessionState;
  lead: boolean;
  consent: SidePanelProps["consent"];
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-3 p-3">
      <SessionInfo session={state.session} />
      {state.session.recordingMode !== "off" && (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-medium">{t("live.recordingConsent.open")}</h3>
          <RecordingConsentStatus
            session={state.session}
            consent={state.recordingConsent}
            busy={consentBusy}
            onAgree={() => setConsentAsk("ask")}
            onWithdraw={() => void withdrawRecording()}
          />
          {lead && consentCounts && (
            <p className="text-xs text-[#5b6b84]">
              {t("live.recordingConsent.counts", {
                agreed: consentCounts.agreed,
                declined: consentCounts.declined,
                pending: consentCounts.pending,
              })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
