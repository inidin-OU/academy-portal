import type { TranscriptSegment } from "@academy/contracts";

/**
 * Audio in knowledge sources (ADR 0399): a recording becomes what was said, as passages with the
 * time they start at. The organisation's own speech recognition hears it; the sound itself is
 * never kept, as no file of a knowledge source is (ADR 0016).
 */

/** Sound files read for their speech. */
export const AUDIO_TYPES = ["mp3", "wav", "m4a", "ogg", "oga", "opus", "flac"];

/** Whether a file's bytes are the kind of sound its name says. */
export function isAudio(d: Buffer, ext: string): boolean {
  const at = (o: number, s: string) => d.subarray(o, o + s.length).toString("latin1") === s;
  switch (ext) {
    case "mp3":
      // An ID3 tag, or straight into an MPEG audio frame (11 sync bits).
      return at(0, "ID3") || (d.length > 2 && d[0] === 0xff && (d[1]! & 0xe0) === 0xe0);
    case "wav":
      return at(0, "RIFF") && at(8, "WAVE");
    case "m4a":
      return at(4, "ftyp");
    case "ogg":
    case "oga":
    case "opus":
      return at(0, "OggS");
    case "flac":
      return at(0, "fLaC");
    default:
      return false;
  }
}

/** Films read for their speech and for what they show (ADR 0399). */
export const VIDEO_TYPES = ["mp4", "m4v", "mov", "webm", "mkv"];

/** Whether a file's bytes are the kind of film its name says. */
export function isVideo(d: Buffer, ext: string): boolean {
  const at = (o: number, s: string) => d.subarray(o, o + s.length).toString("latin1") === s;
  switch (ext) {
    case "mp4":
    case "m4v":
      return at(4, "ftyp");
    case "mov":
      // QuickTime files start with any of their atoms.
      return ["ftyp", "moov", "mdat", "wide", "free", "skip"].some((a) => at(4, a));
    case "webm":
    case "mkv":
      return d.length > 4 && d.readUInt32BE(0) === 0x1a45dfa3;
    default:
      return false;
  }
}

/** Something seen in a film at a moment: a still described like a picture. */
export interface SeenAt {
  atMs: number;
  text: string;
}

/** What the intake needs from the organisation's speech recognition: what was said, and in which language. */
export type RecordingTranscriber = (
  tenantId: string,
  audioPath: string,
) => Promise<{ segments: TranscriptSegment[]; language: string | null } | null>;

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

/**
 * A transcript as Markdown: a section per few minutes, headed by the time it starts at, so a passage
 * says where in the recording it was said. Empty when nothing was said.
 */
export function transcriptMarkdown(
  title: string,
  segments: readonly TranscriptSegment[],
  seen: readonly SeenAt[] = [],
  sectionMs = 180_000,
): string {
  // What was said and what was seen, in the order they happen; a still stands as its own paragraph.
  const items = [
    ...segments.filter((s) => s.text.trim()).map((s) => ({ at: s.startMs, text: s.text.trim(), still: false })),
    ...seen.filter((s) => s.text.trim()).map((s) => ({ at: s.atMs, text: s.text.trim(), still: true })),
  ].sort((a, b) => a.at - b.at || Number(a.still) - Number(b.still));
  if (!items.length) return "";
  const parts: string[] = [`# ${title.replace(/[\r\n#]+/g, " ").trim() || "Recording"}`];
  let start = -1;
  let blocks: string[] = [];
  let said: string[] = [];
  const close = () => {
    if (said.length) blocks.push(said.join(" "));
    said = [];
  };
  const flush = () => {
    close();
    if (blocks.length) parts.push(`## ${clock(start)}\n\n${blocks.join("\n\n")}`);
    blocks = [];
  };
  for (const item of items) {
    if (start < 0 || item.at - start >= sectionMs) {
      flush();
      start = item.at;
    }
    if (item.still) {
      close();
      blocks.push(item.text);
    } else said.push(item.text);
  }
  flush();
  return parts.join("\n\n");
}
