"use client";

import { apiUrl } from "@/lib/api";
import { pickStill, stillUrl, type NeutralFace } from "@/lib/mascot";
import { useSignedInMedia } from "../signed-in-media";
import { NeutralMascot } from "./neutral";
import { useMascot } from "./provider";

/**
 * One still of the mascot (ADR 0365): the operator's picture for `slot`, along its fallbacks
 * (e.g. emoji.oops → emoji.pondering → emoji.smile), else the neutral figure. It stands beside the
 * AI label, never in its place. Without `label` it only decorates and is hidden from screen readers;
 * with one it carries meaning and gets the set's alt text (the label when the set has none).
 */
export function MascotStill({
  slot,
  size,
  label,
  face,
  className = "",
}: {
  slot: string;
  size: number;
  label?: string;
  face?: NeutralFace;
  className?: string;
}) {
  const { view, ready } = useMascot();
  const picked = pickStill(view, slot);
  const url = picked ? apiUrl(stillUrl(picked.still, size)) : null;
  const { src, state } = useSignedInMedia(url);
  const box = { width: size, height: size };
  if (src) {
    const alt = label ? picked!.still.alt || label : "";
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={alt}
        aria-hidden={label ? undefined : true}
        width={size}
        height={size}
        draggable={false}
        className={`shrink-0 object-contain ${className}`}
        style={box}
        data-mascot={picked!.slot}
      />
    );
  }
  // While the set or its file loads: an empty place of the same size, so nothing jumps.
  if (!ready || (url && state !== "failed"))
    return <span aria-hidden className={`inline-block shrink-0 ${className}`} style={box} />;
  return <NeutralMascot slot={slot} size={size} face={face} label={label} className={`shrink-0 ${className}`} />;
}
