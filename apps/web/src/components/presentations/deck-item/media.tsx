// A sound or film on a deck's slide (components/presentations/deck-item.tsx): a file, a Studio recording
// (or the card saying how far it is), or a YouTube or Vimeo player behind its consent placeholder.
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { DeckItem, DeckVideo } from "@academy/contracts";
import { apiUrl } from "@/lib/api";
import { EMBED_PROVIDERS, embedSrc, playerMayLoad } from "@/lib/embed";
import { attachHls } from "@/lib/hls";
import { useI18n } from "@/lib/i18n";
import { usePrivacyChoices } from "@/lib/privacy-choices";
import { EmbedConsent } from "../embed-consent";
import { corner } from "./common";

/** The deck's Studio recordings (from the presentation), for the slides that show them. */
const Videos = createContext<Record<string, DeckVideo>>({});
/** Gives the slides inside it the deck's Studio recordings, by asset. */
export const DeckVideos = ({ videos, children }: { videos?: Record<string, DeckVideo>; children: ReactNode }) => (
  <Videos.Provider value={videos ?? {}}>{children}</Videos.Provider>
);

/** What an embedded film needs: the item, its player, whether its slide runs, the privacy choices and the click. */
interface EmbedShow {
  item: Extract<DeckItem, { type: "media" }>;
  embed: NonNullable<Extract<DeckItem, { type: "media" }>["embed"]>;
  style: CSSProperties;
  playing: boolean;
  editing: boolean;
  choices: ReturnType<typeof usePrivacyChoices>;
  clicked: boolean;
  onLoad: () => void;
  size: number;
}

/** A YouTube or Vimeo film: the consent placeholder, its player, or (outside its slide) a card. */
function embedElement({ item, embed, style, playing, editing, choices, clicked, onLoad, size }: EmbedShow) {
  if (playing && !editing && !playerMayLoad(choices, embed.provider, clicked)) {
    return <EmbedConsent embed={embed} style={style} radius={corner(item, 0.03)} onLoad={onLoad} />;
  }
  if (playing && !editing) {
    return (
      <iframe
        data-media
        src={embedSrc(embed, { autoplay: item.autoplay || clicked, loop: item.loop })}
        title={EMBED_PROVIDERS[embed.provider].name}
        allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        className="absolute bg-black"
        style={{ ...style, border: 0, borderRadius: corner(item, 0.03) }}
      />
    );
  }
  return (
    <div
      className="absolute grid place-items-center bg-gradient-to-br from-slate-800 to-slate-900 text-white"
      style={{ ...style, borderRadius: corner(item, 0.03) }}
    >
      <div className="flex flex-col items-center" style={{ gap: size * 0.04, fontSize: Math.max(10, size * 0.07) }}>
        <span
          className={`grid place-items-center rounded-full ${embed.provider === "youtube" ? "bg-red-600" : "bg-sky-500"}`}
          style={{ width: size * 0.22, height: size * 0.22 }}
        >
          <svg viewBox="0 0 24 24" fill="currentColor" style={{ width: size * 0.1, height: size * 0.1 }} aria-hidden>
            <path d="M8 5l11 7-11 7z" />
          </svg>
        </span>
        <span className="font-semibold">{embed.provider === "youtube" ? "YouTube" : "Vimeo"}</span>
      </div>
    </div>
  );
}

/** The words for a Studio recording that is not ready: failed, missing, uploading or a step of its making. */
const pendingLabel = (video: DeckVideo | undefined) => {
  const status = video?.status;
  return status === "failed"
    ? "studio.presentations.media.failed"
    : !video
      ? "studio.presentations.media.missing"
      : status === "uploading"
        ? "studio.presentations.media.uploading"
        : video.step === "transcode"
          ? "studio.presentations.media.converting"
          : video.step === "transcript"
            ? "studio.presentations.media.transcribing"
            : "studio.presentations.media.preparing";
};

/** What a recording that is not ready yet shows: the item, its recording (if any), the size and the words. */
interface PendingShow {
  item: Extract<DeckItem, { type: "media" }>;
  video: DeckVideo | undefined;
  style: CSSProperties;
  size: number;
  t: ReturnType<typeof useI18n>["t"];
}

/** A Studio recording not ready yet: what happens to it, and how far it is. */
function pendingElement({ item, video, style, size, t }: PendingShow) {
  const status = video?.status;
  const label = pendingLabel(video);
  const progress = status === "failed" || !video ? null : (video.progress ?? 0);
  return (
    <div
      className="absolute grid place-items-center bg-slate-800 text-center text-slate-100"
      style={{
        ...style,
        borderRadius: corner(item, 0.03),
        fontSize: Math.max(10, size * 0.06),
        padding: size * 0.08,
      }}
    >
      <div className="flex w-full flex-col items-center" style={{ gap: size * 0.04 }}>
        <span>{t(label)}</span>
        {progress !== null && (
          <>
            <span
              className="w-full max-w-[80%] overflow-hidden rounded-full bg-slate-600"
              style={{ height: Math.max(4, size * 0.025) }}
            >
              <span
                className="block h-full rounded-full bg-gradient-to-r from-sky-400 to-teal-400 transition-[width] duration-700"
                style={{ width: `${progress}%` }}
              />
            </span>
            <span className="tabular-nums opacity-80">
              {t("studio.presentations.media.percent", { percent: progress })}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * A sound or film on a slide: plays from the start when `playing` turns on (its slide and click
 * reached), stops when it turns off. A Studio recording plays as its stream; until it is ready a
 * card says so.
 */
export function MediaView({
  item,
  imageBase,
  style,
  playing,
  editing,
}: {
  item: Extract<DeckItem, { type: "media" }>;
  imageBase: string;
  style: CSSProperties;
  playing: boolean;
  editing: boolean;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [running, setRunning] = useState(false);
  /** A YouTube or Vimeo player: clicked to load on its placeholder (ADR 0292). */
  const [clicked, setClicked] = useState(false);
  const choices = usePrivacyChoices();
  const video = useContext(Videos)[item.asset ?? ""];
  const stream = item.asset ? (video?.playbackUrl ?? null) : null;
  const src = item.file ? apiUrl(`${imageBase}${item.file}`) : undefined;
  // The stream is attached once per recording: a link signed anew for the same recording must not
  // restart a film that is playing.
  const streamRef = useRef(stream);
  streamRef.current = stream;
  const hasStream = Boolean(stream);
  useEffect(() => {
    const el = ref.current;
    if (!el || !streamRef.current) return;
    let stop: (() => void) | undefined;
    let gone = false;
    void attachHls(el, apiUrl(streamRef.current)).then((s) => (gone ? s() : (stop = s)));
    return () => {
      gone = true;
      stop?.();
    };
  }, [item.asset, hasStream]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (playing && item.autoplay) {
      el.currentTime = 0;
      void el.play().catch(() => {});
    } else if (!playing) el.pause();
  }, [playing, item.autoplay]);
  const toggle = () => {
    const el = ref.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  };
  const events = { onPlay: () => setRunning(true), onPause: () => setRunning(false), onEnded: () => setRunning(false) };
  const size = Math.min(item.w, item.h);
  // YouTube and Vimeo: their own player, loaded only while its slide is shown and only after a click
  // on its placeholder, or at once where the person always allows the provider (ADR 0292); until
  // the slide is shown a card.
  if (item.embed)
    return embedElement({
      item,
      embed: item.embed,
      style,
      playing,
      editing,
      choices,
      clicked,
      onLoad: () => setClicked(true),
      size,
    });
  if (item.asset && !stream) return pendingElement({ item, video, style, size, t });
  if (item.kind === "video") {
    return (
      <video
        ref={ref}
        data-media
        src={src}
        poster={video?.posterUrl ? apiUrl(video.posterUrl) : undefined}
        loop={item.loop}
        playsInline
        preload="metadata"
        controls={!editing}
        {...events}
        className="absolute max-w-none bg-slate-900 object-contain"
        style={{ ...style, borderRadius: corner(item, 0.03), pointerEvents: editing ? "none" : undefined }}
      />
    );
  }
  // A sound shows as a round button; while editing it is only its sign.
  return (
    <div data-media className="absolute grid place-items-center" style={style}>
      <audio ref={ref} src={src} loop={item.loop} preload="metadata" {...events} />
      <button
        type="button"
        aria-label={t(running ? "studio.presentations.media.pause" : "studio.presentations.media.play")}
        onClick={(e) => {
          e.stopPropagation();
          toggle();
        }}
        className="grid place-items-center rounded-full bg-gradient-to-br from-sky-400 to-violet-500 text-white shadow-lg"
        style={{ width: size, height: size, pointerEvents: editing ? "none" : undefined }}
      >
        <svg viewBox="0 0 24 24" fill="currentColor" style={{ width: size * 0.45, height: size * 0.45 }} aria-hidden>
          {running ? (
            <path d="M7 5h4v14H7zM13 5h4v14h-4z" />
          ) : (
            <path d="M3 9v6h4l5 4V5L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z" />
          )}
        </svg>
      </button>
    </div>
  );
}
