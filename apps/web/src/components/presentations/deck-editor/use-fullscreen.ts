// The deck editor's full-screen switch: whether its element fills the screen, and a way to toggle it.
import { useCallback, useEffect, useState } from "react";

/** Whether `el` fills the screen, and a switch for it (Esc leaves it too). */
export function useFullscreen(el: React.RefObject<HTMLElement | null>): [boolean, () => void] {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const sync = () => setFull(document.fullscreenElement !== null && document.fullscreenElement === el.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [el]);
  const toggle = useCallback(() => {
    const done = document.fullscreenElement ? document.exitFullscreen() : el.current?.requestFullscreen();
    done?.catch(() => {});
  }, [el]);
  return [full, toggle];
}
