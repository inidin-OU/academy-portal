"use client";

/**
 * The presenter's picture on slides: its place on a slide, the corner of the player, and the AI
 * avatar mark that always goes with it. Slides draw it without the live session's state.
 */

import { createContext, useContext, useEffect, useRef, type CSSProperties } from "react";
import type { DeckItem } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { ProxiedImage } from "@/components/signed-in-media";

/**
 * What the presenter's places on slides show: the live picture while presenting, the avatar's
 * preview picture while editing.
 */
export const AvatarLive = createContext<{ stream: MediaStream | null; preview: string | null }>({
  stream: null,
  preview: null,
});

function StreamVideo({ stream, className, style }: { stream: MediaStream; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  // Muted: the sound plays once, from the presenter's own element.
  return <video ref={ref} muted autoPlay playsInline className={className} style={style} />;
}

/** The mark that always goes with the avatar's picture. */
function AiAvatarMark({ size }: { size: number }) {
  const { t } = useI18n();
  return (
    <span
      className="absolute left-1/2 -translate-x-1/2 rounded-full bg-slate-900/75 font-semibold whitespace-nowrap text-white"
      style={{
        bottom: size * 0.06,
        fontSize: Math.max(8, size * 0.075),
        padding: `${size * 0.012}px ${size * 0.05}px`,
      }}
    >
      {t("studio.presentations.presenter.mark")}
    </span>
  );
}

/** The outline of a person, where an avatar has no picture (or its picture fails to load). */
export const Silhouette = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" className="size-full p-[18%] text-sky-700/40" aria-hidden>
    <path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zm0 2c-4.4 0-8 2.5-8 6v1h16v-1c0-3.5-3.6-6-8-6z" />
  </svg>
);

/**
 * The presenter's place on a slide: its live picture while it presents, its preview while editing,
 * nothing otherwise.
 */
export function AvatarView({
  item,
  style,
  editing,
}: {
  item: Extract<DeckItem, { type: "avatar" }>;
  style: CSSProperties;
  editing: boolean;
}) {
  const { stream, preview } = useContext(AvatarLive);
  if (!editing && !stream) return null;
  const size = Math.min(item.w, item.h);
  return (
    <div
      data-media
      className="absolute overflow-hidden bg-gradient-to-br from-sky-100 to-violet-200"
      style={{
        ...style,
        borderRadius: item.shape === "circle" ? "50%" : size * 0.12,
        boxShadow: `0 ${size * 0.03}px ${size * 0.1}px rgba(15, 23, 42, 0.25)`,
      }}
    >
      {stream ? (
        <StreamVideo stream={stream} className="size-full max-w-none object-cover" />
      ) : preview ? (
        <ProxiedImage
          src={preview}
          draggable={false}
          className="size-full max-w-none object-cover"
          fallback={<Silhouette />}
        />
      ) : (
        <Silhouette />
      )}
      <AiAvatarMark size={size} />
    </div>
  );
}

/** The presenter in a corner of the player, on slides that give it no place of its own. */
export function FloatingAvatar({ stream }: { stream: MediaStream }) {
  return (
    <div className="pointer-events-none absolute right-4 bottom-4 aspect-square w-[min(28%,12rem)] overflow-hidden rounded-full bg-slate-800 shadow-2xl ring-2 ring-white/70">
      <StreamVideo stream={stream} className="size-full max-w-none object-cover" />
      <AiAvatarMark size={160} />
    </div>
  );
}
