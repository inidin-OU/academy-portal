/**
 * Canvas presentation decks: templates and slide layouts for new decks, the presenter's place and the lines
 * between frames. The camera, clicks and slide groups are parts in `./deck/`, re-exported here.
 */

import {
  placeUnder,
  richText,
  type CanvasDeck,
  type DeckFrame,
  type DeckItem,
  type RichNode,
  type SlideDesign,
  type SlideRole,
} from "@academy/contracts";
import { centreOf, framesOf, isConnector } from "./deck/common";

export { framesOf } from "./deck/common";
export { bounds, fit, toWorld, worldTransform } from "./deck/camera";
export type { Camera } from "./deck/camera";
export { clicksOf, lastClickOf, linesOf, shownAt, slideOf, tableLines } from "./deck/clicks";
export { adopt, frameAt, membersOf, moveGroup, reparent, rotateGroup, scaleGroup, withItems } from "./deck/members";

/** A short random id for a new deck item. */
export const newId = () => Math.random().toString(36).slice(2, 10);

/** A place as x, y, width and height: on the canvas for a frame, as shares of the frame for a box in it. */
type Area = readonly [x: number, y: number, w: number, h: number];

const frame = (id: string, [x, y, w, h]: Area, title: string, extra: Partial<DeckFrame> = {}): DeckFrame => ({
  id,
  type: "frame",
  x,
  y,
  w,
  h,
  rotation: 0,
  title,
  notes: "",
  fill: null,
  shape: "rect",
  ...extra,
});

const words = (text: string): RichNode[] => (text ? [{ type: "text", text }] : []);
/** A rich-text document holding one level-1 heading. */
export const headingDoc = (text: string, align: "left" | "center" = "left"): RichNode => ({
  type: "doc",
  content: [{ type: "heading", attrs: { level: 1, textAlign: align }, content: words(text) }],
});
/** A rich-text document holding a bullet list, one item per line. */
export const bulletsDoc = (lines: string[]): RichNode => ({
  type: "doc",
  content: [
    {
      type: "bulletList",
      content: lines.map((l) => ({ type: "listItem", content: [{ type: "paragraph", content: words(l) }] })),
    },
  ],
});

/** A box at a place inside a frame, given as fractions of the frame; it belongs to the frame. */
const place = (f: DeckFrame, [fx, fy, fw, fh]: Area) => ({
  id: newId(),
  x: Math.round(f.x + f.w * fx),
  y: Math.round(f.y + f.h * fy),
  w: Math.round(f.w * fw),
  h: Math.round(f.h * fh),
  rotation: f.rotation,
  parent: f.id,
});
const box = (f: DeckFrame, at: Area, doc: RichNode, fontSize: number, color = "#0f172a"): DeckItem => ({
  ...place(f, at),
  type: "text",
  text: richText(doc),
  doc,
  fontSize: Math.round(fontSize),
  color,
  align: "left",
});
const slotAt = (f: DeckFrame, at: Area, accept: "image" | "media"): DeckItem => ({
  ...place(f, at),
  type: "slot",
  accept,
});

const heading = (f: DeckFrame, text: string): DeckItem =>
  box(f, [0.08, 0.32, 0.84, 0.36], headingDoc(text, "center"), f.h / 14, PASTEL_INK[f.fill ?? "#ffffff"] ?? "#0f172a");

/** The soft colours of the portal, for slides: white, sky, mint, lilac, peach, rose, lemon. */
export const PASTELS = ["#ffffff", "#e0f2fe", "#d1fae5", "#ede9fe", "#ffedd5", "#ffe4e6", "#fef9c3"] as const;
/** A darker partner of each pastel, for headings on it. */
export const PASTEL_INK: Record<string, string> = {
  "#ffffff": "#0f3b5f",
  "#e0f2fe": "#075985",
  "#d1fae5": "#065f46",
  "#ede9fe": "#5b21b6",
  "#ffedd5": "#9a3412",
  "#ffe4e6": "#9f1239",
  "#fef9c3": "#854d0e",
};

/** Slide layouts, as in PowerPoint: what text boxes and placeholders for pictures and media a new slide starts with. */
export const layouts = [
  "title",
  "titleContent",
  "section",
  "twoContent",
  "comparison",
  "titleOnly",
  "contentCaption",
  "pictureCaption",
  "picture",
  "twoPictures",
  "pictureText",
  "fullPicture",
  "media",
  "quote",
  "blank",
] as const;
/** One of the slide layouts. */
export type Layout = (typeof layouts)[number];

/** The placeholder texts a new slide's boxes start with, in the user's language. */
export interface LayoutLabels {
  title: string;
  subtitle: string;
  text: string;
  caption: string;
  quote: string;
}

/** Title slides of a design: the title layouts; every other layout is a content slide. */
export const layoutRole = (layout: Layout): SlideRole =>
  layout === "title" || layout === "section" ? "title" : "content";

/** The box makers a layout's slide is built from, bound to its frame, labels and design. */
interface LayoutParts {
  f: DeckFrame;
  labels: LayoutLabels;
  title: (at: Area, align?: "left" | "center", size?: number, isTitle?: boolean) => DeckItem;
  text: (at: Area) => DeckItem;
  plain: (at: Area, label: string, size?: number, align?: "left" | "center") => DeckItem;
  slot: (f: DeckFrame, at: Area, accept: "image" | "media") => DeckItem;
  top: () => DeckItem;
}

/**
 * The boxes a new slide of a layout starts with. Under a design (`design`), they go where its master
 * puts them, in its colours; else over the whole slide, in the ink of the slide's colour.
 */
export function layoutItems(f: DeckFrame, layout: Layout, labels: LayoutLabels, design?: SlideDesign): DeckItem[] {
  const master = design?.[layoutRole(layout)];
  const ink = master?.heading ?? PASTEL_INK[f.fill ?? "#ffffff"] ?? "#0f172a";
  const body = master?.text ?? "#0f172a";
  const centred = (align: "left" | "center") =>
    master && align === "center" && layoutRole(layout) === "title" ? master.align : align;
  /** Where a box given as shares of the whole slide goes. */
  const at = ([fx, fy, fw, fh]: Area, isTitle = false): Area => {
    if (!master) return [fx, fy, fw, fh];
    const p = placeUnder(master, { x: fx, y: fy, w: fw, h: fh }, isTitle);
    return [p.x, p.y, p.w, p.h];
  };
  const title = (s: Area, align: "left" | "center" = "left", size = f.h / 16, isTitle = false) =>
    box(f, at(s, isTitle), headingDoc(labels.title, centred(align)), size, ink);
  const text = (s: Area) => box(f, at(s), bulletsDoc([labels.text]), f.h / 24, body);
  const plain = (s: Area, label: string, size = f.h / 26, align: "left" | "center" = "left") =>
    box(
      f,
      at(s),
      { type: "doc", content: [{ type: "paragraph", attrs: { textAlign: centred(align) }, content: words(label) }] },
      size,
      body,
    );
  const slot = (f: DeckFrame, s: Area, accept: "image" | "media") => slotAt(f, at(s), accept);
  const top = () => title([0.07, 0.07, 0.86, 0.16]);
  return layoutBoxes(layout, { f, labels, title, text, plain, slot, top });
}

/** The boxes of each layout, in the order they are stacked on the slide. */
function layoutBoxes(layout: Layout, { f, labels, title, text, plain, slot, top }: LayoutParts): DeckItem[] {
  switch (layout) {
    case "title":
      return [
        title([0.1, 0.3, 0.8, 0.22], "center", f.h / 11),
        plain([0.15, 0.56, 0.7, 0.12], labels.subtitle, f.h / 24, "center"),
      ];
    case "titleContent":
      return [top(), text([0.07, 0.28, 0.86, 0.62])];
    case "section":
      return [title([0.08, 0.42, 0.84, 0.2], "left", f.h / 12), plain([0.08, 0.64, 0.84, 0.12], labels.subtitle)];
    case "twoContent":
      return [top(), text([0.07, 0.28, 0.41, 0.62]), text([0.52, 0.28, 0.41, 0.62])];
    case "comparison":
      return [
        top(),
        plain([0.07, 0.27, 0.41, 0.09], labels.caption, f.h / 22),
        text([0.07, 0.38, 0.41, 0.52]),
        plain([0.52, 0.27, 0.41, 0.09], labels.caption, f.h / 22),
        text([0.52, 0.38, 0.41, 0.52]),
      ];
    case "titleOnly":
      return [title([0.07, 0.38, 0.86, 0.24], "center")];
    case "contentCaption":
      return [
        title([0.06, 0.08, 0.32, 0.18], "left", f.h / 20),
        plain([0.06, 0.3, 0.32, 0.6], labels.caption),
        text([0.43, 0.08, 0.51, 0.82]),
      ];
    case "pictureCaption":
      return [
        title([0.06, 0.08, 0.32, 0.18], "left", f.h / 20),
        plain([0.06, 0.3, 0.32, 0.6], labels.caption),
        slot(f, [0.43, 0.08, 0.51, 0.82], "image"),
      ];
    case "picture":
      return [top(), slot(f, [0.07, 0.28, 0.86, 0.64], "image")];
    case "twoPictures":
      return [
        top(),
        slot(f, [0.07, 0.28, 0.41, 0.52], "image"),
        slot(f, [0.52, 0.28, 0.41, 0.52], "image"),
        plain([0.07, 0.82, 0.41, 0.1], labels.caption),
        plain([0.52, 0.82, 0.41, 0.1], labels.caption),
      ];
    case "pictureText":
      return [slot(f, [0, 0, 0.45, 1], "image"), title([0.5, 0.1, 0.44, 0.18]), text([0.5, 0.32, 0.44, 0.58])];
    case "fullPicture":
      return [slot(f, [0, 0, 1, 1], "image")];
    case "media":
      return [top(), slot(f, [0.15, 0.27, 0.7, 0.66], "media")];
    case "quote":
      return [
        plain([0.12, 0.25, 0.76, 0.35], labels.quote, f.h / 14, "center"),
        plain([0.12, 0.65, 0.76, 0.1], labels.caption, f.h / 28, "center"),
      ];
    case "blank":
      return [];
  }
}

/** The starting points for a new deck. */
export type Template = "mindmap" | "linear" | "blank";
/** The deck templates, in the order they are offered. */
export const templates: Template[] = ["mindmap", "linear", "blank"];

/**
 * A starting point for a new deck. Mind map: a round centre frame with four branches, visited
 * centre → branch → centre; linear: slides in a row, like reveal.js. Under a design (linear and blank
 * only, a mind map has no slides of the kind), the first slide is a title slide and the others content slides.
 */
export function templateDeck(
  template: Template,
  labels: { topic: string; branch: (n: number) => string; slide: (n: number) => string; layout: LayoutLabels },
  design?: SlideDesign,
): CanvasDeck {
  if (design && template !== "mindmap") {
    const frames = [0, 1, 2, 3].slice(0, template === "blank" ? 1 : 4).map((n) =>
      frame(newId(), [n * 1800, 0, 1600, 900], n === 0 && labels.topic ? labels.topic : labels.slide(n + 1), {
        role: n === 0 ? "title" : "content",
      }),
    );
    const boxes = frames.flatMap((f, n) =>
      layoutItems(f, n === 0 ? "title" : "titleContent", { ...labels.layout, title: f.title }, design),
    );
    return { version: 1, background: "#ffffff", design, items: [...frames, ...boxes], path: frames.map((f) => f.id) };
  }
  if (template === "blank") {
    const f = frame(newId(), [-800, -450, 1600, 900], labels.slide(1), { fill: "#ffffff" });
    return { version: 1, background: "#ffffff", items: [f], path: [f.id] };
  }
  if (template === "linear") {
    const frames = [0, 1, 2, 3].map((n) =>
      frame(newId(), [n * 1800, 0, 1600, 900], labels.slide(n + 1), { fill: n === 0 ? "#e0f2fe" : "#ffffff" }),
    );
    return {
      version: 1,
      background: "#ffffff",
      items: [...frames, ...frames.map((f) => heading(f, f.title))],
      path: frames.map((f) => f.id),
    };
  }
  const centre = frame(newId(), [-700, -700, 1400, 1400], labels.topic, { shape: "circle", fill: "#d1fae5" });
  const colours = ["#e0f2fe", "#ffedd5", "#ffe4e6", "#ede9fe"];
  const places = [
    [-2900, -1500, -8],
    [1500, -1500, 8],
    [-2900, 700, 6],
    [1500, 700, -6],
  ] as const;
  const branches = places.map(([x, y, r], n) =>
    frame(newId(), [x, y, 1400, 800], labels.branch(n + 1), { rotation: r, fill: colours[n]! }),
  );
  const lines = branches.map((b) => connector(centre.id, b.id));
  return {
    version: 1,
    background: "#ffffff",
    items: [...lines, centre, ...branches, heading(centre, labels.topic), ...branches.map((b) => heading(b, b.title))],
    path: [centre.id, ...branches.flatMap((b) => [b.id, centre.id])],
  };
}

/** The presenter's place on a slide: a square in its bottom right corner, a little in from the edges. */
export function presenterPlace(f: DeckFrame): DeckItem {
  const side = Math.round(Math.min(f.w, f.h) * 0.3);
  const gap = Math.round(Math.min(f.w, f.h) * 0.04);
  return {
    id: newId(),
    type: "avatar",
    shape: "circle",
    x: Math.round(f.x + f.w - side - gap),
    y: Math.round(f.y + f.h - side - gap),
    w: side,
    h: side,
    rotation: f.rotation,
    parent: f.id,
  };
}

/** A slide shows the presenter at most once: a second place on the same slide (moved there, say) is dropped. */
export function onePresenterPlace(deck: CanvasDeck): CanvasDeck {
  const seen = new Set<string>();
  const items = deck.items.filter((i) => {
    if (i.type !== "avatar") return true;
    const key = i.parent ?? i.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return items.length === deck.items.length ? deck : { ...deck, items };
}

/** A line from one frame to another that follows them. */
export function connector(from: string, to: string, stroke = "#99f6e4"): DeckItem {
  return {
    id: newId(),
    type: "shape",
    shape: "line",
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    rotation: 0,
    fill: null,
    stroke,
    flip: false,
    from,
    to,
  };
}

/** Where a line from a frame's middle towards `towards` leaves the frame (rectangle or circle). */
function edge(f: DeckFrame, towards: { x: number; y: number }) {
  const c = centreOf(f);
  const [dx, dy] = [towards.x - c.x, towards.y - c.y];
  const len = Math.hypot(dx, dy) || 1;
  const t =
    f.shape === "circle"
      ? Math.min(f.w, f.h) / 2 / len
      : Math.min(dx ? f.w / 2 / Math.abs(dx) : Infinity, dy ? f.h / 2 / Math.abs(dy) : Infinity);
  return { x: c.x + dx * Math.min(1, t), y: c.y + dy * Math.min(1, t) };
}

/** Works out every connector's box from the frames it joins, so lines stay attached wherever frames go. */
export function resolveConnectors(deck: CanvasDeck): CanvasDeck {
  if (!deck.items.some(isConnector)) return deck;
  const frames = new Map(framesOf(deck).map((f) => [f.id, f]));
  return {
    ...deck,
    items: deck.items.map((i) => {
      if (i.type !== "shape" || !i.from || !i.to) return i;
      const [a, b] = [frames.get(i.from), frames.get(i.to)];
      if (!a || !b) return i;
      const p = edge(a, centreOf(b));
      const q = edge(b, centreOf(a));
      return {
        ...i,
        x: Math.min(p.x, q.x),
        y: Math.min(p.y, q.y),
        w: Math.max(1, Math.abs(q.x - p.x)),
        h: Math.max(1, Math.abs(q.y - p.y)),
        rotation: 0,
        flip: (q.x - p.x) * (q.y - p.y) < 0,
      };
    }),
  };
}
