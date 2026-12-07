// What the editor's buttons and keys do to the deck: adding slides and items, designs, the presenter,
// deleting, copying and arranging, the path, and the slide assistant's actions. Each is one step of Undo.
import type { RefObject } from "react";
import type { CanvasDeck, DeckItem, DeckPresenter, SlideAssistantAction, SlideDesign } from "@academy/contracts";
import { isNarration } from "@academy/contracts";
import { askConfirm } from "@/components/dialogs";
import { fit, framesOf, type Camera, type Layout, type LayoutLabels } from "@/lib/deck";
import type { I18n } from "@/lib/i18n";
import type { MadeImage } from "../deck-assistant";
import { applyAssistantTo } from "./assistant-ops";
import {
  duplicateItem,
  insertItem,
  layered,
  newItem,
  newTable,
  nudged,
  pathMoved,
  removeItem,
  rotated,
  shownSlideId,
  slideFrame,
  tableSized,
  withDesign,
  withLayoutSlide,
  withoutDesign,
  withPresenterPlaces,
  type Centre,
} from "./deck-ops";

type Table = Extract<DeckItem, { type: "table" }>;

export interface ActionContext {
  deck: CanvasDeck;
  deckRef: RefObject<CanvasDeck>;
  change: (next: CanvasDeck, before?: CanvasDeck) => void;
  update: (id: string, patch: Partial<DeckItem>) => void;
  /** The selected item, and the slide open for editing. */
  sel: DeckItem | null;
  focus: string | null;
  setSelected: React.Dispatch<React.SetStateAction<string | null>>;
  open: (f: DeckItem) => void;
  leave: () => void;
  centre: () => Centre;
  size: { w: number; h: number };
  setCamera: (camera: Camera | null) => void;
  /** The colour new slides get (without a design). */
  newFill: string;
  t: I18n["t"];
  setMenu: (menu: null) => void;
  setPresenterDialog: (open: boolean) => void;
}

export const layoutLabels = (t: I18n["t"]): LayoutLabels => ({
  title: t("studio.presentations.layouts.titlePlaceholder"),
  subtitle: t("studio.presentations.layouts.subtitlePlaceholder"),
  text: t("studio.presentations.layouts.textPlaceholder"),
  caption: t("studio.presentations.layouts.captionPlaceholder"),
  quote: t("studio.presentations.layouts.quotePlaceholder"),
});

const untitled = (c: ActionContext) => (n: number) => c.t("studio.presentations.path.untitled", { n });

/** A new empty slide beside the last one of the path (or where the view is), in the chosen colour. */
const newSlide = (c: ActionContext) => (base: CanvasDeck) => slideFrame(base, c.centre(), c.newFill, untitled(c));

/** Adds an item onto the slide it lands on; on none, onto a new slide, which opens. */
function insert(c: ActionContext, item: DeckItem, base: CanvasDeck = c.deckRef.current, bottom = false) {
  const { deck, opened } = insertItem(item, base, bottom, newSlide(c));
  if (opened) c.open(opened);
  return deck;
}

function add(c: ActionContext, kind: "frame" | "text" | "rect" | "ellipse" | "line") {
  c.setMenu(null);
  const item = newItem(kind, c.centre(), {
    fill: c.newFill,
    frameTitle: c.t("studio.presentations.path.untitled", { n: framesOf(c.deck).length + 1 }),
    text: c.t("studio.presentations.editor.newText"),
  });
  const next = insert(c, item, c.deck, kind === "frame");
  c.change(kind === "frame" ? { ...next, path: [...next.path, item.id] } : next);
  c.setSelected(item.id);
}

/** A new table of three columns under a heading row, on the slide in view (or a new one). */
function addTable(c: ActionContext) {
  const item = newTable(c.centre(), (n) => c.t("studio.presentations.table.column", { n }));
  c.change(insert(c, item));
  c.setSelected(item.id);
}

/** A new slide of the chosen layout and colour: beside the last slide of the path (or where the view is), and onto the path. */
function addSlide(c: ActionContext, layout: Layout) {
  c.setMenu(null);
  const { deck, frame } = withLayoutSlide(c.deck, newSlide(c)(c.deck), layout, layoutLabels(c.t));
  c.change(deck);
  c.open(frame);
}

/**
 * Puts the deck under a design: slides of the path without a role become the title slide (the
 * first) and content slides. No design: the slides are drawn as before, text in the usual ink.
 */
function chooseDesign(c: ActionContext, design: SlideDesign | null) {
  c.setMenu(null);
  const base = c.deckRef.current;
  c.change(design ? withDesign(base, design) : withoutDesign(base));
}

// ── The presenter (a talking avatar) ──
function savePresenter(c: ActionContext, presenter: DeckPresenter, everywhere: boolean) {
  c.setPresenterDialog(false);
  const base = { ...c.deckRef.current, presenter };
  c.change(everywhere ? withPresenterPlaces(base, base.path) : base);
}
function removePresenter(c: ActionContext) {
  c.setPresenterDialog(false);
  const base = c.deckRef.current;
  c.change({ ...base, presenter: undefined, items: base.items.filter((i) => i.type !== "avatar") });
  c.setSelected(null);
}
/** The toolbar's button: the presenter is chosen first; then it gets a place on the slide in view. */
function addPresenter(c: ActionContext) {
  const { deck } = c;
  const id = shownSlideId(deck, c.focus, c.sel);
  if (!deck.presenter || !id || !framesOf(deck).some((f) => f.id === id)) return c.setPresenterDialog(true);
  const next = withPresenterPlaces(deck, [id]);
  if (next !== deck) c.change(next);
  const place = next.items.find((i) => i.type === "avatar" && i.parent === id);
  if (place) c.setSelected(place.id);
}

/** Deletes the selection; a slide goes with its content, its connectors, and links to it. */
function remove(c: ActionContext) {
  if (!c.sel) return;
  const { deck, gone } = removeItem(c.deck, c.sel);
  c.change(deck);
  c.setSelected(null);
  if (c.focus && gone.has(c.focus)) c.leave();
}

/** Copies the selection; a slide is copied with its content (which belongs to the copy), next to the original, and added to the path. */
function duplicate(c: ActionContext) {
  // A slide shows the presenter once.
  if (!c.sel || c.sel.type === "avatar") return;
  const { deck, copy } = duplicateItem(c.deck, c.sel);
  c.change(deck);
  c.setSelected(copy);
}

function layer(c: ActionContext, by: 1 | -1) {
  if (!c.sel) return;
  const next = layered(c.deck, c.sel, by);
  if (next) c.change(next);
}

/** Takes the course factory's read-aloud sounds off one slide, or off all of them. */
async function removeNarration(c: ActionContext, frameId: string | null) {
  if (
    !(await askConfirm(
      c.t(
        frameId
          ? "studio.presentations.features.removeSlideNarrationConfirm"
          : "studio.presentations.features.removeNarrationConfirm",
      ),
    ))
  )
    return;
  const base = c.deckRef.current;
  c.change({
    ...base,
    items: base.items.filter((i) => !(isNarration(i) && (frameId === null || i.parent === frameId))),
  });
  c.setSelected((s) => (s && base.items.some((i) => i.id === s && isNarration(i)) ? null : s));
}

// ── The slide assistant's actions, each one step of Undo ──
function applyAssistant(c: ActionContext, a: SlideAssistantAction, images: MadeImage[]): boolean {
  const done = applyAssistantTo(c.deckRef.current, a, images, {
    labels: layoutLabels(c.t),
    newSlide: newSlide(c),
    untitled: untitled(c),
  });
  if (!done) return false;
  c.change(done.deck);
  if (c.size.w) {
    c.leave();
    c.setSelected(done.shown.id);
    c.setCamera(fit(done.shown, c.size, 0, 0.85));
  }
  return true;
}

export type DeckActions = ReturnType<typeof deckActions>;

/** The actions with this render's state, as the editor's own functions had it. */
export function deckActions(c: ActionContext) {
  return {
    insert: (item: DeckItem, base?: CanvasDeck, bottom?: boolean) => insert(c, item, base, bottom),
    add: (kind: "frame" | "text" | "rect" | "ellipse" | "line") => add(c, kind),
    addTable: () => addTable(c),
    addSlide: (layout: Layout) => addSlide(c, layout),
    chooseDesign: (design: SlideDesign | null) => chooseDesign(c, design),
    savePresenter: (presenter: DeckPresenter, everywhere: boolean) => savePresenter(c, presenter, everywhere),
    removePresenter: () => removePresenter(c),
    addPresenter: () => addPresenter(c),
    /** Every slide of the path gets a place for the presenter. */
    presenterEverywhere: () => c.change(withPresenterPlaces(c.deck, c.deck.path)),
    remove: () => remove(c),
    duplicate: () => duplicate(c),
    layer: (by: 1 | -1) => layer(c, by),
    /** Turns an item by the properties field; a slide turns with its content. */
    setRotation: (item: DeckItem, rotation: number) => c.change(rotated(c.deck, item, rotation)),
    /** Moves an item by (dx, dy); a slide moves with its content. */
    nudge: (item: DeckItem, dx: number, dy: number) => c.change(nudged(c.deck, item, dx, dy)),
    /** The table with `rows` × `cols` cells, keeping what fits. */
    sizeTable: (item: Table, rows: number, cols: number) => c.update(item.id, tableSized(item, rows, cols)),
    removeNarration: (frameId: string | null) => removeNarration(c, frameId),
    movePath: (i: number, by: -1 | 1) => {
      const next = pathMoved(c.deck, i, by);
      if (next) c.change(next);
    },
    applyAssistant: (a: SlideAssistantAction, images: MadeImage[]) => applyAssistant(c, a, images),
  };
}
