// Pure operations of the deck editor: new items and slides, where they go, and arranging, deleting and
// copying what is on the canvas. Each takes a deck (or an item) and returns a new one; nothing else changes.
import {
  applyDesign,
  richText,
  type CanvasDeck,
  type DeckFrame,
  type DeckItem,
  type RichNode,
  type SlideDesign,
} from "@academy/contracts";
import {
  PASTELS,
  PASTEL_INK,
  frameAt,
  framesOf,
  layoutItems,
  layoutRole,
  linesOf,
  membersOf,
  moveGroup,
  newId,
  presenterPlace,
  reparent,
  rotateGroup,
  scaleGroup,
  slideOf,
  toWorld,
  withItems,
  type Camera,
  type Layout,
  type LayoutLabels,
} from "@/lib/deck";

export const clampSize = (n: number) => Math.max(1, Math.min(1_000_000, n));
export const round = (n: number) => Math.round(n * 10) / 10;

type Size = { w: number; h: number };
type Point = { x: number; y: number };
/** The middle of the view in the world, and how far the view reaches there. */
export type Centre = { x: number; y: number; span: number };
type Table = Extract<DeckItem, { type: "table" }>;

/** `members`: for a frame, what moves, resizes and turns with it (as it was when the drag began). */
export type Drag =
  | {
      mode: "move";
      id: string;
      from: { x: number; y: number };
      orig: DeckItem;
      members: DeckItem[];
      before: CanvasDeck;
    }
  | {
      mode: "resize";
      id: string;
      from: { x: number; y: number };
      orig: DeckItem;
      members: DeckItem[];
      before: CanvasDeck;
    }
  | { mode: "rotate"; id: string; orig: DeckItem; members: DeckItem[]; before: CanvasDeck }
  | { mode: "pan"; from: { x: number; y: number }; orig: Camera }
  | { mode: "draw"; from: { x: number; y: number } };

export const centreOf = (camera: Camera | null, size: Size): Centre =>
  camera
    ? { x: camera.x, y: camera.y, span: Math.min(size.w, size.h || size.w) / camera.scale }
    : { x: 0, y: 0, span: 1000 };

/** The view zoomed by `factor` around the point `at` of the view (which stays where it is). */
export function zoomAround(base: Camera, size: Size, factor: number, at: Point): Camera {
  const scale = Math.max(0.0005, Math.min(50, base.scale * factor));
  const world = toWorld(base, size, at.x, at.y);
  return { x: world.x - (at.x - size.w / 2) / scale, y: world.y - (at.y - size.h / 2) / scale, scale, rotation: 0 };
}

/** A new empty slide beside the last one of the path (or where the view is), in the chosen colour. */
export function slideFrame(base: CanvasDeck, c: Centre, fill: string, untitled: (n: number) => string): DeckFrame {
  const frames = framesOf(base);
  const last = frames.find((f) => f.id === base.path.at(-1)) ?? frames.at(-1);
  const w = last && last.shape === "rect" ? last.w : round(c.span * 0.8);
  const h = last && last.shape === "rect" ? last.h : round((w * 9) / 16);
  const at = last
    ? { x: round(last.x + last.w + w * 0.125), y: round(last.y + (last.h - h) / 2) }
    : { x: round(c.x - w / 2), y: round(c.y - h / 2) };
  return {
    id: newId(),
    type: "frame",
    ...at,
    w,
    h,
    rotation: 0,
    title: untitled(frames.length + 1),
    notes: "",
    fill,
    shape: "rect",
  };
}

/**
 * Adds an item and gives it to the slide it lands on (new frames go to the bottom, so they don't
 * cover anything). Content that lands on no slide gets a new slide of its own (from `newSlide`), on
 * the path: on the bare canvas it would be in no presentation. `opened` is that slide, to open.
 */
export function insertItem(
  item: DeckItem,
  base: CanvasDeck,
  bottom: boolean,
  newSlide: (base: CanvasDeck) => DeckFrame,
): { deck: CanvasDeck; opened?: DeckFrame } {
  const next: CanvasDeck = { ...base, items: bottom ? [item, ...base.items] : [...base.items, item] };
  const owner = frameAt(next, item);
  if (owner) return { deck: reparent(next, item.id, owner.id) };
  if (item.type === "frame" || (item.type === "shape" && (item.from || item.to))) return { deck: next };
  const f = newSlide(base);
  // Pictures, films and boards fill most of their slide; texts and shapes keep their size unless too large for it.
  const fit = Math.min((f.w * 0.7) / item.w, (f.h * 0.7) / item.h);
  const k = item.type === "image" || item.type === "media" || item.type === "board" ? fit : Math.min(1, fit);
  const [w, h] = [item.w * k, item.h * k];
  const moved = {
    ...item,
    x: round(f.x + (f.w - w) / 2),
    y: round(f.y + (f.h - h) / 2),
    w: round(w),
    h: round(h),
    parent: f.id,
    ...(item.type === "text" || item.type === "table" ? { fontSize: Math.max(4, round(item.fontSize * k)) } : {}),
  } as DeckItem;
  return { deck: { ...base, items: [f, ...base.items, moved], path: [...base.path, f.id] }, opened: f };
}

export const updateItem = (deck: CanvasDeck, id: string, patch: Partial<DeckItem>): CanvasDeck => ({
  ...deck,
  items: deck.items.map((i) => (i.id === id ? ({ ...i, ...patch } as DeckItem) : i)),
});

/** Typing in a cell of the table being edited (a row shorter than the cell's column grows to it). */
export const withCell = (deck: CanvasDeck, id: string, row: number, col: number, text: string) => ({
  ...deck,
  items: deck.items.map((i) => {
    if (i.id !== id || i.type !== "table") return i;
    const rows = i.rows.map((r, k) =>
      k === row ? Array.from({ length: Math.max(r.length, col + 1) }, (_, c) => (c === col ? text : (r[c] ?? ""))) : r,
    );
    return { ...i, rows };
  }),
});

export const withText = (deck: CanvasDeck, id: string, doc: RichNode) => ({
  ...deck,
  items: deck.items.map((i) =>
    i.id === id && i.type === "text" ? { ...i, doc, text: richText(doc).slice(0, 10_000) } : i,
  ),
});

/** A new slide of `layout` (from the empty slide `blank`) with its placeholders, onto the path. */
export function withLayoutSlide(deck: CanvasDeck, blank: DeckFrame, layout: Layout, labels: LayoutLabels) {
  const f: DeckFrame = deck.design ? { ...blank, fill: null, role: layoutRole(layout) } : blank;
  const boxes = layoutItems(f, layout, labels, deck.design);
  // Behind everything else, so it never covers what is there; its content goes on top.
  return { deck: { ...deck, items: [f, ...deck.items, ...boxes], path: [...deck.path, f.id] }, frame: f };
}

/** The deck without a design: the slides are drawn as before, text in the usual ink. */
export function withoutDesign(base: CanvasDeck): CanvasDeck {
  const old = base.design;
  const roles = new Map(base.items.flatMap((i) => (i.type === "frame" && i.role ? [[i.id, i.role] as const] : [])));
  const items = base.items.map((i) => {
    if (i.type === "frame") return i.role ? { ...i, role: undefined, fill: i.fill ?? PASTELS[0] } : i;
    const role = i.parent ? roles.get(i.parent) : undefined;
    if (!old || !role || i.type !== "text") return i;
    return {
      ...i,
      color: i.color === old[role].heading ? PASTEL_INK[PASTELS[0]]! : i.color === old[role].text ? "#0f172a" : i.color,
    };
  });
  return { ...base, design: undefined, items };
}

/** The deck under a design: slides of the path without a role become the title slide (the first) and content slides. */
export function withDesign(base: CanvasDeck, design: SlideDesign): CanvasDeck {
  const first = base.path[0];
  const roled: CanvasDeck = {
    ...base,
    items: base.items.map((i) =>
      i.type === "frame" && !i.role && i.shape === "rect" && base.path.includes(i.id)
        ? { ...i, role: i.id === first ? "title" : "content" }
        : i,
    ),
  };
  return applyDesign(roled, design);
}

/** A new frame, text box or shape in the middle of the view. */
export function newItem(
  kind: "frame" | "text" | "rect" | "ellipse" | "line",
  c: Centre,
  look: { fill: string; frameTitle: string; text: string },
): DeckItem {
  const w = c.span * (kind === "frame" ? 0.8 : 0.5);
  const h = kind === "frame" ? (w * 9) / 16 : kind === "text" ? w * 0.3 : kind === "line" ? w * 0.4 : w * 0.6;
  const base = { id: newId(), x: round(c.x - w / 2), y: round(c.y - h / 2), w: round(w), h: round(h), rotation: 0 };
  return kind === "frame"
    ? { ...base, type: "frame", title: look.frameTitle, notes: "", fill: look.fill, shape: "rect" }
    : kind === "text"
      ? { ...base, type: "text", text: look.text, fontSize: round(h / 3), color: "#0f172a", align: "left" }
      : {
          ...base,
          type: "shape",
          shape: kind,
          fill: kind === "line" ? null : "#e0f2fe",
          stroke: "#38bdf8",
          flip: false,
        };
}

/** A new table of three columns under a heading row, in the middle of the view. */
export function newTable(c: Centre, column: (n: number) => string): DeckItem {
  const w = c.span * 0.6;
  const h = w * 0.45;
  return {
    id: newId(),
    type: "table",
    x: round(c.x - w / 2),
    y: round(c.y - h / 2),
    w: round(w),
    h: round(h),
    rotation: 0,
    rows: [[1, 2, 3].map((n) => column(n)), ["", "", ""], ["", "", ""], ["", "", ""]],
    header: true,
    stripes: true,
    fontSize: round(w / 32),
    color: "#0f172a",
    accent: "#0ea5e9",
  };
}

/** Gives these slides a place for the presenter, where they have none yet. */
export const withPresenterPlaces = (base: CanvasDeck, frameIds: string[]): CanvasDeck => {
  const placed = new Set(base.items.flatMap((i) => (i.type === "avatar" && i.parent ? [i.parent] : [])));
  const places = framesOf(base)
    .filter((f) => frameIds.includes(f.id) && !placed.has(f.id))
    .map(presenterPlace);
  return places.length ? { ...base, items: [...base.items, ...places] } : base;
};

/** A slide's title, or "untitled" with its number. */
export const titleOf = (frames: DeckFrame[], id: string, untitled: (n: number) => string) => {
  const f = frames.find((x) => x.id === id);
  return f?.title || untitled(frames.indexOf(f!) + 1);
};

/** The slide shown in the editor: the open one, or that of the selection. */
export const shownSlideId = (deck: CanvasDeck, focus: string | null, sel: DeckItem | null) =>
  focus ?? (sel ? slideOf(deck, sel).id : null);

/** The table with `rows` × `cols` cells, keeping what fits. */
export const tableSized = (item: Table, rows: number, cols: number): Partial<DeckItem> => ({
  rows: Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => item.rows[r]?.[c] ?? "")),
  widths: item.widths?.length === cols ? item.widths : undefined,
});

/** Where a new item goes when it has no place of its own: the middle of the view, at a share of its width. */
export const placedBox = (c: Centre, share: number, ratio: number, at?: Point) => {
  const w = c.span * share;
  const p = at ?? c;
  return {
    id: newId(),
    x: round(p.x - w / 2),
    y: round(p.y - (w * ratio) / 2),
    w: round(w),
    h: round(w * ratio),
    rotation: 0,
  };
};

/** Puts a new item in place of a placeholder: same place, slide and clicks. Null without that placeholder. */
export function fillSlot(now: CanvasDeck, slotId: string, make: (box: Omit<DeckItem, "type">) => DeckItem) {
  const slot = now.items.find((i) => i.id === slotId);
  if (!slot) return null;
  const { x, y, w, h, rotation, parent, link, appear, disappear, effect } = slot;
  const item = make({ id: newId(), x, y, w, h, rotation, parent, link, appear, disappear, effect } as Omit<
    DeckItem,
    "type"
  >);
  return { deck: { ...now, items: now.items.map((i) => (i.id === slotId ? item : i)) }, item };
}

/** Deletes `sel`; a slide goes with its content, its connectors, and links to it. `gone`: the ids deleted. */
export function removeItem(deck: CanvasDeck, sel: DeckItem) {
  const gone = new Set([sel.id, ...(sel.type === "frame" ? membersOf(deck, sel.id).map((i) => i.id) : [])]);
  const items = deck.items
    .filter(
      (i) => !gone.has(i.id) && !(i.type === "shape" && ((i.from && gone.has(i.from)) || (i.to && gone.has(i.to)))),
    )
    .map((i) => (i.link && gone.has(i.link) ? { ...i, link: undefined } : i));
  return { deck: { ...deck, items, path: deck.path.filter((id) => !gone.has(id)) }, gone };
}

/** Copies `sel`; a slide is copied with its content (which belongs to the copy), next to the original, and added to the path. */
export function duplicateItem(deck: CanvasDeck, sel: DeckItem): { deck: CanvasDeck; copy: string } {
  if (sel.type === "frame") {
    const dx = round(sel.w * 1.1);
    const group = [sel, ...membersOf(deck, sel.id)];
    const ids = new Map(group.map((i) => [i.id, newId()]));
    const copies = group.map(
      (i) =>
        ({
          ...i,
          id: ids.get(i.id)!,
          x: round(i.x + dx),
          parent: i.parent && ids.has(i.parent) ? ids.get(i.parent) : i.id === sel.id ? undefined : i.parent,
        }) as DeckItem,
    );
    return {
      deck: { ...deck, items: [...deck.items, ...copies], path: [...deck.path, copies[0]!.id] },
      copy: copies[0]!.id,
    };
  }
  const copy = { ...sel, id: newId(), x: round(sel.x + sel.w * 0.05), y: round(sel.y + sel.h * 0.05) } as DeckItem;
  const at = deck.items.indexOf(sel) + 1;
  return { deck: { ...deck, items: [...deck.items.slice(0, at), copy, ...deck.items.slice(at)] }, copy: copy.id };
}

/** Turns an item; a slide turns with its content. */
export const rotated = (deck: CanvasDeck, item: DeckItem, rotation: number): CanvasDeck =>
  item.type === "frame"
    ? withItems(deck, rotateGroup(item, membersOf(deck, item.id), rotation))
    : updateItem(deck, item.id, { rotation });

/** Moves an item by (dx, dy); a slide moves with its content. */
export const nudged = (deck: CanvasDeck, item: DeckItem, dx: number, dy: number): CanvasDeck =>
  withItems(deck, moveGroup([item, ...(item.type === "frame" ? membersOf(deck, item.id) : [])], dx, dy));

/** `sel` one step up or down in the drawing order; null where it cannot go. */
export function layered(deck: CanvasDeck, sel: DeckItem, by: 1 | -1): CanvasDeck | null {
  const i = deck.items.indexOf(sel);
  const j = i + by;
  if (j < 0 || j >= deck.items.length) return null;
  // Content stays above its own slide.
  if (by === -1 && sel.parent === deck.items[j]!.id) return null;
  const items = [...deck.items];
  [items[i], items[j]] = [items[j]!, items[i]!];
  return { ...deck, items };
}

/** Step `i` of the path moved one up or down; null at the ends. */
export function pathMoved(deck: CanvasDeck, i: number, by: -1 | 1): CanvasDeck | null {
  const j = i + by;
  if (j < 0 || j >= deck.path.length) return null;
  const path = [...deck.path];
  [path[i], path[j]] = [path[j]!, path[i]!];
  return { ...deck, path };
}

/**
 * What a press on an item takes. With no slide open: the whole slide it lies on (or the item, on
 * none). With a slide open: the item on it (a frame inside it as a whole), null for the slide's own
 * surface, "outside" for anything not on it.
 */
export function pick(deck: CanvasDeck, focus: string | null, item: DeckItem): DeckItem | null | "outside" {
  if (!focus) return slideOf(deck, item);
  if (item.id === focus) return null;
  const byId = new Map(deck.items.map((i) => [i.id, i]));
  let at: DeckItem | undefined = item;
  while (at && at.parent !== focus) at = at.parent ? byId.get(at.parent) : undefined;
  return at ?? "outside";
}

/** The items a move, resize or turn makes of the item being dragged (and its slide's content), the pointer at `world`. */
export function dragged(d: Extract<Drag, { orig: DeckItem }>, world: Point, shiftKey: boolean): DeckItem[] {
  if (d.mode === "move") return moveGroup([d.orig, ...d.members], world.x - d.from.x, world.y - d.from.y);
  if (d.mode === "resize") {
    const w = clampSize(d.orig.w + world.x - d.from.x);
    // Pictures, boards and round frames keep their proportions.
    const keep =
      (d.orig.type === "image" && !d.orig.cover) ||
      d.orig.type === "board" ||
      (d.orig.type === "frame" && d.orig.shape === "circle");
    const h = keep ? (w * d.orig.h) / d.orig.w : clampSize(d.orig.h + world.y - d.from.y);
    return d.orig.type === "frame" ? scaleGroup(d.orig, d.members, w, h) : [{ ...d.orig, w: round(w), h: round(h) }];
  }
  const cx = d.orig.x + d.orig.w / 2;
  const cy = d.orig.y + d.orig.h / 2;
  let deg = (Math.atan2(world.y - cy, world.x - cx) * 180) / Math.PI + 90;
  if (!shiftKey) deg = Math.round(deg / 5) * 5;
  if (deg > 180) deg -= 360;
  return d.orig.type === "frame" ? rotateGroup(d.orig, d.members, deg) : [{ ...d.orig, rotation: deg }];
}

/** After a drag: a moved item now belongs to the slide it lies on (or to none). */
export function dropped(next: CanvasDeck, d: Drag): CanvasDeck {
  if (d.mode !== "move") return next;
  const moved = next.items.find((i) => i.id === d.id);
  const owner = moved && frameAt(next, moved);
  return moved && owner?.id !== moved.parent ? reparent(next, moved.id, owner?.id) : next;
}

/** The clicks of a slide, in order: what appears (by lines too) and disappears at each. */
export function clickSteps(items: DeckItem[], target: DeckItem | null) {
  if (target?.type !== "frame") return [];
  return items
    .filter((i) => i.parent === target.id && (i.appear || i.disappear || linesOf(i)))
    .flatMap((i) => {
      const l = linesOf(i);
      return [
        ...(l
          ? [{ click: l.from, last: l.from + l.count - 1, item: i, appears: true }]
          : i.appear
            ? [{ click: i.appear, last: i.appear, item: i, appears: true }]
            : []),
        ...(i.disappear ? [{ click: i.disappear, last: i.disappear, item: i, appears: false }] : []),
      ];
    })
    .sort((a, b) => a.click - b.click);
}
