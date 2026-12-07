"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { MascotView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/**
 * The operator's mascot for the signed-in person (ADR 0365), asked for once per sign-in and
 * language. `view` null: the neutral figure. `ready` false while it is being asked for, so no
 * neutral figure flashes before the operator's.
 */
interface MascotState {
  view: MascotView | null;
  ready: boolean;
}

const MascotContext = createContext<MascotState>({ view: null, ready: true });

export const useMascot = (): MascotState => useContext(MascotContext);

/** Shows `view` to everything inside, instead of the person's own (the preview of an organisation's own set, ADR 0370). */
export function MascotPreview({ view, children }: { view: MascotView | null; children: ReactNode }) {
  return <MascotContext.Provider value={{ view, ready: true }}>{children}</MascotContext.Provider>;
}

export function MascotProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const { locale } = useI18n();
  const [state, setState] = useState<MascotState & { key: string | null }>({ view: null, ready: true, key: null });
  const token = useRef(session?.token ?? null);
  token.current = session?.token ?? null;
  // A refreshed token keeps the answer; another person or language asks again.
  const key = session ? `${session.user.id}|${locale}` : null;

  useEffect(() => {
    if (!key || !token.current) {
      setState({ view: null, ready: true, key: null });
      return;
    }
    let live = true;
    setState((s) => (s.key === key ? s : { view: null, ready: false, key }));
    api.mascot(token.current, locale).then(
      (r) => live && setState({ view: r.mascot, ready: true, key }),
      () => live && setState({ view: null, ready: true, key }),
    );
    return () => {
      live = false;
    };
  }, [key, locale]);

  return <MascotContext.Provider value={state}>{children}</MascotContext.Provider>;
}
