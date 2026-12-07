// The canvas's input: pointer (select, move, resize, turn, pan, pinch, draw a text box), double-click,
// dropped and pasted files and text, and the keyboard.
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import { richText, type CanvasDeck, type DeckItem } from "@academy/contracts";
import { membersOf, newId, toWorld, withItems, type Camera } from "@/lib/deck";
import { docFromPlain } from "../rich-editor";
import { dragged, dropped, pick, placedBox, round, zoomAround, type Centre, type Drag } from "./deck-ops";

type Point = { x: number; y: number };
type Box = { x: number; y: number; w: number; h: number };

export interface CanvasPointerOptions {
  deck: CanvasDeck;
  deckRef: RefObject<CanvasDeck>;
  change: (next: CanvasDeck, before?: CanvasDeck) => void;
  preview: (next: CanvasDeck) => void;
  undo: () => void;
  redo: () => void;
  camera: Camera | null;
  setCamera: (camera: Camera | null) => void;
  size: { w: number; h: number };
  view: RefObject<HTMLDivElement | null>;
  pinch: RefObject<{ distance: number; camera: Camera } | null>;
  centre: () => Centre;
  sel: DeckItem | null;
  focus: string | null;
  setSelected: (id: string | null) => void;
  open: (f: DeckItem) => void;
  close: () => void;
  editing: string | null;
  startEditing: (id: string) => void;
  finishEditing: () => void;
  /** "text": the next drag on the canvas draws a text box. */
  placing: "text" | null;
  setPlacing: (placing: "text" | null) => void;
  insert: (item: DeckItem) => CanvasDeck;
  duplicate: () => void;
  remove: () => void;
  nudge: (item: DeckItem, dx: number, dy: number) => void;
  addImage: (file: File | undefined, at?: Point, slot?: string | null) => Promise<void>;
  addMedia: (file: File | undefined, slot?: string | null) => Promise<void>;
  chooseFor: (slotId: string, accept: "image" | "media") => void;
  setEditBoard: (board: { ref: string; item: string }) => void;
}

/** What the functions below use: the options and the hook's own state. */
type P = CanvasPointerOptions & {
  draft: Box | null;
  setDraft: (draft: Box | null) => void;
  lastPointer: RefObject<Point | null>;
  drag: RefObject<Drag | null>;
  pointers: RefObject<Map<number, Point>>;
};

// ── Pointer: select, move, resize, turn, pan, pinch ──
const local = (p: P, e: PointerEvent) => {
  const rect = p.view.current!.getBoundingClientRect();
  return { x: e.clientX - rect.left, y: e.clientY - rect.top };
};

function pointerDown(p: P, e: PointerEvent<HTMLDivElement>) {
  const { camera, sel, deck } = p;
  if (!camera) return;
  // Clicks inside the text being edited belong to the text editor.
  if ((e.target as HTMLElement).closest("[data-editing]")) return;
  if (p.editing) p.finishEditing();
  p.view.current?.focus();
  const at = local(p, e);
  p.pointers.current.set(e.pointerId, at);
  (e.target as Element).setPointerCapture?.(e.pointerId);
  if (p.pointers.current.size === 2) {
    const [a, b] = [...p.pointers.current.values()];
    p.pinch.current = { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y), camera };
    p.drag.current = null;
    return;
  }
  const target = e.target as HTMLElement;
  const handle = target.closest<HTMLElement>("[data-handle]")?.dataset.handle;
  const id = target.closest<HTMLElement>("[data-item]")?.dataset.item;
  const world = toWorld(camera, p.size, at.x, at.y);
  if (p.placing === "text") {
    p.drag.current = { mode: "draw", from: world };
    p.setDraft({ x: world.x, y: world.y, w: 0, h: 0 });
    return;
  }
  if (handle && sel) {
    const members = sel.type === "frame" ? membersOf(deck, sel.id) : [];
    p.drag.current =
      handle === "rotate"
        ? { mode: "rotate", id: sel.id, orig: sel, members, before: deck }
        : { mode: "resize", id: sel.id, from: world, orig: sel, members, before: deck };
  } else if (id) {
    pressItem(p, id, world, { at, camera });
  } else {
    if (p.focus) {
      p.close();
      return;
    }
    p.setSelected(null);
    p.drag.current = { mode: "pan", from: at, orig: camera };
  }
}

/** A press on item `id` at `world`: takes what `pick` says and starts moving it (or the view). */
function pressItem(p: P, id: string, world: Point, view: { at: Point; camera: Camera }) {
  const { deck } = p;
  const hit = deck.items.find((i) => i.id === id)!;
  const target = pick(deck, p.focus, hit);
  if (target === null) {
    // The open slide's own surface: moves the view.
    p.setSelected(null);
    p.drag.current = { mode: "pan", from: view.at, orig: view.camera };
    return;
  }
  if (p.focus && target === "outside") {
    p.close();
    return;
  }
  const item = target === "outside" ? hit : target;
  p.setSelected(item.id);
  p.drag.current = {
    mode: "move",
    id: item.id,
    from: world,
    orig: item,
    members: item.type === "frame" ? membersOf(deck, item.id) : [],
    before: deck,
  };
}

function pointerMove(p: P, e: PointerEvent<HTMLDivElement>) {
  const { camera, size } = p;
  if (!camera || !p.pointers.current.has(e.pointerId)) return;
  const at = local(p, e);
  p.pointers.current.set(e.pointerId, at);
  if (p.pinch.current && p.pointers.current.size === 2) {
    const [a, b] = [...p.pointers.current.values()];
    const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
    const factor = d / p.pinch.current.distance;
    const mid = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
    p.setCamera(zoomAround(p.pinch.current.camera, size, factor, mid));
    return;
  }
  p.lastPointer.current = toWorld(camera, size, at.x, at.y);
  const d = p.drag.current;
  if (!d) return;
  if (d.mode === "draw") {
    const w = p.lastPointer.current;
    p.setDraft({
      x: Math.min(d.from.x, w.x),
      y: Math.min(d.from.y, w.y),
      w: Math.abs(w.x - d.from.x),
      h: Math.abs(w.y - d.from.y),
    });
    return;
  }
  if (d.mode === "pan") {
    p.setCamera({
      ...d.orig,
      x: d.orig.x - (at.x - d.from.x) / d.orig.scale,
      y: d.orig.y - (at.y - d.from.y) / d.orig.scale,
    });
    return;
  }
  const world = toWorld(camera, size, at.x, at.y);
  p.preview(withItems(p.deckRef.current, dragged(d, world, e.shiftKey)));
}

function pointerUp(p: P, e: PointerEvent<HTMLDivElement>) {
  p.pointers.current.delete(e.pointerId);
  if (p.pointers.current.size < 2) p.pinch.current = null;
  const d = p.drag.current;
  p.drag.current = null;
  if (d?.mode === "draw") return drawn(p);
  if (!d || d.mode === "pan" || p.deckRef.current === d.before) return;
  // Dropped somewhere else: it now belongs to the slide it lies on (or to none).
  p.change(dropped(p.deckRef.current, d), d.before);
}

/** The end of drawing a text box: the box, edited at once. */
function drawn(p: P) {
  const { camera, draft } = p;
  p.setDraft(null);
  p.setPlacing(null);
  if (!camera || !draft) return;
  // A click instead of a drag makes a box of a useful size.
  const w = draft.w * camera.scale < 20 ? 360 / camera.scale : draft.w;
  const h = draft.h * camera.scale < 20 ? 90 / camera.scale : draft.h;
  const doc = docFromPlain("");
  const item: DeckItem = {
    id: newId(),
    type: "text",
    x: round(draft.x),
    y: round(draft.y),
    w: round(w),
    h: round(h),
    rotation: 0,
    text: "",
    doc,
    fontSize: round(28 / camera.scale),
    color: "#0f172a",
    align: "left",
  };
  p.change(p.insert(item));
  p.startEditing(item.id);
}

/** Double-click: open a slide; on an open one edit a text box, fill a placeholder, open a whiteboard or a slide inside it. */
function doubleClick(p: P, e: MouseEvent<HTMLDivElement>) {
  const id = (e.target as HTMLElement).closest<HTMLElement>("[data-item]")?.dataset.item;
  const hit = p.deck.items.find((i) => i.id === id);
  if (!hit) return;
  const target = pick(p.deck, p.focus, hit);
  if (target === "outside" || target === null) return;
  if (!p.focus) {
    if (target.type === "frame") p.open(target);
    else if (target.type === "text" || target.type === "table") p.startEditing(target.id);
    return;
  }
  const item = target;
  if (item.type === "text" || item.type === "table") p.startEditing(item.id);
  else if (item.type === "slot") p.chooseFor(item.id, item.accept);
  else if (item.type === "board" && item.source === "whiteboard") p.setEditBoard({ ref: item.ref, item: item.id });
  else if (item.type === "frame") p.open(item);
}

/** A paste on the page: a picture onto the canvas, plain text as a text box (see the effect below). */
function paste(p: P, e: ClipboardEvent) {
  const target = e.target as HTMLElement | null;
  const inField = target?.closest("input, textarea, select");
  const inEditor = target?.closest("[data-editing]");
  const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
  if (file && !inField) {
    e.preventDefault();
    void p.addImage(file, p.lastPointer.current ?? undefined);
    return;
  }
  if (inField || inEditor || !p.view.current?.contains(document.activeElement)) return;
  const text = e.clipboardData?.getData("text/plain")?.trim();
  const { camera } = p;
  if (!text || !camera) return;
  e.preventDefault();
  const doc = docFromPlain(text.slice(0, 5000));
  const item: DeckItem = {
    ...placedBox(p.centre(), 0.5, 0.3),
    type: "text",
    text: richText(doc),
    doc,
    fontSize: round(28 / camera.scale),
    color: "#0f172a",
    align: "left",
  };
  p.change(p.insert(item));
  p.setSelected(item.id);
}

/** Dropped files: pictures, sounds and films; onto a placeholder they fill it. */
function drop(p: P, e: DragEvent<HTMLDivElement>) {
  const { camera } = p;
  const files = [...e.dataTransfer.files].filter((f) => /^(image|audio|video)\//.test(f.type));
  if (!files.length || !camera) return;
  e.preventDefault();
  const slotId = (e.target as HTMLElement).closest<HTMLElement>("[data-item]")?.dataset.item;
  const slot = p.deck.items.find((i) => i.id === slotId && i.type === "slot");
  const rect = p.view.current!.getBoundingClientRect();
  const at = toWorld(camera, p.size, e.clientX - rect.left, e.clientY - rect.top);
  files.forEach((f, i) => {
    const into =
      i === 0 && slot?.type === "slot" && (slot.accept === "image") === f.type.startsWith("image/") ? slot.id : null;
    if (f.type.startsWith("image/"))
      void p.addImage(f, { x: at.x + (i * 40) / camera.scale, y: at.y + (i * 40) / camera.scale }, into);
    else void p.addMedia(f, into);
  });
}

// ── Keyboard ──
/** Ctrl or Cmd with Z, Y or D: Undo, Redo, copy. False for other keys. */
function modKey(p: P, e: KeyboardEvent<HTMLDivElement>): boolean {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key === "z") (e.shiftKey ? p.redo : p.undo)();
  else if (mod && e.key === "y") p.redo();
  else if (mod && e.key === "d") p.duplicate();
  else return false;
  return true;
}

/** Delete, Enter or F2 (edit the text) and Escape. False for other keys. */
function plainKey(p: P, e: KeyboardEvent<HTMLDivElement>): boolean {
  const { sel } = p;
  if ((e.key === "Delete" || e.key === "Backspace") && sel) p.remove();
  else if ((e.key === "Enter" || e.key === "F2") && (sel?.type === "text" || sel?.type === "table"))
    p.startEditing(sel.id);
  else if (e.key === "Escape" && p.placing) p.setPlacing(null);
  else if (e.key === "Escape" && p.focus) p.close();
  else return false;
  return true;
}

/** Arrow keys move the selection (further with Shift). False for other keys. */
function arrowKey(p: P, e: KeyboardEvent<HTMLDivElement>): boolean {
  const { sel, camera } = p;
  if (!(sel && e.key.startsWith("Arrow") && camera)) return false;
  const step = (e.shiftKey ? 50 : 5) / camera.scale;
  const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
  const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
  p.nudge(sel, dx, dy);
  return true;
}

function key(p: P, e: KeyboardEvent<HTMLDivElement>) {
  if (p.editing) return;
  if (modKey(p, e) || plainKey(p, e) || arrowKey(p, e)) e.preventDefault();
}

export function useCanvasPointer(options: CanvasPointerOptions) {
  const [draft, setDraft] = useState<Box | null>(null);
  const lastPointer = useRef<Point | null>(null);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, Point>());
  const p: P = { ...options, draft, setDraft, lastPointer, drag, pointers };

  // Pasting: pictures go on the canvas; plain text becomes a text box. Typing in fields is left alone.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => paste(p, e);
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  return {
    draft,
    /** The drag going on, if any (the canvas shows a grabbing hand while the view moves). */
    drag,
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => pointerDown(p, e),
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => pointerMove(p, e),
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => pointerUp(p, e),
    onDoubleClick: (e: MouseEvent<HTMLDivElement>) => doubleClick(p, e),
    onDrop: (e: DragEvent<HTMLDivElement>) => drop(p, e),
    onKey: (e: KeyboardEvent<HTMLDivElement>) => key(p, e),
  };
}

export type CanvasPointer = ReturnType<typeof useCanvasPointer>;
