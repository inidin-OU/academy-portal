"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n";

/**
 * A long list shown a few entries at a time (no waterfall pages): the first `step`
 * entries, then "Show n more" adds the next ones on the client.
 */
export function useShowMore<T>(items: readonly T[], step = 5) {
  const [limit, setLimit] = useState(step);
  return {
    shown: items.slice(0, limit),
    hidden: Math.max(0, items.length - limit),
    more: () => setLimit((l) => l + step),
  };
}

/** The button under a capped list; nothing when every entry shows. */
export function ShowMoreButton({ hidden, onClick, testId }: { hidden: number; onClick: () => void; testId?: string }) {
  const { t, number } = useI18n();
  if (hidden <= 0) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className="text-sm font-medium text-brand-600 hover:underline dark:text-brand-300"
    >
      {t("common.layout.showMore", { count: number(hidden) })}
    </button>
  );
}
