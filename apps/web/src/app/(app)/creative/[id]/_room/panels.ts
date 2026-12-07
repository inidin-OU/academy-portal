/**
 * The panels beside a creative room's canvas and the hook that keeps the open one in the address. Its own part so the
 * room page and its overview panel share the panel names without importing each other.
 */
import { useCallback, useEffect, useState } from "react";

/** The panels beside the canvas (ADR 0111); the canvas itself is always there. */
export const PANELS = ["projects", "feedback", "drafts", "dates", "exchange", "overview"] as const;
/** One of the panels beside the canvas. */
export type Panel = (typeof PANELS)[number];
/** Addresses of the rubrics before ADR 0111 open the panel that holds their content now. */
const FORMER: Record<string, Panel> = {
  works: "drafts",
  boards: "drafts",
  docs: "drafts",
  diagrams: "drafts",
  images: "drafts",
  logs: "drafts",
};

/** The open panel lives in the address (#projects), so a reload or a shared link opens it again. */
export function usePanel(): [Panel | null, (panel: Panel | null) => void] {
  const [panel, setState] = useState<Panel | null>(null);
  useEffect(() => {
    const read = () => {
      const h = window.location.hash.slice(1);
      setState((PANELS as readonly string[]).includes(h) ? (h as Panel) : (FORMER[h] ?? null));
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const setPanel = useCallback((next: Panel | null) => {
    setState(next);
    window.history.replaceState(
      window.history.state,
      "",
      next ? "#" + next : window.location.pathname + window.location.search,
    );
  }, []);
  return [panel, setPanel];
}
