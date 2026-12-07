"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { CollabProvider } from "@/lib/collab";
import { useAuth } from "@/lib/auth";

/** One provider per open document; status and role re-render the caller. */
export function useCollab(docId: string) {
  const { session } = useAuth();
  const [provider, setProvider] = useState<CollabProvider | null>(null);
  useEffect(() => {
    if (!session) return;
    const p = new CollabProvider(docId, session.token, { id: session.user.id, name: session.user.name });
    setProvider(p);
    return () => p.destroy();
  }, [docId, session]);
  const snapshot = useSyncExternalStore(
    (l) => provider?.subscribe(l) ?? (() => {}),
    () => (provider ? `${provider.status}|${provider.role ?? ""}` : "connecting|"),
    () => "connecting|",
  );
  const [status, role] = snapshot.split("|") as [CollabProvider["status"], string];
  return { provider, status, role: (role || null) as CollabProvider["role"] };
}

export interface Peer {
  clientId: number;
  id: string;
  name: string;
  color: string;
  cursor?: { x: number; y: number };
}

/** Everyone else currently in the document (awareness). */
export function usePeers(provider: CollabProvider | null): Peer[] {
  const [peers, setPeers] = useState<Peer[]>([]);
  useEffect(() => {
    if (!provider) return;
    const update = () => {
      const list: Peer[] = [];
      provider.awareness.getStates().forEach((state, clientId) => {
        const s = state as { user?: { id: string; name: string; color: string }; cursor?: { x: number; y: number } };
        if (clientId === provider.doc.clientID || !s.user) return;
        list.push({ clientId, ...s.user, cursor: s.cursor });
      });
      setPeers(list);
    };
    update();
    provider.awareness.on("change", update);
    return () => provider.awareness.off("change", update);
  }, [provider]);
  return peers;
}
