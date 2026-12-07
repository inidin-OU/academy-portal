// The slide assistant's actions as pure operations on the deck: texts, tables, new slides and made
// pictures put onto a slide of the path. The editor applies each result as one step of Undo.
import {
  richText,
  type CanvasDeck,
  type DeckFrame,
  type DeckItem,
  type RichNode,
  type SlideAiMark,
  type SlideAssistantAction,
} from "@academy/contracts";
import {
  PASTEL_INK,
  bulletsDoc,
  framesOf,
  headingDoc,
  layoutItems,
  layoutRole,
  membersOf,
  newId,
  type LayoutLabels,
} from "@/lib/deck";
import type { MadeImage } from "../deck-assistant";
import { docFromPlain } from "../rich-editor";
import { round } from "./deck-ops";

/** What an action needs from the editor: the placeholder texts, a new empty slide, and the name of an untitled slide. */
export interface AssistantContext {
  labels: LayoutLabels;
  newSlide: (base: CanvasDeck) => DeckFrame;
  untitled: (n: number) => string;
}

/** A text box on a slide: in the layout's placeholder for it if that still says only the placeholder text, else below what is on the slide. */
export const putText = (
  base: CanvasDeck,
  f: DeckFrame,
  doc: RichNode,
  placeholder: string,
  heading: boolean,
): CanvasDeck => {
  const master = base.design && f.role ? base.design[f.role] : undefined;
  const own = membersOf(base, f.id);
  const ph = own.find((i) => i.type === "text" && richText(i.doc ?? docFromPlain(i.text)).trim() === placeholder);
  if (ph)
    return {
      ...base,
      items: base.items.map((i) =>
        i.id === ph.id && i.type === "text" ? { ...i, doc, text: richText(doc).slice(0, 10_000) } : i,
      ),
    };
  const bottom = Math.max(
    f.y + (heading ? f.h * 0.05 : f.h * 0.25),
    ...own.filter((i) => i.type !== "frame").map((i) => i.y + i.h),
  );
  let y = bottom + f.h * 0.03;
  if (y > f.y + f.h * 0.8) y = f.y + f.h * (heading ? 0.07 : 0.3);
  const h = Math.max(f.h * 0.15, f.y + f.h * 0.93 - y);
  const item: DeckItem = {
    id: newId(),
    type: "text",
    x: round(f.x + f.w * 0.07),
    y: round(y),
    w: round(f.w * 0.86),
    h: round(heading ? Math.min(h, f.h * 0.18) : h),
    rotation: 0,
    parent: f.id,
    text: richText(doc).slice(0, 10_000),
    doc,
    fontSize: round(heading ? f.h / 16 : f.h / 24),
    color: master
      ? heading
        ? master.heading
        : master.text
      : heading
        ? (PASTEL_INK[f.fill ?? "#ffffff"] ?? "#0f172a")
        : "#0f172a",
    align: "left",
  };
  return { ...base, items: [...base.items, item] };
};

/** A table on a slide: in the layout's text placeholder (`placeholder`) if that is still empty, else below what is on the slide. */
export const putTable = (base: CanvasDeck, f: DeckFrame, rows: string[][], placeholder: string): CanvasDeck => {
  const own = membersOf(base, f.id);
  const ph = own.find((i) => i.type === "text" && richText(i.doc ?? docFromPlain(i.text)).trim() === placeholder);
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const cells = rows.map((r) => Array.from({ length: cols }, (_, c) => r[c] ?? ""));
  const master = base.design && f.role ? base.design[f.role] : undefined;
  const look = {
    type: "table" as const,
    rows: cells,
    header: rows.length > 1,
    stripes: true,
    fontSize: round(f.h / 30),
    color: master?.text ?? "#0f172a",
    accent: base.design?.accent ?? "#0ea5e9",
    rotation: 0,
    parent: f.id,
  };
  if (ph) {
    const item: DeckItem = {
      ...look,
      id: newId(),
      x: ph.x,
      y: ph.y,
      w: ph.w,
      h: round(Math.min(ph.h, (f.h / 13) * cells.length)),
      appear: ph.appear,
      effect: ph.effect,
    };
    return { ...base, items: base.items.map((i) => (i.id === ph.id ? item : i)) };
  }
  const bottom = Math.max(f.y + f.h * 0.25, ...own.filter((i) => i.type !== "frame").map((i) => i.y + i.h));
  let y = bottom + f.h * 0.03;
  if (y > f.y + f.h * 0.75) y = f.y + f.h * 0.3;
  const h = Math.min(f.y + f.h * 0.93 - y, (f.h / 13) * cells.length);
  const item: DeckItem = {
    ...look,
    id: newId(),
    x: round(f.x + f.w * 0.07),
    y: round(y),
    w: round(f.w * 0.86),
    h: round(Math.max(f.h * 0.15, h)),
  };
  return { ...base, items: [...base.items, item] };
};

export const bodyDoc = (a: SlideAssistantAction): RichNode | null => {
  const content: RichNode[] = [
    ...(a.bullets.length ? (bulletsDoc(a.bullets).content ?? []) : []),
    ...(a.paragraph ? (docFromPlain(a.paragraph).content ?? []) : []),
  ];
  return content.length ? { type: "doc", content } : null;
};

/** Marks a slide as made or changed by AI; a made slide stays "made". */
export const markAi = (base: CanvasDeck, id: string, mark: SlideAiMark): CanvasDeck => ({
  ...base,
  items: base.items.map((i) => (i.id === id && i.type === "frame" ? { ...i, ai: i.ai === "made" ? "made" : mark } : i)),
});

/** add_text: the heading and the body onto slide `f`. */
function addText(next: CanvasDeck, f: DeckFrame, a: SlideAssistantAction, labels: LayoutLabels): CanvasDeck {
  if (a.heading) next = putText(next, f, headingDoc(a.heading), labels.title, true);
  const body = bodyDoc(a);
  if (body) next = putText(next, f, body, labels.text, false);
  return next;
}

/** add_slide: a new slide titled with the heading, its body in the text placeholder, after slide `a.slide` (null: at the end). */
function addSlide(next: CanvasDeck, a: SlideAssistantAction, c: AssistantContext) {
  const { labels } = c;
  const layout = a.bullets.length || a.paragraph ? "titleContent" : "titleOnly";
  const f: DeckFrame = {
    ...c.newSlide(next),
    title: (a.heading ?? "").slice(0, 200) || c.untitled(framesOf(next).length + 1),
    ai: "made",
    ...(next.design ? { fill: null, role: layoutRole(layout) } : {}),
  };
  const boxes = layoutItems(f, layout, { ...labels, title: a.heading ?? labels.title }, next.design);
  const body = bodyDoc(a);
  const items = boxes.map((i) =>
    i.type === "text" && body && richText(i.doc ?? docFromPlain(i.text)).trim() === labels.text
      ? { ...i, doc: body, text: richText(body).slice(0, 10_000) }
      : i,
  );
  const after = a.slide === null ? next.path.length : Math.min(next.path.length, Math.max(0, a.slide));
  return {
    deck: {
      ...next,
      items: [f, ...next.items, ...items],
      path: [...next.path.slice(0, after), f.id, ...next.path.slice(after)],
    },
    shown: f,
  };
}

/** place_image: the made picture into the slide's picture placeholder, or beside the text. */
function placeImage(next: CanvasDeck, f: DeckFrame, made: MadeImage): CanvasDeck {
  const slot = membersOf(next, f.id).find((i) => i.type === "slot" && i.accept === "image");
  if (slot) {
    const { x, y, w, h, rotation, parent, link, appear, disappear, effect } = slot;
    const item = {
      id: newId(),
      type: "image",
      image: made.image,
      cover: true,
      x,
      y,
      w,
      h,
      rotation,
      parent,
      link,
      appear,
      disappear,
      effect,
    } as DeckItem;
    return { ...next, items: next.items.map((i) => (i.id === slot.id ? item : i)) };
  }
  // Generated pictures are 16:9; beside the text on the right half, or in the middle of an empty slide.
  const bare = membersOf(next, f.id).every((i) => i.type === "frame");
  const w = f.w * (bare ? 0.7 : 0.41);
  const item: DeckItem = {
    id: newId(),
    type: "image",
    image: made.image,
    x: round(f.x + (bare ? (f.w - w) / 2 : f.w * 0.52)),
    y: round(f.y + (bare ? (f.h - (w * 9) / 16) / 2 : f.h * 0.28)),
    w: round(w),
    h: round((w * 9) / 16),
    rotation: 0,
    parent: f.id,
  };
  return { ...next, items: [...next.items, item] };
}

/** One action of the assistant on `base`: the new deck and the slide to show, or null when it cannot be done. */
export function applyAssistantTo(
  base: CanvasDeck,
  a: SlideAssistantAction,
  images: MadeImage[],
  c: AssistantContext,
): { deck: CanvasDeck; shown: DeckFrame } | null {
  const frames = framesOf(base);
  const slideAt = (n: number | null) => (n ? frames.find((f) => f.id === base.path[n - 1]) : undefined);
  if (a.type === "add_slide") return addSlide(base, a, c);
  let next: CanvasDeck;
  let shown: DeckFrame | undefined;
  if (a.type === "add_text") {
    shown = slideAt(a.slide);
    if (!shown) return null;
    next = addText(base, shown, a, c.labels);
  } else if (a.type === "add_table") {
    shown = slideAt(a.slide);
    if (!shown || !a.table.length) return null;
    if (a.heading) next = putText(base, shown, headingDoc(a.heading), c.labels.title, true);
    else next = base;
    next = putTable(next, shown, a.table, c.labels.text);
  } else if (a.type === "place_image") {
    shown = slideAt(a.slide);
    const made = images.find((i) => i.id === a.image);
    if (!shown || !made) return null;
    next = placeImage(base, shown, made);
  } else return null;
  return { deck: markAi(next, shown.id, "edited"), shown };
}
