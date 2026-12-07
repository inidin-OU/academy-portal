"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n";

/** Texts up to this length show whole; longer ones show their first sentence and "More". */
export const SHORT_TEXT = 160;

/**
 * A text's first sentence and the rest, when it is long enough to fold. The first sentence ends at
 * ".", "!" or "?" followed by a space and a capital letter or a digit, at least 40 characters in, so
 * "e.g. this" or "v. 2" don't cut it short. Null when the text stays whole.
 */
export function splitFirstSentence(text: string): [string, string] | null {
  if (text.length <= SHORT_TEXT) return null;
  const m = /^([\s\S]{40,}?[.!?])\s+(?=[\p{Lu}\d„"(])/u.exec(text);
  if (!m) return null;
  const rest = text.slice(m[0].length);
  return rest.trim() ? [m[1]!, rest] : null;
}

/**
 * A page's or a part's explanation: the first sentence, the rest behind "More" (no
 * pages full of text before the first setting).
 */
export function MoreText({ text, className }: { text: string; className?: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const parts = splitFirstSentence(text);
  if (!parts) return <p className={className}>{text}</p>;
  return (
    <p className={className}>
      {parts[0]}
      {open && <> {parts[1]}</>}{" "}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="font-medium whitespace-nowrap text-brand-600 hover:underline dark:text-brand-300"
      >
        {open ? t("common.layout.less") : t("common.layout.more")}
      </button>
    </p>
  );
}
