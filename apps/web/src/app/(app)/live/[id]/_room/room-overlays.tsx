// The live room's overlays: media settings, the question about being recorded, and managing the session.
"use client";

import type { AuthResponse, LiveSessionState, Participant } from "@academy/contracts";
import { can } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import type { LocalMedia } from "@/lib/use-local-media";
import { MediaSettings } from "@/components/live-media";
import { ManagePanel } from "@/components/live/manage-panel";
import { RecordingConsentPanel } from "@/components/live-recording-consent";
import { Overlay } from "@/components/live-room/shell";
import type { RecordingConsent } from "./use-recording-consent";
import type { RoomView } from "./use-room-view";

export function RoomOverlays({
  auth,
  state,
  me,
  lead,
  media,
  view: { showSettings, setShowSettings, showManage, setShowManage, prefs, setPrefs },
  consent: { consentAsk, consentBusy, chooseRecording, dismissConsent },
}: {
  auth: AuthResponse;
  state: LiveSessionState;
  me: Participant;
  lead: boolean;
  media: LocalMedia;
  view: Pick<RoomView, "showSettings" | "setShowSettings" | "showManage" | "setShowManage" | "prefs" | "setPrefs">;
  consent: Pick<RecordingConsent, "consentAsk" | "consentBusy" | "chooseRecording" | "dismissConsent">;
}) {
  const { t } = useI18n();
  return (
    <>
      {showSettings && (
        <Overlay id="live-media-settings" title={t("live.lobby.settings")} onClose={() => setShowSettings(false)}>
          <MediaSettings media={media} prefs={prefs} onPrefs={setPrefs} />
        </Overlay>
      )}
      {consentAsk && (
        <Overlay
          id="live-recording-consent"
          side="center"
          title={consentAsk === "host" ? t("live.recordingConsent.titleHost") : t("live.recordingConsent.title")}
          onClose={dismissConsent}
        >
          <RecordingConsentPanel
            session={state.session}
            consent={state.recordingConsent}
            host={consentAsk === "host"}
            busy={consentBusy}
            onAgree={() => void chooseRecording(true)}
            onDecline={() => void chooseRecording(false)}
            onLater={consentAsk === "ask" ? dismissConsent : undefined}
          />
        </Overlay>
      )}
      {showManage && lead && (
        <Overlay id="live-manage" title={t("live.manage.title")} onClose={() => setShowManage(false)}>
          <ManagePanel
            token={auth.token}
            session={state.session}
            selfId={me.userId}
            canPrice={can(auth.user, "manageFinance")}
            onClose={() => setShowManage(false)}
            embedded
          />
        </Overlay>
      )}
    </>
  );
}
