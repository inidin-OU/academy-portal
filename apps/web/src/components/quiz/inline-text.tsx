/**
 * A question's or an answer's words with the little formatting they may have (ADR 0594): **bold**, *italic* and
 * `code`. Everything else stays as written; nothing is read as HTML or a link.
 */
import type { ReactNode } from "react";

/** The signs, in the order they are looked for: code first, so stars inside code stay stars. */
const TOKEN = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g;

/** `text` as words with code, bold and italic. */
export function InlineText({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    const key = `${m.index}`;
    if (m[1] !== undefined)
      out.push(
        <code
          key={key}
          className="rounded bg-course-soft px-1 py-0.5 font-(family-name:--course-code-font) text-[0.9em]"
        >
          {m[1]}
        </code>,
      );
    else if (m[2] !== undefined) out.push(<strong key={key}>{m[2]}</strong>);
    else out.push(<em key={key}>{m[3]}</em>);
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return <>{out}</>;
}

/** The words without the signs, for reading aloud and labels. */
export const plainText = (text: string) => text.replace(TOKEN, (_m, c, b, i) => c ?? b ?? i);
