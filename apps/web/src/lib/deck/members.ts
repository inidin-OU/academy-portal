/** Slides as units: what belongs to a frame, and moving, resizing and turning a frame with what it holds. */

import type { CanvasDeck, DeckFrame, DeckItem } from "@academy/contracts";
import { centreOf, framesOf, isConnector } from "./common";

/** Turns a point around a centre by `deg` degrees (clockwise, like CSS). */
function turn(p: { x: number; y: number }, c: { x: number; y: number }, deg: number) {
  const r = (deg * Math.PI) / 180;
  const [dx, dy] = [p.x - c.x, p.y - c.y];
  return { x: c.x + dx * Math.cos(r) - dy * Math.sin(r), y: c.y + dx * Math.sin(r) + dy * Math.cos(r) };
}

const holds = (f: DeckFrame, p: { x: number; y: number }) => {
  const c = centreOf(f);
  const local = turn(p, c, -f.rotation);
  return Math.abs(local.x - c.x) <= f.w / 2 && Math.abs(local.y - c.y) <= f.h / 2;
};

/**
 * What belongs to a frame: the items that name it as their slide, and what belongs to those (frames
 * inside frames), so a slide moves, resizes and turns as one, wherever its text runs. Connectors
 * are not members: they follow their frames on their own.
 */
export function membersOf(deck: CanvasDeck, frameId: string): DeckItem[] {
  const out: DeckItem[] = [];
  const seen = new Set([frameId]);
  const walk = (id: string) => {
    for (const item of deck.items) {
      if (item.parent !== id || seen.has(item.id) || isConnector(item)) continue;
      seen.add(item.id);
      out.push(item);
      if (item.type === "frame") walk(item.id);
    }
  };
  walk(frameId);
  return out;
}

/**
 * The frame an item lands in: the smallest one holding its middle (the innermost of nested frames), never the
 * item itself or what is inside it.
 */
export function frameAt(deck: CanvasDeck, item: DeckItem): DeckFrame | undefined {
  const inside = new Set([item.id, ...(item.type === "frame" ? membersOf(deck, item.id).map((i) => i.id) : [])]);
  const m = centreOf(item);
  return framesOf(deck)
    .filter((f) => !inside.has(f.id) && (item.type !== "frame" || f.w * f.h > item.w * item.h) && holds(f, m))
    .sort((a, b) => a.w * a.h - b.w * b.h)[0];
}

/**
 * Decks from before slides knew their content: everything drawn above a frame whose middle lies in it
 * is given that frame (the innermost one), as the editor used to work it out on every drag.
 */
export function adopt(deck: CanvasDeck): CanvasDeck {
  const index = new Map(deck.items.map((i, n) => [i.id, n]));
  const frames = framesOf(deck);
  let changed = false;
  const items = deck.items.map((item) => {
    if (item.parent || isConnector(item)) return item;
    const m = centreOf(item);
    const owner = frames
      .filter(
        (f) =>
          f.id !== item.id &&
          index.get(f.id)! < index.get(item.id)! &&
          (item.type !== "frame" || f.w * f.h > item.w * item.h) &&
          holds(f, m),
      )
      .sort((a, b) => a.w * a.h - b.w * b.h)[0];
    if (!owner) return item;
    changed = true;
    return { ...item, parent: owner.id } as DeckItem;
  });
  return changed ? { ...deck, items } : deck;
}

/** Gives an item (and what belongs to it) to a frame or to none, drawn above that frame. */
export function reparent(deck: CanvasDeck, id: string, parent: string | undefined): CanvasDeck {
  const item = deck.items.find((i) => i.id === id);
  if (!item || item.parent === parent) return deck;
  let items = deck.items.map((i) => (i.id === id ? ({ ...i, parent } as DeckItem) : i));
  if (parent && items.findIndex((i) => i.id === id) < items.findIndex((i) => i.id === parent)) {
    const moved = [items.find((i) => i.id === id)!, ...membersOf({ ...deck, items }, id)];
    const ids = new Set(moved.map((i) => i.id));
    items = items.filter((i) => !ids.has(i.id));
    const after = items.findIndex((i) => i.id === parent) + 1;
    items = [...items.slice(0, after), ...moved, ...items.slice(after)];
  }
  return { ...deck, items };
}

/** Moves a frame and its members by (dx, dy), from where they were (`orig`). */
export function moveGroup(orig: DeckItem[], dx: number, dy: number): DeckItem[] {
  return orig.map((i) => ({ ...i, x: Math.round(i.x + dx), y: Math.round(i.y + dy) }));
}

/** Resizes a frame to w × h and scales its members with it, anchored at the frame's top-left corner. */
export function scaleGroup(frame: DeckItem, members: DeckItem[], w: number, h: number): DeckItem[] {
  const sx = w / frame.w;
  const sy = h / frame.h;
  const s = Math.min(sx, sy);
  const scaled = members.map((i) => {
    const next = {
      ...i,
      x: Math.round(frame.x + (i.x - frame.x) * sx),
      y: Math.round(frame.y + (i.y - frame.y) * sy),
      w: Math.max(1, Math.round(i.w * sx)),
      h: Math.max(1, Math.round(i.h * sy)),
    };
    return next.type === "text" || next.type === "table"
      ? { ...next, fontSize: Math.max(4, Math.round(next.fontSize * s * 10) / 10) }
      : next;
  });
  return [{ ...frame, w: Math.round(w), h: Math.round(h) }, ...scaled];
}

/** Turns a frame to `rotation` and its members around the frame's middle by the same amount. */
export function rotateGroup(frame: DeckItem, members: DeckItem[], rotation: number): DeckItem[] {
  const delta = rotation - frame.rotation;
  const c = centreOf(frame);
  const turned = members.map((i) => {
    const m = turn(centreOf(i), c, delta);
    let r = i.rotation + delta;
    if (r > 180) r -= 360;
    if (r < -180) r += 360;
    return { ...i, x: Math.round(m.x - i.w / 2), y: Math.round(m.y - i.h / 2), rotation: Math.round(r * 10) / 10 };
  });
  return [{ ...frame, rotation }, ...turned];
}

/** Applies changed items (by id) to a deck. */
export const withItems = (deck: CanvasDeck, changed: DeckItem[]): CanvasDeck => {
  const byId = new Map(changed.map((i) => [i.id, i]));
  return { ...deck, items: deck.items.map((i) => byId.get(i.id) ?? i) };
};
