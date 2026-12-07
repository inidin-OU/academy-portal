"use client";
/**
 * The video player: loading the film, streaming it, the Media Session, progress and watch reports, the knowledge
 * checks and the subtitles live here; the transcript, the picture, the subtitle language and both looks' controls
 * are parts in `video-player/`.
 */
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { WATCH_BUCKET_MS, type PublicCheckpoint, type VideoDetail } from "@academy/contracts";
import { api, apiUrl } from "@/lib/api";
import { attachHls, streamIdentity } from "@/lib/hls";
import { useAuth } from "@/lib/auth";
import { useI18n, useLanguageReady } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import type { Feedback } from "./question";
import { ErrorText } from "./ui";
import { SubtitleLanguages } from "./video-player/languages";
import { VideoPicture } from "./video-player/picture";
import {
  classicElement,
  linesOf,
  placeTranscript,
  posterOf,
  stageElement,
  subtitleOf,
  waitingElement,
} from "./video-player/layouts";
import { bindMediaSession } from "./video-player/media-session";
import { VideoTranscript } from "./video-player/transcript";

export { formatTime } from "./video-player/format";

const COMPLETE_AT = 0.9;
const SAVE_EVERY_MS = 10_000;
const WATCH_REPORT_MS = 15_000;

interface Props {
  videoAssetId: string;
  /** Learning object the video belongs to; progress and checkpoint answers are recorded against it. */
  learningObjectId: string;
  checkpoints?: PublicCheckpoint[];
  startMs?: number;
  /** Authors preview without gating or progress tracking. */
  preview?: boolean;
  onComplete?: () => void;
  onTime?: (ms: number) => void;
  /** Fill the height it is given (lesson page on wide screens) instead of a 16:9 box. */
  fill?: boolean;
  /** Where to show the transcript (the lesson's side panel); beside the video when not given. */
  transcriptTarget?: HTMLElement | null;
  /** false: no transcript at all (the lesson's side panel is hidden). */
  showTranscript?: boolean;
  /**
   * The course player's look: the video on the room's stage with the chapters as a strip below,
   * speed and subtitles in `settingsTarget` (the player's settings panel, when open).
   */
  stage?: boolean;
  settingsTarget?: HTMLElement | null;
  /** What the phone's lock screen and the media controls show (Media Session): the lesson, and its course. */
  mediaTitle?: string;
  mediaAlbum?: string;
}

/**
 * HLS player (HLD §8.2) with chapters, a click-to-seek transcript, playback
 * speed with pitch correction, and in-video knowledge checks that pause
 * playback until answered.
 */
export function VideoPlayer({
  videoAssetId,
  learningObjectId,
  checkpoints = [],
  startMs,
  preview,
  onComplete,
  onTime,
  fill = false,
  transcriptTarget,
  showTranscript = true,
  stage = false,
  settingsTarget,
  mediaTitle,
  mediaAlbum,
}: Props) {
  const { session } = useAuth();
  const { t, locale } = useI18n();
  const languageReady = useLanguageReady();
  const errorText = useErrorText();
  // A <video>, or an <audio> for audio lessons: phones keep playing audio with the screen off.
  const ref = useRef<HTMLMediaElement>(null);
  const transcriptRef = useRef<HTMLOListElement>(null);
  const [video, setVideo] = useState<VideoDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(0);
  const [speed, setSpeed] = useState(1);
  // Subtitles: "" is the original transcript, otherwise a translated track's language.
  const [subLang, setSubLang] = useState("");
  const [showSubs, setShowSubs] = useState(false);
  const [answered, setAnswered] = useState<Set<string>>(new Set());
  const [active, setActive] = useState<PublicCheckpoint | null>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<Feedback | undefined>();
  const completedRef = useRef(false);
  const lastSavedRef = useRef(0);
  // Watched 5-second buckets not yet reported (drop-off analytics).
  const watchedRef = useRef(new Set<number>());

  useEffect(() => {
    if (!session || preview) return;
    const flush = () => {
      const buckets = [...watchedRef.current];
      if (!buckets.length) return;
      watchedRef.current.clear();
      api
        .reportWatch(session.token, learningObjectId, buckets)
        .catch(() => buckets.forEach((b) => watchedRef.current.add(b)));
    };
    const timer = setInterval(flush, WATCH_REPORT_MS);
    return () => {
      clearInterval(timer);
      flush();
    };
  }, [session, preview, learningObjectId]);

  useEffect(() => {
    if (!session) return;
    api
      .getVideo(session.token, videoAssetId)
      .then((r) => setVideo(r.video))
      .catch((e) => setError(errorText(e)));
  }, [session, videoAssetId, errorText]);

  // Playback failures are worded in the language shown when they happen, not when the stream was attached.
  const playbackFailed = useEffectEvent((unsupported: boolean) =>
    setError(t(unsupported ? "learn.video.unsupported" : "learn.video.playbackError")),
  );
  const stream = video?.playbackUrl ? streamIdentity(video.playbackUrl) : null;
  // Attach the stream (see attachHls).
  useEffect(() => {
    const el = ref.current;
    if (!el || !video?.playbackUrl) return;
    const src = apiUrl(video.playbackUrl);
    let destroy: (() => void) | undefined;
    const seekToStart = () => {
      if (startMs) el.currentTime = startMs / 1000;
    };
    el.addEventListener("loadedmetadata", seekToStart, { once: true });
    let gone = false;
    void attachHls(el, src, {
      onFatal: () => playbackFailed(false),
      onUnsupported: () => playbackFailed(true),
    }).then((stop) => (gone ? stop() : (destroy = stop)));
    return () => {
      gone = true;
      el.removeEventListener("loadedmetadata", seekToStart);
      destroy?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- A newly signed address of the same film keeps the player as it is (see streamIdentity); only another film or start reattaches.
  }, [stream, startMs]);

  // The phone's lock screen and media keys (Media Session): title, course, play and pause, skip and seek.
  useEffect(() => {
    const el = ref.current;
    if (!el || !video || typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    return bindMediaSession(el, video, { title: mediaTitle, album: mediaAlbum });
  }, [video, mediaTitle, mediaAlbum]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.playbackRate = speed;
    el.preservesPitch = true;
  }, [speed]);

  const save = useCallback(
    async (ms: number, completed = false) => {
      if (!session || preview) return;
      lastSavedRef.current = Date.now();
      await api
        .updateProgress(session.token, learningObjectId, {
          positionMs: Math.round(ms),
          ...(completed ? { completed } : {}),
        })
        .catch(() => {});
    },
    [session, preview, learningObjectId],
  );

  const onTimeUpdate = () => {
    const el = ref.current;
    if (!el) return;
    const ms = el.currentTime * 1000;
    setNowMs(ms);
    onTime?.(ms);
    if (preview) return;
    if (!el.paused) watchedRef.current.add(Math.floor(ms / WATCH_BUCKET_MS));
    // Gate: the first unanswered checkpoint we reach (or skip past) pauses playback.
    const due = checkpoints.filter((c) => !answered.has(c.id) && c.atMs <= ms).sort((a, b) => a.atMs - b.atMs)[0];
    if (due && !active) {
      el.pause();
      el.currentTime = due.atMs / 1000;
      setActive(due);
      setSelection([]);
      setFeedback(undefined);
      return;
    }
    if (!completedRef.current && el.duration && ms >= el.duration * 1000 * COMPLETE_AT) {
      completedRef.current = true;
      // Notify only once the completion is stored, so listeners re-reading progress see it.
      void save(ms, true).then(() => onComplete?.());
    } else if (!el.paused && Date.now() - lastSavedRef.current > SAVE_EVERY_MS) {
      void save(ms);
    }
  };

  async function submitCheckpoint() {
    if (!session || !active) return;
    try {
      const r = await api.answerCheckpoint(session.token, learningObjectId, active.id, selection);
      // Offline: the answer is queued and graded on reconnect; carry on watching.
      if (r.queued) continueAfterCheckpoint();
      else setFeedback(r.data);
    } catch (e) {
      setError(errorText(e));
    }
  }

  function continueAfterCheckpoint() {
    if (!active) return;
    setAnswered((s) => new Set(s).add(active.id));
    setActive(null);
    void ref.current?.play();
  }

  const seek = (ms: number) => {
    if (ref.current) {
      ref.current.currentTime = ms / 1000;
      void ref.current.play();
    }
  };

  // Learners whose language differs from the video's get subtitles in their language, if there are any.
  useEffect(() => {
    if (!video || !languageReady) return;
    const own = video.captionTracks.find((c) => c.language.split("-")[0] === locale.toUpperCase());
    if (own && !video.language.startsWith(locale)) {
      setSubLang(own.language);
      setShowSubs(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Once per video, after the learner's language has loaded; a later language switch or a refetched copy of the same video must not override the subtitles they chose.
  }, [video?.id, languageReady]);
  const lines = linesOf(video, subLang);

  // Keep the active transcript line in view without moving the page.
  const activeIdx = lines.findLastIndex((s) => s.startMs <= nowMs);
  const subtitle = subtitleOf(lines, activeIdx, nowMs, showSubs);
  useEffect(() => {
    const list = transcriptRef.current;
    const item = list?.children[activeIdx] as HTMLElement | undefined;
    if (list && item)
      list.scrollTo({ top: item.offsetTop - list.offsetTop - list.clientHeight / 3, behavior: "smooth" });
  }, [activeIdx]);

  if (error) return <ErrorText error={error} />;
  if (!video || video.status !== "ready") return waitingElement(t, video, { stage, fill });

  const transcript = (
    <VideoTranscript
      stage={stage}
      transcriptTarget={transcriptTarget}
      fill={fill}
      lines={lines}
      activeIdx={activeIdx}
      transcriptRef={transcriptRef}
      seek={seek}
    />
  );
  const transcriptOut = placeTranscript(transcript, { showTranscript, transcriptTarget, stage });

  const audio = video.kind === "audio";
  const poster = posterOf(video);
  const picture = (
    <VideoPicture
      audio={audio}
      poster={poster}
      mediaRef={ref}
      active={active}
      onTimeUpdate={onTimeUpdate}
      save={save}
      fill={fill}
      stage={stage}
      subtitle={subtitle}
      selection={selection}
      setSelection={setSelection}
      feedback={feedback}
      continueAfterCheckpoint={continueAfterCheckpoint}
      submitCheckpoint={submitCheckpoint}
    />
  );

  const languages = video.captionTracks.length > 0 && (
    <SubtitleLanguages video={video} subLang={subLang} setSubLang={setSubLang} stage={stage} />
  );

  const look = {
    video,
    audio,
    picture,
    transcriptOut,
    languages,
    nowMs,
    seek,
    speed,
    setSpeed,
    lines,
    showSubs,
    setShowSubs,
  };
  if (stage) return stageElement(look, settingsTarget);
  return classicElement(look, { transcriptTarget, showTranscript, fill });
}
