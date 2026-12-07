"use client";

import type { CollabStatus } from "@/lib/collab";
import { useI18n } from "@/lib/i18n";
import type { Peer } from "./use-collab";

/** Who else is here, and whether our edits are reaching the server. */
export function PresenceBar({ peers, status, role }: { peers: Peer[]; status: CollabStatus; role: string | null }) {
  const { t } = useI18n();
  // Dedupe people with several tabs open.
  const people = [...new Map(peers.map((p) => [p.id, p])).values()];
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500" data-testid="presence">
      <span className="flex -space-x-1.5">
        {people.slice(0, 8).map((p) => (
          <span
            key={p.id}
            title={p.name}
            className="flex size-7 items-center justify-center rounded-full border-2 border-white text-[11px] font-semibold text-white dark:border-slate-950"
            style={{ background: p.color }}
          >
            {p.name.slice(0, 1).toUpperCase()}
          </span>
        ))}
      </span>
      {people.length > 0 && (
        <span>
          {people.length === 1
            ? t("hubs.presence.oneHere", { name: people[0]!.name })
            : t("hubs.presence.manyHere", { count: people.length + 1 })}
        </span>
      )}
      <span
        className={`flex items-center gap-1.5 ${status === "offline" || status === "denied" ? "text-amber-700 dark:text-amber-400" : ""}`}
        role="status"
      >
        <span
          className={`size-2 rounded-full ${status === "synced" ? "bg-emerald-500" : status === "connecting" ? "bg-slate-300" : "bg-amber-400"}`}
          aria-hidden
        />
        {t(`hubs.presence.${status}`)}
      </span>
      {role === "viewer" && (
        <span className="rounded-full bg-slate-100 px-2 py-0.5 dark:bg-slate-800">{t("hubs.presence.viewOnly")}</span>
      )}
    </div>
  );
}
