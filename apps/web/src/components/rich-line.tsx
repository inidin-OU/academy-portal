import { Fragment } from "react";

/**
 * One line of an instruction, easier to read: "„Label“", "“Label”" and "«Label»" in bold, "→" as a
 * separator, technical names (Employee_ID, access_as_user, admin.directory.group.readonly,
 * ?toolsets=all) and addresses (https://…) as code; the rest as it is. Used by the setup steps
 * (components/steps.tsx) and the hints under form fields.
 */
export function Rich({ text }: { text: string }) {
  const parts = text
    .split(
      /(\s*→\s*|[“„«][^”“»]+[”“»]|https?:\/\/[^\s,;)]+[^\s,;).]|\?[a-z]+=[\w,]+|\b[a-z]+(?:\.[a-z_]+){2,}\b|\b[A-Za-z][A-Za-z0-9]*(?:[_.][A-Za-z0-9]+)*_[A-Za-z0-9_.]+\b)/g,
    )
    .filter(Boolean);
  return (
    <>
      {parts.map((p, i) =>
        /^\s*→\s*$/.test(p) ? (
          <Fragment key={i}>
            <span aria-hidden className="mx-1 inline-block text-teal-600 dark:text-teal-400">
              ›
            </span>
            <span className="sr-only"> → </span>
          </Fragment>
        ) : /^[“„«]/.test(p) ? (
          <strong key={i} className="font-semibold text-slate-900 dark:text-slate-100">
            {p.slice(1, -1).trim()}
          </strong>
        ) : /^(https?:\/\/|\?[a-z]+=|[A-Za-z][\w.]*_|[a-z]+(\.[a-z_]+){2,}$)/.test(p) ? (
          <code
            key={i}
            className="rounded bg-slate-100 px-1 py-0.5 text-[0.85em] break-all text-slate-800 dark:bg-slate-800 dark:text-slate-100"
          >
            {p}
          </code>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

/**
 * A text's first sentence and the rest. A sentence ends at ".", "!" or "?" before a space and a capital
 * letter (any script); "e.g. Microsoft" or "z. B. Teams" don't end one.
 */
export function splitSentences(text: string): [string, string] {
  const all = text.trim();
  for (const m of all.matchAll(/[.!?]\s+(?=[\p{Lu}„“«(])/gu)) {
    const lead = all.slice(0, m.index + 1);
    if (
      /(?:\b[\p{L}]\.[\p{L}]|\bz\.\s?B|\b(?:etc|bzw|vgl|ca|usw|approx|incl|resp|Nr|No|cf|p\.?\s?ex|ex|esim|nt|jne|ecc|p\.?\s?es)|\b\p{L})\.$/iu.test(
        lead,
      )
    )
      continue;
    return [lead, all.slice(m.index + m[0].length)];
  }
  return [all, ""];
}
