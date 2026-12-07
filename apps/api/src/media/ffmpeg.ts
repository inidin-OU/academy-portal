/** ffmpeg and ffprobe for the media pipeline: probing, HLS streams, waveforms, cuts and thumbnails. */
import { spawn } from "node:child_process";
import { access, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** What probing a file found. */
export interface ProbeResult {
  durationMs: number;
  /** As shown (turned for phone videos recorded upright); 0 for sound-only files. */
  width: number;
  height: number;
  hasVideo: boolean;
  hasAudio: boolean;
  /** The picture stream's index in the file: cover art may come before it. */
  videoIndex?: number;
  /** How long the picture runs; the stream is made this long (sound beyond it is cut, sound short of it padded). */
  pictureMs?: number;
}

/** One rung of the bitrate ladder. */
export interface Rendition {
  name: string;
  height: number;
  videoKbps: number;
  /** H.264 level (main profile) the rendition is encoded at, e.g. "4.0". */
  level?: string;
}

/** Bitrate ladder (HLD §8.3); renditions taller than the source are skipped. */
export const LADDER: Rendition[] = [
  { name: "360p", height: 360, videoKbps: 800, level: "3.1" },
  { name: "720p", height: 720, videoKbps: 2800, level: "3.1" },
  { name: "1080p", height: 1080, videoKbps: 5000, level: "4.0" },
  // Screen recordings on large displays: sharp text in full screen.
  { name: "1440p", height: 1440, videoKbps: 9000, level: "5.0" },
  { name: "2160p", height: 2160, videoKbps: 16000, level: "5.1" },
];

/** CODECS value of a rendition for the master playlist: main profile at its level. */
const avcCodec = (r: Rendition) =>
  `avc1.4d40${Math.round(Number(r.level ?? "3.1") * 10)
    .toString(16)
    .padStart(2, "0")}`;

/** ffmpeg or ffprobe failed, or the file is not what it should be. */
export class ProcessError extends Error {}

/**
 * The demuxers ffmpeg may open an upload with: media containers. Playlists and lists of files
 * (HLS, DASH, concat, image sequences) are left out, since they make ffmpeg read further files or
 * addresses named inside the upload.
 */
export const INPUT_FORMATS = [
  "mov",
  "matroska",
  "webm",
  "avi",
  "mpeg",
  "mpegts",
  "flv",
  "ogg",
  "wav",
  "mp3",
  "aac",
  "flac",
  "asf",
  "aiff",
  "caf",
  "amr",
  "w64",
];
/** Before every input: local files only (no network, no other protocols) and only the formats above. */
const INPUT_GUARD = ["-protocol_whitelist", "file,pipe", "-format_whitelist", INPUT_FORMATS.join(",")];

/** The arguments with the input guard in front of each input (ffmpeg's -i, ffprobe's file). */
export function guardedArgs(cmd: string, args: string[]): string[] {
  if (cmd === "ffprobe") return [...INPUT_GUARD, ...args];
  if (cmd !== "ffmpeg") return args;
  return args.flatMap((arg) => (arg === "-i" ? [...INPUT_GUARD, arg] : [arg]));
}

/** Runs ffmpeg or ffprobe with the input guard; resolves with its output, rejects with the last lines of its errors. */
export function run(cmd: string, args: string[], opts: { timeoutMs?: number; cwd?: string } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, guardedArgs(cmd, args), {
      stdio: ["ignore", "pipe", "pipe"],
      ...(opts.cwd ? { cwd: opts.cwd } : {}),
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d: Buffer) => (out += d.toString()));
    child.stderr.on("data", (d: Buffer) => {
      err += d.toString();
      if (err.length > 64_000) err = err.slice(-32_000);
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), opts.timeoutMs ?? 30 * 60_000);
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new ProcessError(`${cmd} could not start: ${e.message}`));
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else
        reject(
          new ProcessError(`${cmd} exited with ${signal ?? code}: ${err.trim().split("\n").slice(-5).join(" | ")}`),
        );
    });
  });
}

/** One stream as ffprobe lists it. */
interface ProbeStream {
  index?: number;
  codec_type?: string;
  width?: number;
  height?: number;
  duration?: string;
  disposition?: { attached_pic?: number };
  tags?: { rotate?: string };
  side_data_list?: { rotation?: number }[];
}

/** What a file holds, by ffprobe: its length, picture size, sound, and how long the picture really runs. */
export async function probe(path: string): Promise<ProbeResult> {
  const raw = await run("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", path], {
    timeoutMs: 60_000,
  });
  const info = JSON.parse(raw) as { format?: { duration?: string }; streams?: ProbeStream[] };
  // Cover art in audio files shows up as a one-frame "video" stream; it is not a video.
  const video = info.streams?.find(
    (s) => s.codec_type === "video" && s.width && s.height && s.disposition?.attached_pic !== 1,
  );
  const audio = info.streams?.find((s) => s.codec_type === "audio");
  if (!video && !audio) throw new ProcessError("no video or audio stream found");
  const stream = video ? String(video.index ?? "v:0") : "a:0";
  const header = Number(info.format?.duration ?? video?.duration ?? audio?.duration ?? 0);
  const { seconds, picture } = await measured(path, stream, header, video);
  if (!Number.isFinite(seconds) || seconds <= 0) throw new ProcessError("could not determine duration");
  return probeResult(seconds, picture, video, audio);
}

/**
 * The length (from the header, else by decoding) and how long the picture runs. A header without a length is
 * decoded; a film's picture is decoded too, to check the header against what the file holds.
 */
async function measured(
  path: string,
  stream: string,
  header: number,
  video: ProbeStream | undefined,
): Promise<{ seconds: number; picture: number | undefined }> {
  let seconds = header;
  let picture: number | undefined;
  if (!Number.isFinite(seconds) || seconds <= 0) seconds = picture = await decodedDuration(path, stream);
  else if (video) {
    // The header can promise more picture than the file holds (an upload cut short, a damaged
    // download): a stream made from it would stop after the first seconds. Such a file fails here, saying so.
    const held = await decodedDuration(path, stream);
    const promised = Number(video.duration);
    if (Number.isFinite(promised) && promised > 0 && held > 0 && promised - held > Math.max(2, promised * 0.1)) {
      throw new ProcessError(
        `the file holds only ${held.toFixed(1)} s of the ${promised.toFixed(1)} s of picture it announces: it is incomplete or damaged; upload it again`,
      );
    }
    picture = Number.isFinite(promised) && promised > 0 ? promised : held > 0 ? held : undefined;
  }
  return { seconds, picture };
}

/** The probe's answer from the measured length and the streams found. */
function probeResult(
  seconds: number,
  picture: number | undefined,
  video: ProbeStream | undefined,
  audio: ProbeStream | undefined,
): ProbeResult {
  // Phone videos recorded upright are stored on their side with a turn to show them; ffmpeg turns them while decoding.
  const turn =
    Math.abs(
      Number(video?.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? video?.tags?.rotate ?? 0),
    ) %
      180 ===
    90;
  return {
    durationMs: Math.round(seconds * 1000),
    width: (turn ? video?.height : video?.width) ?? 0,
    height: (turn ? video?.width : video?.height) ?? 0,
    hasVideo: Boolean(video),
    hasAudio: Boolean(audio),
    ...(video?.index !== undefined ? { videoIndex: video.index } : {}),
    ...(video && picture ? { pictureMs: Math.round(picture * 1000) } : {}),
  };
}

/**
 * Duration by decoding the whole file, for containers without a duration in
 * their header (browser MediaRecorder WebM). Slower, but exact.
 */
async function decodedDuration(path: string, stream: string): Promise<number> {
  const out = await run(
    "ffprobe",
    ["-v", "error", "-select_streams", stream, "-show_entries", "packet=pts_time", "-of", "csv=p=0", path],
    {
      timeoutMs: 10 * 60_000,
    },
  );
  return timeSpan(out);
}

/**
 * Largest timestamp in ffprobe's per-packet CSV output. Only the first field
 * counts: depending on the file, ffprobe appends extra (often empty) fields,
 * e.g. Chromium MediaRecorder recordings print `0.034000,`.
 */
export function lastTimestamp(csv: string): number {
  let max = 0;
  for (const line of csv.split("\n")) {
    const t = Number.parseFloat(line.split(",")[0] ?? "");
    if (Number.isFinite(t) && t > max) max = t;
  }
  return max;
}

/** How long the packets of ffprobe's CSV output run: from the first timestamp to the last (files may start later than 0). */
export function timeSpan(csv: string): number {
  let min = Infinity;
  let max = 0;
  for (const line of csv.split("\n")) {
    const t = Number.parseFloat(line.split(",")[0] ?? "");
    if (!Number.isFinite(t)) continue;
    if (t > max) max = t;
    if (t < min) min = t;
  }
  return Number.isFinite(min) && min > 0 ? max - min : max;
}

/**
 * Where ffmpeg writes the fMP4 init segment depends on its version: next to the playlist (6.x) or
 * in the working directory (newer). The HLS commands therefore run inside the rendition's folder
 * with relative names, and a missing init segment fails the step instead of making a stream that
 * stops after its first seconds.
 */
async function hasInit(dir: string): Promise<void> {
  await access(join(dir, "init.mp4")).catch(() => {
    throw new ProcessError("ffmpeg wrote no init.mp4 for the stream");
  });
}

/** The renditions for a source of this height. */
export function renditionsFor(sourceHeight: number): Rendition[] {
  const fitting = LADDER.filter((r) => r.height <= sourceHeight);
  // Always produce at least one rendition, scaled to the source if it is tiny.
  return fitting.length
    ? fitting
    : [{ ...LADDER[0]!, name: `${sourceHeight}p`, height: sourceHeight - (sourceHeight % 2) }];
}

/**
 * Transcodes to a CMAF-style HLS ladder: one H.264/AAC media playlist per
 * rendition plus a master playlist, all under `outDir`. Returns the master
 * playlist's file name.
 */
export async function transcodeHls(src: string, outDir: string, info: ProbeResult): Promise<string> {
  if (!info.hasVideo) return transcodeAudioHls(src, outDir);
  const renditions = renditionsFor(info.height);
  const master = ["#EXTM3U", "#EXT-X-VERSION:6", "#EXT-X-INDEPENDENT-SEGMENTS"];
  for (const r of renditions) {
    const dir = join(outDir, r.name);
    await mkdir(dir, { recursive: true });
    const width = Math.round((info.width * r.height) / info.height / 2) * 2;
    await run(
      "ffmpeg",
      [
        "-hide_banner",
        "-y",
        "-i",
        src,
        "-map",
        info.videoIndex !== undefined ? `0:${info.videoIndex}` : "0:v:0",
        // Sound shorter than the picture (a browser recording whose sound stopped, a clip with a short
        // jingle) is padded with silence up to the picture's length; otherwise players stall where the
        // sound ends. The length is set, not left to -shortest, whose handling of padded sound changed
        // between ffmpeg versions and could end a stream where the sound ended.
        ...(info.hasAudio ? ["-map", "0:a:0", "-c:a", "aac", "-b:a", "128k", "-ac", "2", "-af", "apad"] : []),
        "-t",
        ((info.pictureMs ?? info.durationMs) / 1000).toFixed(3),
        "-vf",
        `scale=${width}:${r.height}`,
        // 8-bit 4:2:0, which the main profile and every browser take: phones film 10-bit HDR, screen
        // recorders and downloads may be 4:4:4 or RGB.
        "-pix_fmt",
        "yuv420p",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-profile:v",
        "main",
        "-level:v",
        r.level ?? "3.1",
        "-b:v",
        `${r.videoKbps}k`,
        "-maxrate",
        `${Math.round(r.videoKbps * 1.07)}k`,
        "-bufsize",
        `${r.videoKbps * 2}k`,
        // Keyframe every 2 s so 4 s segments always start on one.
        "-force_key_frames",
        "expr:gte(t,n_forced*2)",
        "-sc_threshold",
        "0",
        "-f",
        "hls",
        "-hls_time",
        "4",
        "-hls_playlist_type",
        "vod",
        "-hls_segment_type",
        "fmp4",
        "-hls_fmp4_init_filename",
        "init.mp4",
        "-hls_segment_filename",
        "seg_%05d.m4s",
        "index.m3u8",
      ],
      { cwd: dir },
    );
    await hasInit(dir);
    const bandwidth = (r.videoKbps + (info.hasAudio ? 128 : 0)) * 1000;
    const codecs = info.hasAudio ? `${avcCodec(r)},mp4a.40.2` : avcCodec(r);
    master.push(
      `#EXT-X-STREAM-INF:BANDWIDTH=${bandwidth},RESOLUTION=${width}x${r.height},CODECS="${codecs}"`,
      `${r.name}/index.m3u8`,
    );
  }
  await writeFile(join(outDir, "master.m3u8"), master.join("\n") + "\n");
  return "master.m3u8";
}

/** Sound only: a single AAC rendition, so the same HLS players and media tokens work. */
async function transcodeAudioHls(src: string, outDir: string): Promise<string> {
  const dir = join(outDir, "audio");
  await mkdir(dir, { recursive: true });
  await run(
    "ffmpeg",
    [
      "-hide_banner",
      "-y",
      "-i",
      src,
      "-map",
      "0:a:0",
      "-vn",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-ac",
      "2",
      "-f",
      "hls",
      "-hls_time",
      "6",
      "-hls_playlist_type",
      "vod",
      "-hls_segment_type",
      "fmp4",
      "-hls_fmp4_init_filename",
      "init.mp4",
      "-hls_segment_filename",
      "seg_%05d.m4s",
      "index.m3u8",
    ],
    { cwd: dir },
  );
  await hasInit(dir);
  const master = [
    "#EXTM3U",
    "#EXT-X-VERSION:6",
    "#EXT-X-INDEPENDENT-SEGMENTS",
    '#EXT-X-STREAM-INF:BANDWIDTH=128000,CODECS="mp4a.40.2"',
    "audio/index.m3u8",
  ];
  await writeFile(join(outDir, "master.m3u8"), master.join("\n") + "\n");
  return "master.m3u8";
}

/** Picture of the sound wave across the whole recording, for the library and the editing timeline. */
export async function waveform(src: string, out: string): Promise<void> {
  await run(
    "ffmpeg",
    [
      "-hide_banner",
      "-y",
      "-i",
      src,
      "-filter_complex",
      "[0:a:0]aformat=channel_layouts=mono,showwavespic=s=1600x160:colors=0x0d9488",
      "-frames:v",
      "1",
      out,
    ],
    { timeoutMs: 10 * 60_000 },
  );
}

/** A stretch of a source file to keep, with what the source holds. */
export interface RenderPart {
  path: string;
  info: ProbeResult;
  startMs: number;
  endMs: number;
}

/**
 * Cuts the parts out of their sources and joins them, in order, into one file. Video parts are
 * scaled and padded to the first part's size at 30 fps, so recordings of different sizes can be
 * joined; parts without sound get silence. Sound-only parts make an MP3 file: a format the platform
 * signs (ADR 0426), where MPEG-4 audio is only read.
 */
export async function renderParts(parts: RenderPart[], out: string): Promise<void> {
  const inputs = [...new Set(parts.map((p) => p.path))];
  const video = parts[0]!.info.hasVideo;
  const width = Math.round((parts[0]!.info.width || 1280) / 2) * 2;
  const height = Math.round((parts[0]!.info.height || 720) / 2) * 2;
  const filters: string[] = [];
  const labels: string[] = [];
  parts.forEach((p, i) => {
    const input = inputs.indexOf(p.path);
    const start = (p.startMs / 1000).toFixed(3);
    const end = (p.endMs / 1000).toFixed(3);
    if (video) {
      filters.push(
        `[${input}:v:0]trim=start=${start}:end=${end},setpts=PTS-STARTPTS,` +
          `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v${i}]`,
      );
    }
    filters.push(
      p.info.hasAudio
        ? `[${input}:a:0]atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo[a${i}]`
        : `anullsrc=r=48000:cl=stereo,atrim=duration=${((p.endMs - p.startMs) / 1000).toFixed(3)}[a${i}]`,
    );
    labels.push(video ? `[v${i}][a${i}]` : `[a${i}]`);
  });
  filters.push(`${labels.join("")}concat=n=${parts.length}:v=${video ? 1 : 0}:a=1${video ? "[v]" : ""}[a]`);
  await run("ffmpeg", [
    "-hide_banner",
    "-y",
    ...inputs.flatMap((path) => ["-i", path]),
    "-filter_complex",
    filters.join(";"),
    ...(video ? ["-map", "[v]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20"] : []),
    "-map",
    "[a]",
    ...(video ? ["-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart"] : ["-c:a", "libmp3lame", "-b:a", "192k"]),
    out,
  ]);
}

/** One frame early in the film (a tenth in, at most 5 s), 640 px wide, as a JPEG picture. */
export async function thumbnail(src: string, out: string, info: ProbeResult): Promise<void> {
  const at = Math.min(info.durationMs / 1000 / 10, 5).toFixed(2);
  await run(
    "ffmpeg",
    ["-hide_banner", "-y", "-ss", at, "-i", src, "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", out],
    {
      timeoutMs: 120_000,
    },
  );
}

/** Mono 16 kHz MP3: small enough for transcription APIs' upload limits. */
export async function extractAudio(src: string, out: string): Promise<void> {
  await run("ffmpeg", ["-hide_banner", "-y", "-i", src, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", out]);
}
