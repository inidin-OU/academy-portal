/** git's conflict markers in a merged file (ADR 0206): the conflicting parts, and one part resolved. */

const BLOCK = /^<{7}[^\n]*\n([\s\S]*?)(?:^\|{7}[^\n]*\n[\s\S]*?)?^={7}\n([\s\S]*?)^>{7}[^\n]*(?:\n|$)/gm;

export interface ConflictBlock {
  ours: string;
  theirs: string;
}

export function conflictBlocks(text: string): ConflictBlock[] {
  return [...text.matchAll(BLOCK)].map((m) => ({ ours: m[1]!, theirs: m[2]! }));
}

/** The text with conflicting part `index` replaced by one side, or both (ours first). */
export function resolveBlock(text: string, index: number, take: "ours" | "theirs" | "both"): string {
  let i = 0;
  return text.replace(BLOCK, (whole, ours: string, theirs: string) =>
    i++ !== index ? whole : take === "ours" ? ours : take === "theirs" ? theirs : ours + theirs,
  );
}
