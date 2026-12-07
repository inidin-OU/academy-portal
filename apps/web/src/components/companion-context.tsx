/** Provides the open companion tab and shared dock controls to portal components. */
"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

/** Areas the learning companion can open. */
export type CompanionMode = "courses" | "plan" | "knowledge" | "languages" | "me";

interface CompanionState {
  open: boolean;
  mode: CompanionMode;
  show(mode?: CompanionMode): void;
  hide(): void;
}

const CompanionContext = createContext<CompanionState>({
  open: false,
  mode: "courses",
  show: () => {},
  hide: () => {},
});

/** Opens the learning companion from anywhere: `useCompanion().show("plan")`. */
export const useCompanion = () => useContext(CompanionContext);

/** Keeps the shared open state and selected area of the learning companion. */
export function CompanionProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<CompanionMode>("courses");
  const show = useCallback((m?: CompanionMode) => {
    if (m) setMode(m);
    setOpen(true);
  }, []);
  const hide = useCallback(() => setOpen(false), []);
  const value = useMemo(() => ({ open, mode, show, hide }), [open, mode, show, hide]);
  return <CompanionContext.Provider value={value}>{children}</CompanionContext.Provider>;
}
