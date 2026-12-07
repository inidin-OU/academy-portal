import { useEffect } from "react";

/**
 * While `active`, remembers what had the focus when it began and gives the focus back to it when it
 * ends, also when the component unmounts (WCAG 2.4.3: else after Escape the
 * focus falls to the page's body, because the dialog is already gone when it tries to give it back).
 */
export function useReturnFocus(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const now = document.activeElement;
    const back = now instanceof HTMLElement && now !== document.body ? now : null;
    return () => {
      // After the dialog left the page; a later frame, so React's own focus work is done first.
      if (back) requestAnimationFrame(() => back.isConnected && back.focus());
    };
  }, [active]);
}
