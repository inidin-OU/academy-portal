// Presenting from my seat: sharing my screen (and stopping when someone else takes the stage), and
// putting the session's whiteboard on the stage.
import { useCallback, useEffect } from "react";
import type { AuthResponse, LiveSessionState, Participant, TrackSource } from "@academy/contracts";
import { api } from "@/lib/api";
import { pickScreen } from "@/lib/studio-recorder";
import type { RoomActions } from "./use-live-session";
import type { MediaTransport } from "./use-media-transport";

export function useScreenShare({
  auth,
  state,
  me,
  allowed,
  actions,
  transport,
  run,
}: {
  auth: AuthResponse | null;
  state: LiveSessionState | null;
  me: Participant | undefined;
  allowed: TrackSource[];
  actions: RoomActions | null;
  transport: Pick<MediaTransport, "myScreenRef" | "setMyScreen" | "sfuRef" | "meshRef">;
  run: (fn: () => Promise<unknown>) => Promise<void>;
}) {
  const { myScreenRef, setMyScreen, sfuRef, meshRef } = transport;
  // ── Sharing my screen ──
  const stopScreen = useCallback(
    (announce: boolean) => {
      const stream = myScreenRef.current;
      if (!stream) return;
      myScreenRef.current = null;
      stream.getTracks().forEach((t) => t.stop());
      setMyScreen(null);
      sfuRef.current?.setScreen(null);
      meshRef.current?.setScreen(null);
      if (announce && actions) void actions.stopPresenting().catch(() => {});
    },
    // The refs and the setter come from the transport and never change; only actions does.
    [actions, myScreenRef, setMyScreen, sfuRef, meshRef],
  );
  async function shareScreen() {
    if (!actions) return;
    let stream: MediaStream;
    try {
      stream = await pickScreen();
    } catch {
      return; // The person closed the browser's picker.
    }
    stopScreen(false);
    myScreenRef.current = stream;
    setMyScreen(stream);
    sfuRef.current?.setScreen(stream);
    meshRef.current?.setScreen(stream);
    // "Stop sharing" in the browser's own bar ends it too.
    stream.getVideoTracks()[0]?.addEventListener("ended", () => myScreenRef.current === stream && stopScreen(true));
    await run(() => actions.present({ kind: "screen" }));
  }

  /** The pen: the first whiteboard prepared for the session, or a new one (which joins the list). */
  async function showBoard() {
    if (!actions || !auth || !state) return;
    const title = state.session.title.slice(0, 200);
    await run(async () => {
      const prepared = (await actions.materials()).materials.find((m) => m.kind === "whiteboard");
      const whiteboardId = prepared?.id ?? (await api.createWhiteboard(auth.token, { title })).whiteboard.id;
      if (!prepared) await actions.addMaterial({ kind: "whiteboard", id: whiteboardId });
      await actions.present({ kind: "whiteboard", whiteboardId });
    });
  }

  // Someone else took the stage, or I may no longer present: my screen goes.
  const presentingUser = state?.session.presenting?.userId ?? null;
  const presentingKind = state?.session.presenting?.kind ?? null;
  const canShare = allowed.includes("screen_share");
  useEffect(() => {
    const replaced = presentingUser !== null && (presentingUser !== me?.userId || presentingKind !== "screen");
    if (myScreenRef.current && (!canShare || replaced)) stopScreen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts only to who presents and my right to share; my own id is fixed in the session, and stopScreen(false) does not use what makes it change
  }, [presentingUser, presentingKind, canShare]);
  // On leaving, my screen stops (myScreenRef never changes, so this runs once).
  useEffect(() => () => myScreenRef.current?.getTracks().forEach((t) => t.stop()), [myScreenRef]);

  return { stopScreen, shareScreen, showBoard, canShare };
}
