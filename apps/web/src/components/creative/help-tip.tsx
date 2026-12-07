"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";

/** A small "?" that opens a few short lines on what a part of the room is for (ADR 0115). Lines are separated by "\n". */
export function HelpTip({ text, align = "left" }: { text: string; align?: "left" | "right" }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null),
    id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <span ref={box} className="relative inline-flex">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={t("creative.room.helpLabel")}
        title={t("creative.room.helpLabel")}
        onClick={() => setOpen((v) => !v)}
        className="flex size-5 items-center justify-center rounded-full border border-slate-300 text-[11px] font-semibold text-slate-500 hover:border-teal-500 hover:text-teal-700 dark:border-slate-600 dark:text-slate-400"
      >
        ?
      </button>
      {open && (
        <span
          id={id}
          role="note"
          className={`absolute top-6 z-[70] w-72 rounded-lg border border-slate-200 bg-white p-3 text-xs font-normal text-slate-700 shadow-lg dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 ${align === "right" ? "right-0" : "left-0"}`}
        >
          <ul className="list-disc space-y-1 pl-4">
            {text
              .split("\n")
              .filter(Boolean)
              .map((line, i) => (
                <li key={i}>{line}</li>
              ))}
          </ul>
        </span>
      )}
    </span>
  );
}
