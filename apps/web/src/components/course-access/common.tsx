"use client";

/** The status line that both the access form and the assignments of a course show, and the assignments' text styles. */

/** A short confirmation after a save or an assignment; nothing when there is no text. */
export function Status({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
      {text}
    </p>
  );
}

/** Class of a section heading in the assignments. */
export const sectionTitle = "font-medium";
/** Class of a hint or an empty-state line. */
export const hintClass = "text-sm text-slate-500";
