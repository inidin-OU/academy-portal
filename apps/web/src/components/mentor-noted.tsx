"use client";

import Link from "next/link";
import type { CompanionMemory } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";

/**
 * What the companion noted from an answer (ADR 0139), under it: a link to everything it keeps, and
 * each note with a button to forget it at once. Nothing when it noted nothing.
 */
export function NotedChips({
  notes,
  onForget,
}: {
  notes: CompanionMemory[] | undefined;
  onForget: (note: CompanionMemory) => void;
}) {
  const { t } = useI18n();
  if (!notes?.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500" data-testid="mentor-noted">
      <Link href="/mentor/memory" className="hover:underline">
        {t("mentor.memory.noted")}
      </Link>
      {notes.map((x) => (
        <span
          key={x.id}
          className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2 py-0.5 dark:border-slate-700"
        >
          {x.text}
          <button
            type="button"
            aria-label={t("mentor.memory.forgetOne")}
            title={t("mentor.memory.forgetOne")}
            onClick={() => onForget(x)}
            className="text-slate-400 hover:text-red-600"
          >
            ✕
          </button>
        </span>
      ))}
    </div>
  );
}
