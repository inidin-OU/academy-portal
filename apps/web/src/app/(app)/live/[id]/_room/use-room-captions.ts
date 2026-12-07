// Live captions in the room: the lines in my language, and my own speech sent while captions are on
// and I may speak.
import { useCallback } from "react";
import type { AuthResponse, LiveSessionState, Participant } from "@academy/contracts";
import { api } from "@/lib/api";
import type { LocalMedia } from "@/lib/use-local-media";
import { useCaptionCapture, useLiveCaptions } from "@/components/live-captions";

export function useRoomCaptions({
  auth,
  id,
  state,
  me,
  media,
  live,
  inBreakout,
  entered,
  removed,
}: {
  auth: AuthResponse | null;
  id: string;
  state: LiveSessionState | null;
  me: Participant | undefined;
  media: LocalMedia;
  live: boolean;
  inBreakout: boolean;
  entered: boolean;
  removed: boolean;
}) {
  // Live captions: the lines in my language, and my own speech while captions are on and I may speak.
  const captions = useLiveCaptions(auth?.token, id, state?.session.captions);
  const speaks = Boolean(me && (me.role !== "attendee" || me.maySpeak));
  const sendSpeech = useCallback(
    async (audio: Blob) => {
      if (auth) await api.live(auth.token, id).captionAudio(audio);
    },
    [auth, id],
  );
  useCaptionCapture(
    media.stream,
    Boolean(live && state?.session.captions.on && media.micOn && speaks && !inBreakout && entered && !removed),
    sendSpeech,
  );
  return captions;
}
