"use client";

import { useEffect, useRef, useState } from "react";
import type { MascotSpeechLoop } from "@academy/contracts";
import { apiUrl } from "@/lib/api";
import { useSignedInMedia } from "../signed-in-media";
import { MascotStill } from "./still";
import { useMascot } from "./provider";

/**
 * The mascot while a voice speaks (ADR 0365), ported from the website's assistant figure: one of the
 * set's speech loops, picked at random and started at a random frame. It follows the voice's `level`:
 * when the voice is quiet for 0.3 s the loop runs on to a closed mouth and waits there; when the
 * answer ends it stops on a closed mouth and the still face returns. Chrome, Edge and Firefox get the
 * WebM with alpha, WebKit the sprite of the same frames. Nothing of it loads before it first speaks.
 * With reduced motion, or without a set, it stays a still (the neutral figure opens its mouth with
 * the voice, unless motion is reduced). It only decorates.
 */
export function MascotSpeech({
  active,
  level,
  size,
  className = "",
}: {
  active: boolean;
  level: number;
  size: number;
  className?: string;
}) {
  const { view } = useMascot();
  const reduced = useReducedMotion();
  const loops = view?.speech ?? [];
  const speaking = active && !reduced && loops.length > 0;
  // The loop stays until it has closed its mouth, also after the answer ended.
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    if (speaking) setMoving(true);
  }, [speaking]);

  if (moving && loops.length) {
    return (
      <span
        aria-hidden
        className={`inline-block shrink-0 overflow-hidden ${className}`}
        style={{ width: size, height: size }}
      >
        <Loop loops={loops} active={speaking} level={level} onRest={() => setMoving(false)} size={size} />
      </span>
    );
  }
  const open = !view && active && !reduced && level > VOICED;
  return <MascotStill slot="emoji.smile" size={size} face={open ? "open" : undefined} className={className} />;
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(q.matches);
    const on = () => setReduced(q.matches);
    q.addEventListener?.("change", on);
    return () => q.removeEventListener?.("change", on);
  }, []);
  return reduced;
}

/** Above this the voice counts as sounding (a voice presenter's level: RMS × 4). */
const VOICED = 0.06;
/** A pause of the voice this long lets the mouth close and the loop wait. */
const QUIET_MS = 300;
const CLOSED = 1;

/** WebKit (Safari, every browser on iOS) shows a WebM's colours but not its transparency: it gets the sprite. */
const webkit = () => typeof navigator !== "undefined" && /Apple/.test(navigator.vendor);

function Loop({
  loops,
  active,
  level,
  onRest,
  size,
}: {
  loops: MascotSpeechLoop[];
  active: boolean;
  level: number;
  onRest: () => void;
  size: number;
}) {
  const [loop] = useState(() => loops[Math.floor(Math.random() * loops.length)]!);
  const [sprite, setSprite] = useState(webkit);
  const { src, state } = useSignedInMedia(apiUrl(sprite ? loop.sprite : loop.webm));
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const live = useRef({ active, level, onRest });
  useEffect(() => {
    live.current = { active, level, onRest };
  });

  // A file that can't be had: back to the still.
  useEffect(() => {
    if (state !== "failed") return;
    if (!sprite) setSprite(true);
    else live.current.onRest();
  }, [state, sprite]);

  useEffect(() => {
    if (!src) return;
    const starts: number[] = [];
    let total = 0;
    for (const [ms] of loop.frames) {
      starts.push(total);
      total += ms;
    }
    const v = sprite ? null : video.current;
    const at = (t: number) => {
      let i = starts.length - 1;
      while (i > 0 && starts[i]! > t) i--;
      return i;
    };
    const show = (i: number) => {
      const el = frame.current;
      if (!el) return;
      const col = i % loop.columns,
        row = Math.floor(i / loop.columns);
      el.style.backgroundPosition = `${loop.columns > 1 ? (col / (loop.columns - 1)) * 100 : 0}% ${loop.rows > 1 ? (row / (loop.rows - 1)) * 100 : 0}%`;
    };

    let t = starts[Math.floor(Math.random() * starts.length)]!;
    let playing = false;
    let heard = false;
    let quietSince = performance.now();
    let last = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const { active, level } = live.current;
      const dt = now - last;
      last = now;
      if (level > VOICED) {
        heard = true;
        quietSince = now;
      }
      // Without a level (no Web Audio) the loop simply plays while it speaks.
      const want = active && (!heard || now - quietSince < QUIET_MS);
      if (playing) t = v ? v.currentTime * 1000 : (t + dt) % total;
      const i = at(t);
      if (want && !playing) {
        // Each new stretch of speech starts somewhere else in the loop.
        t = starts[Math.floor(Math.random() * starts.length)]!;
        if (v) {
          v.currentTime = t / 1000;
          void v.play().catch(() => setSprite(true));
        }
        playing = true;
      } else if (!want && playing && loop.frames[i]![1] === CLOSED) {
        v?.pause();
        playing = false;
        if (!active) return live.current.onRest();
      } else if (!want && !playing && !active) {
        return live.current.onRest();
      }
      if (sprite) show(at(t));
      raf = requestAnimationFrame(tick);
    };
    if (sprite) show(at(t));
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      v?.pause();
    };
  }, [loop, sprite, src]);

  if (!src) return <MascotStill slot="emoji.smile" size={size} />;
  return sprite ? (
    <div
      ref={frame}
      className="size-full bg-no-repeat"
      style={{ backgroundImage: `url(${src})`, backgroundSize: `${loop.columns * 100}% ${loop.rows * 100}%` }}
    />
  ) : (
    <video
      ref={video}
      className="size-full object-contain"
      src={src}
      muted
      loop
      playsInline
      preload="auto"
      width={size}
      height={size}
      onError={() => setSprite(true)}
    />
  );
}
