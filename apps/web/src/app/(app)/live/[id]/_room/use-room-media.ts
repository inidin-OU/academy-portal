// My camera and microphone in the live room: what I may send, switching them on and off as my role
// changes, and following a moderator who acted on me.
import { useEffect, useMemo, useRef, useState } from "react";
import type { LiveSessionState, ModerationAction, Participant, TrackSource } from "@academy/contracts";
import { useLocalMedia } from "@/lib/use-local-media";
import type { MediaPrefs } from "@/components/live-media";
import type { I18n } from "@/lib/i18n";
import { allowedSources } from "./room-rules";

export function useRoomMedia({
  state,
  me,
  live,
  sfu,
  inBreakout,
  entered,
  prefs,
  t,
  setError,
  setNotice,
  setRemoved,
}: {
  state: LiveSessionState | null;
  me: Participant | undefined;
  live: boolean;
  sfu: boolean;
  inBreakout: boolean;
  entered: boolean;
  prefs: MediaPrefs;
  t: I18n["t"];
  setError: (error: string | null) => void;
  setNotice: (notice: string | null) => void;
  setRemoved: (removed: boolean) => void;
}) {
  // The latest moderation aimed at me, and what to tell me about it.
  const [moderation, setModeration] = useState<{ action: ModerationAction; key: number } | null>(null);
  const allowed = useMemo(
    (): TrackSource[] => allowedSources(state, me, { live, sfu, inBreakout }),
    [state, live, me, sfu, inBreakout],
  );
  // In the lobby everyone may try camera and microphone; inside, only what is allowed.
  const media = useLocalMedia({
    camera: allowed.includes("camera") || !entered,
    microphone: allowed.includes("microphone") || !entered,
    cameraId: prefs.cameraId,
    micId: prefs.micId,
    background: prefs.background,
  });
  const presenterRole = Boolean(me && (inBreakout || me.onStage));
  // A voice call (from a mentoring workspace, ?mode=voice) starts with the camera off.
  const [voiceCall] = useState(
    () => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("mode") === "voice",
  );
  // Presenters come into the lobby with camera and microphone on; attendees choose.
  const lobbyReady = Boolean(me);
  useEffect(() => {
    if (!lobbyReady || !presenterRole) return;
    media.setCamOn(!voiceCall);
    media.setMicOn(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- switches the devices on once as the lobby opens; later role changes are handled by the effect below, and media is a new object each render
  }, [lobbyReady, voiceCall]);
  // Becoming a presenter, or moving into a breakout room, switches both on once (and leaving, the camera off).
  const wasPresenting = useRef(presenterRole);
  useEffect(() => {
    if (entered && presenterRole && !wasPresenting.current) {
      media.setCamOn(true);
      media.setMicOn(true);
    }
    // Back from a breakout room (or no longer presenting): the camera was switched on for that, so off again.
    if (entered && !presenterRole && wasPresenting.current) media.setCamOn(false);
    wasPresenting.current = presenterRole;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- media is a new object each render; this must switch devices only when my role or entering changes, not on every render
  }, [presenterRole, entered]);
  useEffect(() => {
    if (media.failed) setError(t("live.room.mediaError"));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shows the error once when the devices fail; a language switch must not bring back an error already cleared
  }, [media.failed]);

  // A moderator acted on me: follow (the media server enforces it anyway) and say why.
  useEffect(() => {
    if (!moderation) return;
    const { action } = moderation;
    if (action === "muted" || action === "speak_revoked") media.setMicOn(false);
    if (action === "camera_off") media.setCamOn(false);
    if (action === "removed") {
      media.setMicOn(false);
      media.setCamOn(false);
      setRemoved(true);
    }
    const key = {
      muted: "muted",
      camera_off: "cameraOff",
      speak_allowed: "speakAllowed",
      speak_revoked: "speakRevoked",
      removed: null,
    }[action];
    if (key) setNotice(t(`live.moderation.${key}` as "live.moderation.muted"));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- acts once per moderation event; rerunning on a language switch or a new media object would mute me again after I unmuted
  }, [moderation]);

  /** A moderator's action aimed at me arrived on the session channel. */
  const onModeration = (action: ModerationAction) => setModeration({ action, key: Date.now() });
  return { allowed, media, onModeration };
}
