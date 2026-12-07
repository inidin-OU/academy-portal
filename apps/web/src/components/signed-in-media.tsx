"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { AiFileBadge } from "@/components/ai-upload";
import { forgetSignedInMedia, isAiMadeMedia, isSignedInMedia, signedInMediaBlob } from "@/lib/signed-in-media";

/**
 * Providers' preview pictures and sounds, for signed-in people only (ADR 0336, LR4b): our media
 * proxy needs the bearer token, which a picture or audio element can't send. These fetch the file
 * with the token and show it from a `blob:` address, revoked when the element goes. Every preview
 * address the API hands out (avatars, voices, stock photos, the presenter) goes through here; none is
 * set on an element directly (`signed-in-media.test.ts` checks).
 */

export type SignedInMediaState = "idle" | "loading" | "ready" | "failed";

/**
 * A `blob:` address for one of our media proxy addresses, while the component shows it. `enabled`
 * false waits (a picture not yet in view). Another address than ours gives nothing: it is never
 * loaded, with or without the token.
 */
export function useSignedInMedia(
  url: string | null | undefined,
  enabled = true,
): { src: string | null; state: SignedInMediaState } {
  const { session } = useAuth();
  const token = session?.token ?? null;
  const [loaded, setLoaded] = useState<{ url: string; src: string | null; state: SignedInMediaState } | null>(null);

  useEffect(() => {
    if (!token) forgetSignedInMedia();
  }, [token]);

  useEffect(() => {
    if (!url || !enabled) return;
    if (!token || !isSignedInMedia(url)) {
      setLoaded({ url, src: null, state: "failed" });
      return;
    }
    let live = true;
    let objectUrl: string | null = null;
    setLoaded({ url, src: null, state: "loading" });
    signedInMediaBlob(url, token).then(
      (blob) => {
        if (!live) return;
        objectUrl = URL.createObjectURL(blob);
        setLoaded({ url, src: objectUrl, state: "ready" });
      },
      () => live && setLoaded({ url, src: null, state: "failed" }),
    );
    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, token, enabled]);

  if (!url) return { src: null, state: "idle" };
  if (!loaded || loaded.url !== url) return { src: null, state: enabled ? "loading" : "idle" };
  return { src: loaded.src, state: loaded.state };
}

/** Whether an element is (nearly) in view, for pictures in long lists. Without IntersectionObserver: at once. */
function useInView<T extends Element>(lazy: boolean) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(!lazy);
  useEffect(() => {
    if (seen) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return setSeen(true);
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), {
      rootMargin: "200px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return { ref, seen };
}

/**
 * A provider's preview picture from our media proxy. While it loads, and when it can't, the
 * `fallback` (or a neutral grey area of the same size) stands in its place.
 */
export function ProxiedImage({
  src,
  alt = "",
  className = "",
  fallback,
  lazy = false,
  draggable,
  markAi = false,
}: {
  src: string | null | undefined;
  alt?: string;
  className?: string;
  fallback?: ReactNode;
  /** Loads only once (nearly) in view: for long lists of avatars and photos. */
  lazy?: boolean;
  draggable?: boolean;
  /** Shows the mark of a picture a model made, where its file says so (lesson pictures, ADR 0562). */
  markAi?: boolean;
}) {
  const { ref, seen } = useInView<HTMLSpanElement>(lazy);
  const { src: blob, state } = useSignedInMedia(src, seen);
  if (blob && markAi && src && isAiMadeMedia(src)) {
    return (
      <span className="relative block w-fit max-w-full">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={blob} alt={alt} draggable={draggable} className={className} />
        <AiFileBadge ai className="absolute left-2 top-5" />
      </span>
    );
  }
  if (blob) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={blob} alt={alt} draggable={draggable} className={className} />;
  }
  return (
    <span
      ref={ref}
      role={alt ? "img" : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
      aria-busy={state === "loading" || undefined}
      className={fallback ? `block ${className}` : `block bg-slate-100 dark:bg-slate-800 ${className}`}
    >
      {fallback}
    </span>
  );
}

/** A provider's voice sample from our media proxy; nothing until it has loaded. */
export function ProxiedAudio({ src, className = "" }: { src: string | null | undefined; className?: string }) {
  const { src: blob } = useSignedInMedia(src);
  if (!blob) return null;
  return <audio controls preload="metadata" src={blob} className={className} />;
}
