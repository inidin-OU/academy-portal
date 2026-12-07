import type { TranscriptSegment } from "@academy/contracts";

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;

function toMs(t: string): number {
  const m = TIME.exec(t);
  if (!m) throw new Error(`bad timestamp: ${t}`);
  const [, h, min, s, frac] = m;
  return ((Number(h ?? 0) * 60 + Number(min)) * 60 + Number(s)) * 1000 + Number(frac!.padEnd(3, "0"));
}

const stripTags = (s: string) =>
  s
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");

/** Parses WebVTT or SRT cues into transcript segments, ignoring styling, notes and cue settings. */
export function parseCaptions(raw: string): TranscriptSegment[] {
  const text = raw.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const segments: TranscriptSegment[] = [];
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split("\n").filter((l) => l.trim() !== "");
    const timingIdx = lines.findIndex((l) => l.includes("-->"));
    if (timingIdx < 0) continue; // header, NOTE, STYLE or REGION block
    const [start, rest] = lines[timingIdx]!.split("-->") as [string, string];
    const end = rest.trim().split(/\s+/)[0]!;
    const body = stripTags(lines.slice(timingIdx + 1).join(" "))
      .replace(/\s+/g, " ")
      .trim();
    if (!body) continue;
    const startMs = toMs(start.trim());
    const endMs = toMs(end);
    if (endMs <= startMs) continue;
    segments.push({ startMs, endMs, text: body });
  }
  return segments.sort((a, b) => a.startMs - b.startMs);
}
