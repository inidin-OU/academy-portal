/**
 * The canvas elements of a template's sheets and of the assistant's plan: frames, their grounds and the tool tiles
 * on them, laid out side by side.
 */
import { CREATIVE_TOOL_URL, type CanvasPlan, type CreativeTool } from "@academy/contracts";
import type { Locale } from "@/lib/i18n";
import type { Step, Template } from "./canvas-templates";

/** Sheets of a template side by side (ADR 0117): each with its question on top and its tiles below. */
const SHEET_W = 560,
  SHEET_H = 780,
  GAP = 80,
  PAD = 20,
  INNER = SHEET_W - 2 * PAD,
  WORK = 170;
/**
 * A pastel family per sheet, in turn (Excalidraw's own light shades): a very light background, the
 * question in a stronger tone and the notes in between, so steps stand apart at a glance and the
 * text stays easy to read.
 */
const HUES = [
  { bg: "#e7f5ff", prompt: "#a5d8ff", note: "#d0ebff" },
  { bg: "#ebfbee", prompt: "#b2f2bb", note: "#d3f9d8" },
  { bg: "#fff9db", prompt: "#ffec99", note: "#fff3bf" },
  { bg: "#f3f0ff", prompt: "#d0bfff", note: "#e5dbff" },
  { bg: "#fff4e6", prompt: "#ffd8a8", note: "#ffe8cc" },
  { bg: "#e6fcf5", prompt: "#96f2d7", note: "#c3fae8" },
  { bg: "#fff0f6", prompt: "#fcc2d7", note: "#ffdeeb" },
] as const;
type Hue = (typeof HUES)[number];
const id = () => crypto.randomUUID().replace(/-/g, "");
const nonce = () => Math.floor(Math.random() * 2_147_483_647);
/** The same base the canvas gives every element it makes. */
const base = (x: number, y: number, width: number, height: number, frameId: string | null) => ({
  id: id(),
  x,
  y,
  width,
  height,
  angle: 0,
  strokeColor: "transparent",
  backgroundColor: "transparent",
  fillStyle: "solid",
  strokeWidth: 1,
  strokeStyle: "solid",
  roughness: 0,
  opacity: 100,
  groupIds: [],
  frameId,
  index: null,
  roundness: { type: 3 },
  seed: nonce(),
  version: 1,
  versionNonce: nonce(),
  isDeleted: false,
  boundElements: null,
  updated: Date.now(),
  link: null,
  locked: false,
});
/** A tile's place: x, y, width and height on the canvas. */
type Rect = readonly [x: number, y: number, w: number, h: number];
const tile = (tool: CreativeTool, [x, y, w, h]: Rect, frameId: string, customData: Record<string, unknown>) => ({
  ...base(x, y, w, h, frameId),
  type: "embeddable",
  link: CREATIVE_TOOL_URL + tool,
  customData,
});

/** Where a sheet's tiles go and what they are made with: its top left, frame, language, concept map and colours. */
interface Sheet {
  x: number;
  y: number;
  frameId: string;
  locale: Locale;
  diagram: Record<string, unknown>;
  hue: Hue;
}

/** The tiles below a sheet's question. `diagram` is a ready concept map for the diagram tile. */
function work(step: Step, { x, y, frameId, locale, diagram, hue }: Sheet, fill: string[] = []) {
  const h = SHEET_H - WORK - PAD,
    out: Record<string, unknown>[] = [],
    ai = fill.length ? { ai: "made" } : {};
  switch (step.k) {
    case "notes": {
      if (step.labels?.length) {
        const n = step.labels.length,
          each = (h - (n - 1) * PAD) / n;
        step.labels.forEach((label, i) =>
          out.push(
            tile("note", [x, y + i * (each + PAD), INNER, each], frameId, {
              text: label[locale] + ":\n" + (fill[i] ?? ""),
              color: hue.note,
              ...ai,
            }),
          ),
        );
      } else
        for (let i = 0; i < 4; i++) {
          const w = (INNER - PAD) / 2,
            hh = (h - PAD) / 2;
          out.push(
            tile("note", [x + (i % 2) * (w + PAD), y + Math.floor(i / 2) * (hh + PAD), w, hh], frameId, {
              text: fill[i] ?? "",
              color: hue.note,
              ...ai,
            }),
          );
        }
      break;
    }
    // Text keeps the size it is given (a size of its own, not fitted to the still empty text).
    case "text":
      out.push(tile("text", [x, y, INNER, h], frameId, { text: fill.join("\n\n"), fit: [0, 0], ...ai }));
      break;
    case "table": {
      const cols = (step.cols ?? []).map((c) => c[locale]);
      out.push(
        tile("table", [x, y, INNER, 240], frameId, {
          rows: [
            cols,
            ...Array.from({ length: Math.max(4, fill.length) }, (_, r) =>
              cols.map((_c, c) => (c === 0 ? (fill[r] ?? "") : "")),
            ),
          ],
          ...ai,
        }),
      );
      break;
    }
    case "file":
      out.push(tile("file", [x, y, INNER, 320], frameId, {}));
      break;
    case "code":
      out.push(tile("code", [x, y, INNER, 340], frameId, { source: "", language: "" }));
      break;
    case "mermaid":
      out.push(tile("mermaid", [x, y, INNER, 360], frameId, { source: "flowchart LR\n  A --> B" }));
      break;
    case "concept":
      out.push(tile("diagram", [x, y, INNER, h], frameId, diagram));
      break;
    case "design":
      out.push(tile("swatch", [x, y, INNER, 140], frameId, { colors: ["#1a3865", "#1fb5b0", "#f59e0b"] }));
      out.push(tile("font", [x, y + 160, INNER, 260], frameId, { family: "Inter", sample: "" }));
      break;
  }
  return out;
}

/**
 * The template's elements with their middle at `at`: a title and a short description above a row
 * of sheets. Sheets are frames whose elements lie on them, so moving a sheet moves its tiles.
 */
export function templateElements(
  tpl: Template,
  locale: Locale,
  at: { x: number; y: number },
  diagram: Record<string, unknown>,
  fill: string[][] = [],
) {
  const total = tpl.steps.length * SHEET_W + (tpl.steps.length - 1) * GAP;
  const left = at.x - total / 2,
    top = at.y - SHEET_H / 2;
  const children: Record<string, unknown>[] = [],
    frames: Record<string, unknown>[] = [];
  tpl.steps.forEach((step, i) => {
    const x = left + i * (SHEET_W + GAP),
      frameId = id(),
      hue = HUES[i % HUES.length]!;
    // The sheet's ground: locked, so a click on the sheet does not pick it up.
    children.push({
      ...base(x, top, SHEET_W, SHEET_H, frameId),
      type: "rectangle",
      backgroundColor: hue.bg,
      locked: true,
    });
    children.push(
      tile("note", [x + PAD, top + PAD, INNER, WORK - 2 * PAD], frameId, { text: step.q[locale], color: hue.prompt }),
    );
    children.push(...work(step, { x: x + PAD, y: top + WORK, frameId, locale, diagram, hue }, fill[i] ?? []));
    frames.push({
      ...base(x, top, SHEET_W, SHEET_H, null),
      id: frameId,
      type: "frame",
      name: `${i + 1}. ${step.h[locale]}`,
      strokeColor: hue.prompt,
      roundness: null,
    });
  });
  const heading = [
    { type: "text", x: left, y: top - 170, text: tpl.name[locale], fontSize: 40, strokeColor: "#1a3865" },
    { type: "text", x: left, y: top - 105, text: tpl.about[locale], fontSize: 22, strokeColor: "#555555" },
  ];
  // Frames come after what lies on them, as Excalidraw keeps them.
  return { skeletons: [...heading, ...children, ...frames] };
}

/** The note colours the assistant may name, as light pastel tones. */
const NOTE_HEX: Record<string, string> = {
  yellow: "#fff3bf",
  blue: "#d0ebff",
  green: "#d3f9d8",
  violet: "#e5dbff",
  orange: "#ffe8cc",
  teal: "#c3fae8",
  pink: "#ffdeeb",
};
const PLAN_W = 780,
  HALF = (PLAN_W - 3 * PAD) / 2,
  FULL = PLAN_W - 2 * PAD;

/**
 * The assistant's plan (ADR 0120) as sheets side by side, from `at` (top left): each sheet in its
 * pastel family, its parts in two columns (notes, colours and quotes take one, text, tables and
 * diagrams both), everything marked as made by the AI. The request stands above as a heading.
 */
export function planElements(
  plan: CanvasPlan,
  sources: { title: string }[],
  at: { x: number; y: number },
  heading: string,
  sourceLabel: string,
) {
  const out: Record<string, unknown>[] = [
    { type: "text", x: at.x, y: at.y, text: "✦ " + heading.slice(0, 200), fontSize: 24, strokeColor: "#1a3865" },
  ];
  const top = at.y + 80,
    ai = { ai: "made" };
  (plan.sheets ?? []).forEach((sheet, i) => {
    const x = at.x + i * (PLAN_W + GAP),
      frameId = id(),
      hue = HUES[i % HUES.length]!,
      cols = [top + PAD, top + PAD],
      parts: Record<string, unknown>[] = [];
    const put = (tool: CreativeTool, full: boolean, h: number, data: Record<string, unknown>) => {
      const c = full ? 0 : cols[0]! <= cols[1]! ? 0 : 1,
        y = full ? Math.max(...cols) : cols[c]!;
      parts.push(
        tile(tool, [x + PAD + (full ? 0 : c * (HALF + PAD)), y, full ? FULL : HALF, h], frameId, { ...data, ...ai }),
      );
      if (full) cols[0] = cols[1] = y + h + PAD;
      else cols[c] = y + h + PAD;
    };
    for (const item of sheet.items) placeItem(item, put, { hue, sources, sourceLabel });
    const height = Math.max(300, Math.max(...cols) - top);
    out.push(
      { ...base(x, top, PLAN_W, height, frameId), type: "rectangle", backgroundColor: hue.bg, locked: true },
      ...parts,
    );
    out.push({
      ...base(x, top, PLAN_W, height, null),
      id: frameId,
      type: "frame",
      name: "✦ " + sheet.name,
      strokeColor: hue.prompt,
      roundness: null,
    });
  });
  return out;
}

/** Places one part of a plan sheet: `put(tool, full width, height, data)`; an empty part places nothing. */
type Put = (tool: CreativeTool, full: boolean, h: number, data: Record<string, unknown>) => void;
/** What a sheet's parts are drawn with: the sheet's colours and the sources a quote can name. */
interface PlanSheetLook {
  hue: Hue;
  sources: { title: string }[];
  sourceLabel: string;
}

/** A note's colour: the one the assistant named, else the sheet's note tone. */
const noteColour = (color: string | null | undefined, hue: Hue) => NOTE_HEX[color ?? ""] ?? hue.note;

/** One part of a plan sheet as its tile: notes, text, a table, a diagram, colours or a quoted source. */
function placeItem(
  item: NonNullable<CanvasPlan["sheets"]>[number]["items"][number],
  put: Put,
  { hue, sources, sourceLabel }: PlanSheetLook,
) {
  const text = item.text?.trim() ?? "";
  switch (item.kind) {
    case "note":
      if (text) put("note", false, 180, { text, color: noteColour(item.color, hue) });
      break;
    case "text":
      if (text)
        put("text", true, Math.min(600, 60 + Math.ceil(text.length / 70 + text.split("\n").length) * 24), {
          text,
          fit: [0, 0],
        });
      break;
    case "table": {
      const rows = (item.rows ?? []).filter((r) => r.length),
        width = Math.max(1, ...rows.map((r) => r.length));
      if (rows.length)
        put("table", true, 30 + rows.length * 36, {
          rows: rows.map((r) => [...r, ...Array(width - r.length).fill("")]),
        });
      break;
    }
    case "mermaid":
      if (item.mermaid?.trim()) put("mermaid", true, 360, { source: item.mermaid, fit: [0, 0] });
      break;
    case "swatch":
      if (item.colors?.length) put("swatch", false, 140, { colors: item.colors });
      break;
    case "source": {
      const source = item.ref ? sources[item.ref - 1] : undefined;
      if (source) put("note", false, 200, { text: `${sourceLabel}: ${source.title}\n${text}`, color: "#e9ecef" });
      break;
    }
  }
}
