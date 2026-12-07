// Presenting from the editor: the whole screen, back with "Back" or by leaving full screen.
import { useCallback, useEffect, useRef, useState } from "react";
import type { SaveState } from "./use-deck-document";

export function usePresenting(saveState: SaveState, save: () => Promise<void>) {
  const [presenting, setPresenting] = useState(false);
  const presentFull = useRef(false);

  // ── Presenting: the whole screen, back with "Back" or by leaving full screen ──
  const present = () => {
    // The presenter starts from the saved deck.
    if (saveState === "dirty") void save();
    if (!document.fullscreenElement) {
      presentFull.current = true;
      document.documentElement.requestFullscreen?.().catch(() => (presentFull.current = false));
    }
    setPresenting(true);
  };
  const stopPresenting = useCallback(() => {
    setPresenting(false);
    if (presentFull.current && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    presentFull.current = false;
  }, []);
  useEffect(() => {
    if (!presenting) return;
    const left = () => presentFull.current && !document.fullscreenElement && stopPresenting();
    document.addEventListener("fullscreenchange", left);
    return () => document.removeEventListener("fullscreenchange", left);
  }, [presenting, stopPresenting]);

  return { presenting, present, stopPresenting };
}
