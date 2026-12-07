/** The most the voice reads of one answer. */
export const SPOKEN_MAX = 4000;

/**
 * An AI's answer as plain text to read aloud: no markdown (links as their text, no code blocks), no
 * citation marks, cut at a sentence's end within what the voice reads.
 */
export function spokenText(text: string): string {
  const plain = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[\^?\d+(?:\s*[,–-]\s*\d+)*\]|【[^】]*】/g, "")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^\s*\|?(?:\s*:?-{3,}:?\s*\|?)+\s*$/gm, "")
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, "")
    .replace(/(\*\*|\*|~~)(\S(?:.*?\S)?)\1/g, "$2")
    .replace(/(^|\W)(__|_)(\S(?:.*?\S)?)\2(?=\W|$)/g, "$1$3")
    .replace(/\|/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (plain.length <= SPOKEN_MAX) return plain;
  const cut = plain.slice(0, SPOKEN_MAX);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "), cut.lastIndexOf("\n"));
  return (
    end > SPOKEN_MAX / 2
      ? cut.slice(0, end + 1)
      : cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : SPOKEN_MAX)
  ).trim();
}
