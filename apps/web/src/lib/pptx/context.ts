/**
 * The state of one slide while it is read into deck items, and how boxes in the slide's EMU
 * coordinates (inside groups too) land on the canvas inside the slide's frame.
 */
import type { DeckFrame, DeckItem } from "@academy/contracts";
import { A, deep, kid, num, P, type Box, type Files, type Place, type Rel } from "./xml";

/** EMU in one typographic point: font sizes in points become world units with the slide's scale. */
export const EMU_PER_PT = 12700;

/** One slide being read: its parts, the frame its items go into, and the items made so far. */
export interface Context {
  files: Files;
  theme: Map<string, string>;
  layout: Document | null;
  master: Document | null;
  slideRels: Map<string, Rel>;
  /** World units per EMU. */
  scale: number;
  frame: DeckFrame;
  upload: (bytes: Uint8Array, name: string) => Promise<string | null>;
  /** A sound or film of the slide, stored for the deck: a file of it, or a Studio recording. */
  media: (
    bytes: Uint8Array,
    name: string,
    kind: "audio" | "video",
  ) => Promise<{ file: string } | { asset: string } | null>;
  items: DeckItem[];
  /** PowerPoint's shape id → the items made from that shape, for its animations. */
  shapes: Map<string, string[]>;
}

/** Notes which items a PowerPoint shape became (its id is in its cNvPr). */
export function made(ctx: Context, el: Element, from: number) {
  const id = deep(el, P, "cNvPr")?.getAttribute("id");
  if (!id) return;
  ctx.shapes.set(id, [...(ctx.shapes.get(id) ?? []), ...ctx.items.slice(from).map((i) => i.id)]);
}

/** Rounds to one decimal, which is fine enough for places and sizes on the canvas. */
export const round = (n: number) => Math.round(n * 10) / 10;

/** Slide EMU box → world box inside the frame; what is placed with it belongs to the slide. */
export function toWorld(ctx: Context, b: Box) {
  return {
    x: round(ctx.frame.x + b.x * ctx.scale),
    y: round(ctx.frame.y + b.y * ctx.scale),
    w: Math.max(1, round(b.w * ctx.scale)),
    h: Math.max(1, round(b.h * ctx.scale)),
    rotation: round(b.rot),
    parent: ctx.frame.id,
  };
}

/**
 * A group's children use their own coordinates, mapped into the group's box: the mapping for its
 * children, or null when the group does not say how (then they keep the group's surroundings).
 */
export function groupPlace(el: Element, place: Place): Place | null {
  const xfrm = deep(kid(el, P, "grpSpPr"), A, "xfrm");
  const off = kid(xfrm, A, "off");
  const ext = kid(xfrm, A, "ext");
  const chOff = kid(xfrm, A, "chOff");
  const chExt = kid(xfrm, A, "chExt");
  if (!off || !ext || !chOff || !chExt) return null;
  const sx = num(ext.getAttribute("cx")) / (num(chExt.getAttribute("cx")) || 1);
  const sy = num(ext.getAttribute("cy")) / (num(chExt.getAttribute("cy")) || 1);
  return (b) =>
    place({
      x: num(off.getAttribute("x")) + (b.x - num(chOff.getAttribute("x"))) * sx,
      y: num(off.getAttribute("y")) + (b.y - num(chOff.getAttribute("y"))) * sy,
      w: b.w * sx,
      h: b.h * sy,
      rot: b.rot,
    });
}
