/**
 * Prose in passages (ADR 0466), without any import: the table reader's own process (ADR 0473)
 * bundles this, and under Node's permission model it may load nothing but its one file.
 */

/** The most characters of one passage. */
export const MAX_CHARS = 900;

/**
 * Splits prose at paragraph, then sentence, then line boundaries into chunks of at most `max`
 * characters. Nothing is dropped (ADR 0466): a piece without any boundary is cut at a space, or hard.
 */
export function splitText(text: string, max = MAX_CHARS): string[] {
  const out: string[] = [];
  let current = "";
  const pieces = text
    .split(/\n\s*\n/)
    .flatMap((p) => (p.length > max ? fit(p, max) : [p]))
    .map((p) => p.trim())
    .filter(Boolean);
  for (const piece of pieces) {
    if (current && current.length + piece.length + 1 > max) {
      out.push(current);
      current = "";
    }
    current = current ? `${current} ${piece}` : piece;
  }
  if (current) out.push(current);
  return out;
}

/** A paragraph longer than `max`, in parts no longer than it: by sentences, then lines, then words. */
function fit(paragraph: string, max: number): string[] {
  // Every character lands in a sentence: text ending in punctuation, or the rest after the last one.
  const sentences = paragraph.match(/[^.!?]*[.!?]+\s*|[^.!?]+/g) ?? [paragraph];
  return sentences.flatMap((s) =>
    s.length <= max ? [s] : s.split("\n").flatMap((line) => (line.length <= max ? [line] : cutLine(line, max))),
  );
}

/** A line longer than `max` in parts: at the last space that leaves a reasonable part, else hard. */
export function cutLine(line: string, max: number): string[] {
  const parts: string[] = [];
  let rest = line;
  while (rest.length > max) {
    const space = rest.lastIndexOf(" ", max);
    const at = space > max / 2 ? space : max;
    parts.push(rest.slice(0, at));
    rest = rest.slice(at).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}
