/** The canvas camera: the box around a deck, a view that fits a box, and screen-to-world conversion. */

import type { DeckItem } from "@academy/contracts";

/** Where the canvas view looks, how far it is zoomed in and how it is turned. */
export interface Camera {
  /** World point at the centre of the view. */
  x: number;
  y: number;
  /** Screen pixels per world unit. */
  scale: number;
  /** Degrees the world is turned (the negative of a frame's rotation, to show it upright). */
  rotation: number;
}

/** Box around everything on the canvas (ignoring rotation, which is fine for an overview). */
export function bounds(items: DeckItem[]): { x: number; y: number; w: number; h: number } {
  if (!items.length) return { x: -800, y: -450, w: 1600, h: 900 };
  const x = Math.min(...items.map((i) => i.x));
  const y = Math.min(...items.map((i) => i.y));
  const r = Math.max(...items.map((i) => i.x + i.w));
  const b = Math.max(...items.map((i) => i.y + i.h));
  return { x, y, w: r - x, h: b - y };
}

/** The camera that shows `box` filling the view with a margin, turned upright when `rotation` is given. */
export function fit(
  box: { x: number; y: number; w: number; h: number },
  view: { w: number; h: number },
  rotation = 0,
  margin = 0.92,
): Camera {
  return {
    x: box.x + box.w / 2,
    y: box.y + box.h / 2,
    scale: Math.max(0.0001, Math.min(view.w / box.w, view.h / box.h) * margin),
    rotation: -rotation,
  };
}

/** CSS transform of the world layer for a camera, in a view of the given size. */
export const worldTransform = (c: Camera, view: { w: number; h: number }) =>
  `translate(${view.w / 2}px, ${view.h / 2}px) scale(${c.scale}) rotate(${c.rotation}deg) translate(${-c.x}px, ${-c.y}px)`;

/** Screen position (relative to the view) to world coordinates, for an unrotated camera. */
export const toWorld = (c: Camera, view: { w: number; h: number }, sx: number, sy: number) => ({
  x: c.x + (sx - view.w / 2) / c.scale,
  y: c.y + (sy - view.h / 2) / c.scale,
});
