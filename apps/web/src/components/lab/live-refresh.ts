/**
 * Keeping a lab record current while its session runs: the AI log and the
 * stored checks used to load once with the page. `useLiveRefresh` reads again while the part is open and
 * the browser tab is visible, and at once when the tab comes back; `mergeNewest` puts a fresh first page in
 * front of what was already loaded, so older pages the reader asked for stay.
 */
import { useEffect, useRef } from "react";
import type { LabModelLogView } from "@academy/contracts";

/** How often an open record reads again while the tab is visible. */
export const LIVE_REFRESH_MS = 15_000;

/** The newest page in front of the calls already shown; the cursor for older calls stays where the reader was. */
export function mergeNewest(prev: LabModelLogView | null, page: LabModelLogView): LabModelLogView {
  if (!prev) return page;
  const fresh = new Set(page.calls.map((c) => c.id));
  const kept = prev.calls.filter((c) => !fresh.has(c.id));
  // Calls kept behind the fresh page are older than its end, so the cursor is the one after them.
  return { calls: [...page.calls, ...kept], total: page.total, next: kept.length ? prev.next : page.next };
}

/** Calls `refresh` every `ms` while `active` and the tab is visible, and at once when the tab becomes visible again. */
export function useLiveRefresh(refresh: () => void, active: boolean, ms = LIVE_REFRESH_MS): void {
  // The newest callback, so a new arrow on each render doesn't restart the timer.
  const latest = useRef(refresh);
  useEffect(() => {
    latest.current = refresh;
  }, [refresh]);
  useEffect(() => {
    if (!active) return;
    const visible = () => document.visibilityState === "visible";
    const timer = setInterval(() => {
      if (visible()) latest.current();
    }, ms);
    const back = () => {
      if (visible()) latest.current();
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [active, ms]);
}
