/**
 * Mermaid diagrams as Excalidraw shapes for the canvas: the measured drawing checked, read as shapes, lines and
 * labels, and turned into element skeletons.
 */
import { measureMermaid } from "@/lib/mermaid-render";

/**
 * Any Mermaid diagram as canvas shapes (ADR 0112). The sandboxed renderer draws the diagram and
 * measures what it drew; here boxes and ellipses become Excalidraw shapes, four-point polygons
 * diamonds, paths lines (arrows where Mermaid drew an arrowhead, docked to the shapes they touch),
 * and a text lying in the middle of a shape becomes that shape's label.
 */
type Box = { x: number; y: number; w: number; h: number };
type Look = { fill: string | null; stroke: string | null; sw: number; dash: boolean; op: number };
type Shape = Box & Look & { k: "rect" | "ellipse" | "diamond"; round: boolean; id: string };
type Poly = Look & { k: "poly"; pts: [number, number][]; closed: boolean; start: boolean; end: boolean };
type Text = Box & {
  k: "text";
  text: string;
  size: number;
  color: string;
  align: "left" | "center" | "right";
  angle: number;
};
type Item = Shape | Poly | Text;
/** An Excalidraw element skeleton, as the canvas turns it into an element. */
export type Skeleton = Record<string, unknown> & { id: string };
/** Where a free text belongs once Excalidraw has measured it in its own font. */
export interface TextPlace {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  align: "left" | "center" | "right";
}

const LIMIT = 1_000_000;
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= LIMIT;
const hex = (v: unknown) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
const newId = () => crypto.randomUUID().replace(/-/g, "");

/** What came from the frame, checked: anything not as expected is left out. */
function checked(raw: unknown[]): Item[] {
  const out: Item[] = [];
  for (const r of raw.slice(0, 4000)) {
    if (!r || typeof r !== "object") continue;
    const item = itemOf(r as Record<string, unknown>);
    if (item) out.push(item);
  }
  return out;
}

/** One measured item as a shape, line or text; null when it is none of them or its numbers are off. */
function itemOf(v: Record<string, unknown>): Item | null {
  const look = lookOf(v);
  if ((v.k === "rect" || v.k === "ellipse") && num(v.x) && num(v.y) && num(v.w) && num(v.h) && v.w > 0 && v.h > 0)
    return { k: v.k, x: v.x, y: v.y, w: v.w, h: v.h, round: v.round === true, id: newId(), ...look };
  if (v.k === "poly" && Array.isArray(v.pts)) {
    const pts = v.pts.slice(0, 400).filter((p): p is [number, number] => Array.isArray(p) && num(p[0]) && num(p[1]));
    return pts.length >= 2
      ? { k: "poly", pts, closed: v.closed === true, start: v.start === true, end: v.end === true, ...look }
      : null;
  }
  if (v.k === "text" && typeof v.text === "string" && v.text.trim() && num(v.x) && num(v.y) && num(v.w) && num(v.h))
    return textItem(v, { x: v.x, y: v.y, w: v.w, h: v.h }, v.text);
  return null;
}

/** An item's fill, outline, line width, dashing and opacity, within sane bounds. */
function lookOf(v: Record<string, unknown>): Look {
  return {
    fill: hex(v.fill),
    stroke: hex(v.stroke),
    sw: num(v.sw) ? Math.min(40, Math.max(0.5, v.sw)) : 1,
    dash: v.dash === true,
    op: num(v.op) ? Math.min(100, Math.max(10, Math.round(v.op))) : 100,
  };
}

/** A text item at its checked box, with its size, colour, alignment and angle checked too. */
function textItem(v: Record<string, unknown>, box: Box, text: string): Text {
  return {
    k: "text",
    ...box,
    text: text.slice(0, 2000),
    size: num(v.size) ? Math.min(120, Math.max(6, v.size)) : 16,
    color: hex(v.color) ?? "#1e1e1e",
    align: v.align === "left" || v.align === "right" ? v.align : "center",
    angle: num(v.angle) ? v.angle : 0,
  };
}

/** A closed four-point polygon touching the middles of its box's sides: Mermaid's decision. */
function diamondOf(p: Poly): Shape | null {
  if (!p.closed) return null;
  const pts =
    p.pts.length === 5 && p.pts[0]![0] === p.pts[4]![0] && p.pts[0]![1] === p.pts[4]![1] ? p.pts.slice(0, 4) : p.pts;
  if (pts.length !== 4) return null;
  const xs = pts.map((q) => q[0]),
    ys = pts.map((q) => q[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y;
  if (w < 4 || h < 4) return null;
  const tol = 1.5 + 0.03 * Math.max(w, h),
    mids = [
      [x + w / 2, y],
      [x + w, y + h / 2],
      [x + w / 2, y + h],
      [x, y + h / 2],
    ];
  if (!mids.every(([mx, my]) => pts.some(([px, py]) => Math.abs(px - mx!) <= tol && Math.abs(py - my!) <= tol)))
    return null;
  return {
    k: "diamond",
    x,
    y,
    w,
    h,
    round: false,
    id: newId(),
    fill: p.fill,
    stroke: p.stroke,
    sw: p.sw,
    dash: p.dash,
    op: p.op,
  };
}

const inside = (b: Box, x: number, y: number, pad = 0) =>
  x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad;
const smallest = <T extends Box>(list: T[]) =>
  list.reduce<T | null>((best, b) => (!best || b.w * b.h < best.w * best.h ? b : best), null);
/**
 * A label stays on one line in the canvas's font only if the shape's text area is wide enough (with room for a
 * slightly wider font).
 */
const fits = (t: Box, s: Shape) =>
  t.w * 1.15 <= (s.k === "diamond" ? s.w / 2 : s.k === "ellipse" ? s.w / Math.SQRT2 : s.w) - 10 && t.h <= s.h;
const width = (sw: number) => Math.max(1, Math.min(40, Math.round(sw)));

/** A Mermaid source drawn in the sandbox and turned into skeletons; an error when it does not parse or draw. */
export async function mermaidSkeletons(
  source: string,
): Promise<{ skeletons: Skeleton[]; texts: TextPlace[] } | { error: "syntax" | "empty" | "unavailable" }> {
  const measured = await measureMermaid(source);
  if (!("items" in measured)) return { error: measured.error === "syntax" ? "syntax" : "unavailable" };
  return skeletonsOf(measured.items);
}

/** The measured items as Excalidraw element skeletons. */
export function skeletonsOf(raw: unknown[]): { skeletons: Skeleton[]; texts: TextPlace[] } | { error: "empty" } {
  const items = checked(raw).map((i) => (i.k === "poly" ? (diamondOf(i) ?? i) : i));
  if (!items.length) return { error: "empty" };
  const shapes = items.filter((i): i is Shape => i.k === "rect" || i.k === "ellipse" || i.k === "diamond");

  const labels = labelsOf(items, shapes);
  const labelled = new Set(labels.values());

  const skeletons: Skeleton[] = [],
    texts: TextPlace[] = [];
  for (const i of items) {
    if (i.k === "text") {
      if (labelled.has(i)) continue;
      const id = newId();
      skeletons.push({
        id,
        type: "text",
        x: i.x,
        y: i.y,
        text: i.text,
        fontSize: i.size,
        fontFamily: 2,
        strokeColor: i.color,
        textAlign: i.align,
        angle: i.angle,
        roughness: 0,
      });
      texts.push({ id, x: i.x, y: i.y, w: i.w, h: i.h, align: i.align });
    } else if (i.k === "poly") skeletons.push(lineSkeleton(i, shapes));
    else skeletons.push(shapeSkeleton(i, labels.get(i)));
  }
  return { skeletons, texts };
}

/** A text in the middle of a shape is its label, when it is the only one there: shape → its label. */
function labelsOf(items: Item[], shapes: Shape[]): Map<Shape, Text> {
  const labelOf = new Map<Text, Shape>(),
    count = new Map<Shape, number>();
  for (const t of items) {
    if (t.k !== "text" || t.angle) continue;
    const cx = t.x + t.w / 2,
      cy = t.y + t.h / 2;
    const home = smallest(shapes.filter((s) => inside(s, cx, cy) && fits(t, s)));
    if (
      !home ||
      Math.abs(home.x + home.w / 2 - cx) > home.w * 0.2 ||
      Math.abs(home.y + home.h / 2 - cy) > home.h * 0.25
    )
      continue;
    labelOf.set(t, home);
    count.set(home, (count.get(home) ?? 0) + 1);
  }
  const labels = new Map<Shape, Text>();
  for (const [t, s] of labelOf) if (count.get(s) === 1) labels.set(s, t);
  return labels;
}

/** A polyline as a line, or as an arrow docked to the shapes its ends touch when Mermaid drew an arrowhead. */
function lineSkeleton(i: Poly, shapes: Shape[]): Skeleton {
  const [x0, y0] = i.pts[0]!,
    pts = i.pts.map(([x, y]) => [x - x0, y - y0] as [number, number]);
  if (i.closed && (pts[0]![0] !== pts.at(-1)![0] || pts[0]![1] !== pts.at(-1)![1])) pts.push([0, 0]);
  const arrow = !i.closed && (i.start || i.end);
  const xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]);
  const dock = (p: [number, number]) => {
    const s = smallest(shapes.filter((b) => inside(b, p[0], p[1], 10)));
    return s ? { id: s.id } : undefined;
  };
  return {
    id: newId(),
    type: arrow ? "arrow" : "line",
    x: x0,
    y: y0,
    points: pts,
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
    strokeColor: i.stroke ?? "transparent",
    backgroundColor: i.closed && i.fill ? i.fill : "transparent",
    fillStyle: "solid",
    strokeWidth: width(i.sw),
    strokeStyle: i.dash ? "dashed" : "solid",
    roughness: 0,
    roundness: null,
    opacity: i.op,
    ...(arrow
      ? {
          startArrowhead: i.start ? "arrow" : null,
          endArrowhead: i.end ? "arrow" : null,
          start: dock(i.pts[0]!),
          end: dock(i.pts.at(-1)!),
        }
      : {}),
  };
}

/** A rectangle, ellipse or diamond, with its label inside when it has one. */
function shapeSkeleton(i: Shape, label: Text | undefined): Skeleton {
  return {
    id: i.id,
    type: i.k === "rect" ? "rectangle" : i.k,
    x: i.x,
    y: i.y,
    width: i.w,
    height: i.h,
    strokeColor: i.stroke ?? "transparent",
    backgroundColor: i.fill ?? "transparent",
    fillStyle: "solid",
    strokeWidth: width(i.sw),
    strokeStyle: i.dash ? "dashed" : "solid",
    roughness: 0,
    roundness: i.round ? { type: 3 } : null,
    opacity: i.op,
    ...(label
      ? {
          label: {
            text: label.text,
            fontSize: label.size,
            fontFamily: 2,
            strokeColor: label.color,
            textAlign: "center",
            verticalAlign: "middle",
          },
        }
      : {}),
  };
}
