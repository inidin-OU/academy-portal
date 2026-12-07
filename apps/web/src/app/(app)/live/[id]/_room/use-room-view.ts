// The live room's own window: side panel and its tab, layout, full screen, clock, overlays, reactions
// on the stage and the saved camera and microphone choices.
import { useEffect, useRef, useState } from "react";
import { loadMediaPrefs, saveMediaPrefs, type MediaPrefs } from "@/components/live-media";
import { useMonitorFullscreen } from "@/components/live-room/shell";
import { useI18n } from "@/lib/i18n";

export type RoomTab =
  "people" | "rooms" | "content" | "chat" | "files" | "qa" | "polls" | "notes" | "transcript" | "info";

export interface Reaction {
  key: number;
  emoji: string;
  name: string;
}

export function useRoomView() {
  const { formatAt } = useI18n();
  const [tab, setTab] = useState<RoomTab>("chat");
  // The room's own window: side panel, layout, the monitor's full screen.
  const shellRef = useRef<HTMLDivElement>(null);
  const [monitorFull, toggleMonitor] = useMonitorFullscreen(shellRef);
  const [sidebar, setSidebar] = useState(true);
  useEffect(() => {
    // Narrow screens start with the stage; the panel opens over it on demand.
    if (window.matchMedia("(max-width: 1023px)").matches) setSidebar(false);
  }, []);
  const [layout, setLayout] = useState<"speaker" | "gallery">("speaker");
  const [showReactions, setShowReactions] = useState(false);
  const [clock, setClock] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [showManage, setShowManage] = useState(false);
  const [prefs, setPrefsState] = useState<MediaPrefs>({ background: { kind: "none" } });
  useEffect(() => setPrefsState(loadMediaPrefs()), []);
  const setPrefs = (next: MediaPrefs) => {
    setPrefsState(next);
    saveMediaPrefs(next);
  };
  const [reactions, setReactions] = useState<Reaction[]>([]);
  useEffect(() => {
    const tick = () => setClock(formatAt(new Date(), { hour: "2-digit", minute: "2-digit" }));
    tick();
    const timer = setInterval(tick, 15_000);
    return () => clearInterval(timer);
  }, [formatAt]);
  /** Someone reacted: shown on the stage for a few seconds. */
  const addReaction = (emoji: string, name: string) => {
    const key = Date.now() + Math.random();
    setReactions((r) => [...r.slice(-20), { key, emoji, name }]);
    setTimeout(() => setReactions((r) => r.filter((x) => x.key !== key)), 3500);
  };
  const openTab = (id: RoomTab) => {
    setTab(id);
    setSidebar(true);
  };
  return {
    tab,
    setTab,
    openTab,
    shellRef,
    monitorFull,
    toggleMonitor,
    sidebar,
    setSidebar,
    layout,
    setLayout,
    showReactions,
    setShowReactions,
    clock,
    showSettings,
    setShowSettings,
    showManage,
    setShowManage,
    prefs,
    setPrefs,
    reactions,
    addReaction,
  };
}

export type RoomView = ReturnType<typeof useRoomView>;
