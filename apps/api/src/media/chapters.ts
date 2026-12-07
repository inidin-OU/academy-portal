import type { Chapter, TranscriptSegment } from "@academy/contracts";

/**
 * Heuristic chaptering until the AI pipeline (HLD §8.3, topic segmentation)
 * lands: split the transcript into roughly even chapters, preferring to cut at
 * pauses, and title each chapter with its opening words.
 */
export function generateChapters(segments: TranscriptSegment[], durationMs: number): Chapter[] {
  if (segments.length === 0 || durationMs <= 0) return [];
  // Aim for ~8 chapters, each between 1 and 5 minutes.
  const target = Math.min(5 * 60_000, Math.max(60_000, durationMs / 8));
  const groups: TranscriptSegment[][] = [];
  let current: TranscriptSegment[] = [];
  for (const seg of segments) {
    const first = current[0];
    if (first) {
      const length = seg.startMs - first.startMs;
      const gap = seg.startMs - current[current.length - 1]!.endMs;
      if ((length >= target && gap >= 1500) || length >= target * 1.5) {
        groups.push(current);
        current = [];
      }
    }
    current.push(seg);
  }
  if (current.length) groups.push(current);

  // Fold a very short trailing chapter into the previous one.
  if (groups.length > 1) {
    const last = groups[groups.length - 1]!;
    if (last[last.length - 1]!.endMs - last[0]!.startMs < target / 4) groups[groups.length - 2]!.push(...groups.pop()!);
  }

  return groups.map((g, i) => ({
    position: i + 1,
    startMs: i === 0 ? 0 : g[0]!.startMs,
    endMs: i === groups.length - 1 ? durationMs : groups[i + 1]![0]!.startMs,
    title: titleFrom(g.map((s) => s.text).join(" ")),
  }));
}

export function titleFrom(text: string, max = 60): string {
  const sentence = (text.match(/^[^.!?]+[.!?]?/)?.[0] ?? text).trim().replace(/[.!?,;:]+$/, "");
  if (sentence.length <= max) return sentence;
  const cut = sentence.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 20)).trim()}…`;
}
