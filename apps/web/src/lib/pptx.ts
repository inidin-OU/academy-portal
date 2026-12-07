/**
 * PowerPoint (.pptx) to a canvas deck, in the browser: each slide becomes a frame (side by side,
 * in order, on the path) holding its texts (with bold, italic, underline, colour, size, alignment
 * and bullets), tables, pictures, rectangles, ellipses and lines, its background colour and its speaker
 * notes, its animations as clicks, its sounds and films (films into the Studio) and its online
 * videos (YouTube, Vimeo) in their players. Placeholders take their position from the slide layout
 * or master, as in PowerPoint. Charts and SmartArt are not carried over.
 */
import { unzipSync } from "fflate";
import {
  MAX_DECK_ITEMS,
  MAX_DECK_STOPS,
  richText,
  type CanvasDeck as Deck,
  type DeckFrame,
  type DeckItem,
} from "@academy/contracts";
import { newId } from "./deck";
import { animate } from "./pptx/animations";
import { embedOf } from "./embed";
import { baseTextColour, colourOf, themeColours } from "./pptx/colours";
import { EMU_PER_PT, groupPlace, made, round, toWorld, type Context } from "./pptx/context";
import { asUploadable, MEDIA_TYPES, repairDeck } from "./pptx/files";
import { addTable, pictureItem } from "./pptx/items";
import { background, notesOf } from "./pptx/slide";
import { textOf } from "./pptx/text";
import {
  A,
  boxOf,
  deep,
  findPlaceholder,
  kid,
  MC,
  num,
  P,
  P14,
  placeholderOf,
  R,
  rels,
  relOfType,
  xml,
  type Files,
  type Place,
  type Rel,
} from "./pptx/xml";

export { themeColours, colourOf } from "./pptx/colours";
export { background } from "./pptx/slide";
export { asUploadable, repairDeck } from "./pptx/files";
export { A, P, R, xml, kids, kid, deep, num, rels, relOfType, boxOf, placeholderOf } from "./pptx/xml";
export type { Files, Box, Rel } from "./pptx/xml";

/** Width of an imported slide on the canvas; the height follows the file's slide proportions. */
const SLIDE_WIDTH = 1600;
const GAP = 200;

const SHAPES: Record<string, "rect" | "ellipse" | "line"> = {
  rect: "rect",
  roundRect: "rect",
  snipRect: "rect",
  ellipse: "ellipse",
  line: "line",
  straightConnector1: "line",
};

async function addShape(el: Element, ctx: Context, place: Place) {
  const from = ctx.items.length;
  await shapeItems(el, ctx, place);
  made(ctx, el, from);
}

async function shapeItems(el: Element, ctx: Context, place: Place) {
  const ph = placeholderOf(el);
  const spPr = kid(el, P, "spPr");
  let box = boxOf(spPr);
  if (!box && ph)
    box =
      boxOf(kid(findPlaceholder(ctx.layout, ph), P, "spPr")) ?? boxOf(kid(findPlaceholder(ctx.master, ph), P, "spPr"));
  if (!box) return;
  const world = toWorld(ctx, place(box));
  addOutline(el, spPr, ph, ctx, world);
  addText(el, ph, ctx, world);
}

/** A shape's place on the canvas. */
type World = ReturnType<typeof toWorld>;

/** The shape itself (a filled or outlined rectangle, ellipse or a line); placeholders draw none. */
function addOutline(el: Element, spPr: Element | null, ph: { type: string } | null, ctx: Context, world: World) {
  const geom = kid(spPr, A, "prstGeom")?.getAttribute("prst") ?? (el.localName === "cxnSp" ? "line" : "rect");
  const fill = kid(spPr, A, "noFill") ? null : colourOf(kid(spPr, A, "solidFill"), ctx.theme);
  const ln = kid(spPr, A, "ln");
  const stroke = ln && !kid(ln, A, "noFill") ? colourOf(kid(ln, A, "solidFill"), ctx.theme) : null;
  const kind = SHAPES[geom];
  if (kind && (fill || stroke || kind === "line") && !ph) {
    const xfrm = kid(spPr, A, "xfrm");
    const flip = (xfrm?.getAttribute("flipH") === "1") !== (xfrm?.getAttribute("flipV") === "1");
    ctx.items.push({
      id: newId(),
      type: "shape",
      shape: kind,
      ...world,
      fill: kind === "line" ? null : fill,
      stroke: stroke ?? fill ?? "#64748b",
      flip,
    });
  }
}

/** The shape's text as a text box over it; a title placeholder's text also names the slide. */
function addText(el: Element, ph: { type: string } | null, ctx: Context, world: World) {
  const body = kid(el, P, "txBody");
  const text = body ? textOf(body, ctx, ph) : null;
  if (text) {
    const fontSize = Math.max(4, round(text.size * EMU_PER_PT * ctx.scale));
    ctx.items.push({
      id: newId(),
      type: "text",
      ...world,
      text: richText(text.doc).slice(0, 10_000),
      doc: text.doc,
      fontSize,
      color: baseTextColour(ctx.frame.fill),
      align: "left",
    });
    if (ph?.type === "title" || ph?.type === "ctrTitle")
      ctx.frame.title = richText(text.doc).replace(/\s+/g, " ").trim().slice(0, 200);
  }
}

async function addPicture(el: Element, ctx: Context, place: Place) {
  const from = ctx.items.length;
  if (!(await addMedia(el, ctx, place))) await pictureItem(el, ctx, place);
  made(ctx, el, from);
}

/**
 * A sound or film on the slide: a link to YouTube or Vimeo becomes their player, an embedded file
 * is stored (films in the Studio). False when the picture is no media (or its media can't be had):
 * then its picture (the poster) is taken instead.
 */
async function addMedia(el: Element, ctx: Context, place: Place): Promise<boolean> {
  const nvPr = kid(kid(el, P, "nvPicPr"), P, "nvPr");
  const video = kid(nvPr, A, "videoFile") ?? kid(nvPr, A, "quickTimeFile");
  const audio = kid(nvPr, A, "audioFile");
  const p14 = nvPr ? (nvPr.getElementsByTagNameNS(P14, "media")[0] ?? null) : null;
  if (!video && !audio && !p14) return false;
  const box = boxOf(kid(el, P, "spPr"));
  if (!box) return false;
  const world = toWorld(ctx, place(box));
  const link = (video ?? audio)?.getAttributeNS(R, "link");
  const linked = link ? ctx.slideRels.get(link) : undefined;
  if (linked?.external) return addOnlineVideo(linked.target, ctx, world);
  return addStoredMedia({ p14, linked, isAudio: Boolean(audio) }, ctx, world);
}

/** A linked film on YouTube or Vimeo as their player; false for any other link. */
function addOnlineVideo(target: string, ctx: Context, world: World): boolean {
  const embed = embedOf(target);
  if (!embed) return false;
  ctx.items.push({ id: newId(), type: "media", kind: "video", embed, ...world, autoplay: true, loop: false });
  return true;
}

/** Where a picture's media is: the newer embed (p14), the older link, and whether it is a sound. */
interface MediaSource {
  p14: Element | null;
  linked: Rel | undefined;
  isAudio: boolean;
}

/** A sound or film inside the file, stored through `ctx.media`; false when it is missing or could not be stored. */
async function addStoredMedia({ p14, linked, isAudio }: MediaSource, ctx: Context, world: World): Promise<boolean> {
  const embedded = p14?.getAttributeNS(R, "embed");
  const rel = (embedded ? ctx.slideRels.get(embedded) : undefined) ?? linked;
  const bytes = rel && !rel.external ? ctx.files[rel.target] : undefined;
  if (!bytes) return false;
  const kind = isAudio ? "audio" : "video";
  const stored = await ctx.media(bytes, rel!.target.split("/").pop() ?? kind, kind).catch(() => null);
  if (!stored) return false;
  ctx.items.push({ id: newId(), type: "media", kind, ...stored, ...world, autoplay: true, loop: false });
  return true;
}

async function walk(tree: Element, ctx: Context, place: Place) {
  for (const el of tree.children) {
    // Newer content (videos, newer shapes) comes with a fallback for older readers: the newer one is read.
    if (el.namespaceURI === MC && el.localName === "AlternateContent") {
      const pick = kid(el, MC, "Choice") ?? kid(el, MC, "Fallback");
      if (pick) await walk(pick, ctx, place);
      continue;
    }
    if (el.namespaceURI !== P) continue;
    if (el.localName === "sp" || el.localName === "cxnSp") await addShape(el, ctx, place);
    else if (el.localName === "pic") await addPicture(el, ctx, place);
    else if (el.localName === "graphicFrame" && deep(el, A, "tbl")) addTable(el, ctx, place);
    // A group: its children use their own coordinates, mapped into the group's box.
    else if (el.localName === "grpSp") await walk(el, ctx, groupPlace(el, place) ?? place);
  }
}

/** Where an import stands: the slide being read (from 1) of how many. */
export interface ImportProgress {
  slide: number;
  total: number;
}

/**
 * Converts a .pptx file. `uploadImage` stores a picture for the deck and returns its name.
 * Throws a readable Error when the file is not a PowerPoint presentation.
 */
export async function pptxToDeck(
  file: Blob,
  uploadImage: (image: Blob) => Promise<string>,
  onProgress?: (p: ImportProgress) => void,
  /** Stores a sound or film of the presentation: a file of the deck, or a Studio recording. */
  uploadMedia?: (media: File, kind: "audio" | "video") => Promise<{ file: string } | { asset: string } | null>,
  /** What could not be taken over: items the deck would refuse, and pictures the browser could not read or store. */
  onSkipped?: (s: { items: number; pictures: number }) => void,
): Promise<Deck> {
  let files: Files;
  try {
    files = unzipSync(new Uint8Array(await file.arrayBuffer()));
  } catch {
    throw new Error("not a .pptx file");
  }
  const pres = xml(files, "ppt/presentation.xml");
  if (!pres) throw new Error("not a .pptx file");
  const size = deep(pres, P, "sldSz");
  const cx = num(size?.getAttribute("cx"), 12192000);
  const cy = num(size?.getAttribute("cy"), 6858000);
  const scale = SLIDE_WIDTH / cx;
  const height = Math.round(cy * scale);
  const presRels = rels(files, "ppt/presentation.xml");
  const slides = [...pres.getElementsByTagNameNS(P, "sldId")]
    .map((s) => presRels.get(s.getAttributeNS(R, "id") ?? "")?.target)
    .filter((x): x is string => Boolean(x && files[x]));

  const items: DeckItem[] = [];
  const path: string[] = [];
  const uploaded = new Map<string, string | null>();
  let missingPictures = 0;
  for (const [i, slidePath] of slides.entries()) {
    onProgress?.({ slide: i + 1, total: slides.length });
    const slide = xml(files, slidePath)!;
    const slideRels = rels(files, slidePath);
    const layoutPath = relOfType(slideRels, "/slideLayout");
    const masterPath = layoutPath ? relOfType(rels(files, layoutPath), "/slideMaster") : undefined;
    const layout = layoutPath ? xml(files, layoutPath) : null;
    const master = masterPath ? xml(files, masterPath) : null;
    const theme = themeColours(files, masterPath);
    const frame: DeckFrame = {
      id: newId(),
      type: "frame",
      x: i * (SLIDE_WIDTH + GAP),
      y: 0,
      w: SLIDE_WIDTH,
      h: height,
      rotation: 0,
      title: `${i + 1}`,
      notes: notesOf(files, slideRels),
      fill: background([slide, layout, master], theme) ?? "#ffffff",
      shape: "rect",
    };
    const ctx: Context = {
      files,
      theme,
      layout,
      master,
      slideRels,
      scale,
      frame,
      items: [],
      shapes: new Map(),
      media: async (bytes, name, kind) => {
        if (!uploadMedia) return null;
        const ext = name.split(".").pop()?.toLowerCase() ?? "";
        const type = MEDIA_TYPES[ext] ?? (kind === "audio" ? "audio/mpeg" : "video/mp4");
        return uploadMedia(new File([new Uint8Array(bytes)], name, { type }), kind);
      },
      upload: async (bytes, name) => {
        const key = `${bytes.length}:${name}`;
        if (!uploaded.has(key)) {
          const blob = await asUploadable(bytes, name);
          const stored = blob ? await uploadImage(blob).catch(() => null) : null;
          if (!stored) missingPictures++;
          uploaded.set(key, stored);
        }
        return uploaded.get(key) ?? null;
      },
    };
    const tree = deep(slide, P, "spTree");
    if (tree) await walk(tree, ctx, (b) => b);
    animate(slide, ctx);
    items.push(frame, ...ctx.items);
    path.push(frame.id);
  }
  if (!slides.length) throw new Error("the presentation has no slides");
  if (items.length > MAX_DECK_ITEMS || path.length > MAX_DECK_STOPS) throw new Error("the presentation is too large");
  const { deck, skipped } = repairDeck({ version: 1, background: "#f1f5f9", items, path });
  onSkipped?.({ items: skipped, pictures: missingPictures });
  return deck;
}
