"use client";

import { useEffect, useState } from "react";
import { API_URL } from "@/lib/api";
import { flushQueue, onQueueChange, pendingWrites } from "@/lib/offline";
import { useI18n } from "@/lib/i18n";

const ENABLE_SW = process.env.NODE_ENV === "production" || process.env.NEXT_PUBLIC_ENABLE_SW === "1";

export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    setOnline(navigator.onLine);
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return online;
}

/** How many offline writes are still waiting to be sent. */
export function usePendingWrites(): number {
  const [pending, setPending] = useState(0);
  useEffect(() => {
    const refresh = () =>
      void pendingWrites()
        .then((w) => setPending(w.length))
        .catch(() => {});
    refresh();
    return onQueueChange(refresh);
  }, []);
  return pending;
}

/**
 * Registers the service worker, replays queued writes whenever the browser
 * comes back online, and tells the learner what is waiting to sync.
 */
export function OfflineSync({ token }: { token: string }) {
  const online = useOnline();
  const { t, locale } = useI18n();
  const pending = usePendingWrites();
  const [synced, setSynced] = useState(0);

  useEffect(() => {
    if (!ENABLE_SW || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register(`/sw.js?api=${encodeURIComponent(new URL(API_URL).origin)}`).catch(() => {});
  }, []);

  // The worker shows its offline page in the interface language.
  useEffect(() => {
    if (!ENABLE_SW || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.ready.then(
      (r) => r.active?.postMessage({ type: "locale", locale }),
      () => {},
    );
  }, [locale]);

  useEffect(() => {
    if (!online) return;
    let cancelled = false;
    const flush = () =>
      flushQueue(token)
        .then((n) => {
          if (!cancelled && n > 0) setSynced(n);
        })
        .catch(() => {});
    flush();
    // Retry now and then: "online" can fire before the API is reachable again.
    const timer = setInterval(flush, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [online, token]);

  useEffect(() => {
    if (!synced) return;
    const t = setTimeout(() => setSynced(0), 4000);
    return () => clearTimeout(t);
  }, [synced]);

  if (online && pending === 0 && synced === 0) return null;
  const text = !online
    ? pending
      ? t("learn.sync.offlinePending", { count: pending })
      : t("learn.sync.offline")
    : pending
      ? t("learn.sync.syncing", { count: pending })
      : t("learn.sync.synced", { count: synced });
  return (
    <div
      role="status"
      data-testid="offline-banner"
      className={`border-b px-4 py-2 text-center text-sm ${
        online
          ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300"
          : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
      }`}
    >
      {text}
    </div>
  );
}
