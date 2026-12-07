"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";

/**
 * Long content (a note, a summary) cut to a few lines with "More" under it (short
 * texts first). Short content shows whole, without the button. Works for formatted content too,
 * since it cuts by height, not by characters.
 */
export function ClampMore({
  children,
  className = "",
  testId,
}: {
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 2);
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [open, children]);
  return (
    <div data-testid={testId}>
      <div ref={ref} className={`${open ? "" : "max-h-24 overflow-hidden"} ${className}`}>
        {children}
      </div>
      {(long || open) && (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="mt-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300"
        >
          {open ? t("common.layout.less") : t("common.layout.more")}
        </button>
      )}
    </div>
  );
}
