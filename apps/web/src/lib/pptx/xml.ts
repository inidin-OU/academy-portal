/**
 * Reading a .pptx's XML parts: the namespaces, element lookups, relationships between parts, boxes
 * and placeholders. Both PowerPoint importers (deck and design) build on these.
 */
import { strFromU8 } from "fflate";

/** The unzipped parts of a .pptx file by path ("ppt/slides/slide1.xml" → its bytes). */
export type Files = Record<string, Uint8Array>;
/** A shape's place in EMU: position, size and rotation (degrees). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
}
/** Maps a box in a slide's EMU coordinates (inside groups too) to slide EMU coordinates. */
export type Place = (b: Box) => Box;

/** DrawingML: shapes, text, colours and tables. */
export const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
/** PowerPoint 2010 additions: embedded media. */
export const P14 = "http://schemas.microsoft.com/office/powerpoint/2010/main";
/** Markup compatibility: newer content with a fallback for older readers. */
export const MC = "http://schemas.openxmlformats.org/markup-compatibility/2006";
/** PresentationML: slides, layouts, masters and their shape trees. */
export const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
/** Relationship ids, by which parts point to pictures, media, layouts and links. */
export const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** A part of the file parsed as XML, or null when the file has no such part. */
export const xml = (files: Files, path: string): Document | null => {
  const bytes = files[path];
  return bytes ? new DOMParser().parseFromString(strFromU8(bytes), "application/xml") : null;
};
/** The direct children of an element with the given namespace and local name. */
export const kids = (el: Element | null | undefined, ns: string, name: string) =>
  el ? [...el.children].filter((c) => c.namespaceURI === ns && c.localName === name) : [];
/** The first direct child of an element with the given namespace and local name, or null. */
export const kid = (el: Element | null | undefined, ns: string, name: string) => kids(el, ns, name)[0] ?? null;
/** The first descendant (at any depth) with the given namespace and local name, or null. */
export const deep = (el: Element | Document | null | undefined, ns: string, name: string) =>
  el ? (el.getElementsByTagNameNS(ns, name)[0] ?? null) : null;
/** An attribute value as a number; the fallback when it is missing, empty or not a number. */
export const num = (v: string | null | undefined, fallback = 0) =>
  v == null || v === "" || Number.isNaN(Number(v)) ? fallback : Number(v);

/** "ppt/slides/slide1.xml" + "../media/image1.png" → "ppt/media/image1.png". */
function resolvePath(from: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = from.split("/").slice(0, -1);
  for (const seg of target.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== ".") parts.push(seg);
  }
  return parts.join("/");
}

/** One relationship of a part: where it points and what kind of part that is. */
export interface Rel {
  target: string;
  type: string;
  /** A link outside the file (an online video): `target` is the address as written. */
  external?: boolean;
}

/** Relationships of a part: id → { target path (or address, for links outside the file), type }. */
export function rels(files: Files, part: string): Map<string, Rel> {
  const dir = part.split("/").slice(0, -1).join("/");
  const name = part.split("/").pop();
  const doc = xml(files, `${dir}/_rels/${name}.rels`);
  const out = new Map<string, Rel>();
  for (const r of doc ? [...doc.getElementsByTagName("Relationship")] : []) {
    const target = r.getAttribute("Target") ?? "";
    const external = r.getAttribute("TargetMode") === "External";
    out.set(r.getAttribute("Id") ?? "", {
      target: external ? target : resolvePath(part, target),
      type: r.getAttribute("Type") ?? "",
      ...(external ? { external } : {}),
    });
  }
  return out;
}

/** The path of the first part inside the file whose relationship type ends with `suffix` ("/theme"). */
export const relOfType = (r: Map<string, Rel>, suffix: string) =>
  [...r.values()].find((x) => !x.external && x.type.endsWith(suffix))?.target;

/** The box of a shape's properties (its xfrm), or null when it has none of its own. */
export function boxOf(el: Element | null): Box | null {
  const xfrm = el ? (kid(el, A, "xfrm") ?? kid(el, P, "xfrm")) : null;
  const off = kid(xfrm, A, "off");
  const ext = kid(xfrm, A, "ext");
  if (!off || !ext) return null;
  return {
    x: num(off.getAttribute("x")),
    y: num(off.getAttribute("y")),
    w: num(ext.getAttribute("cx")),
    h: num(ext.getAttribute("cy")),
    rot: num(xfrm!.getAttribute("rot")) / 60000,
  };
}

/** Placeholder of a shape: its type and index, if it is one. */
export function placeholderOf(el: Element): { type: string; idx: string | null } | null {
  const nv = [...el.children].find((c) => c.localName.startsWith("nv"));
  const ph = nv ? deep(nv, P, "ph") : null;
  return ph ? { type: ph.getAttribute("type") ?? "body", idx: ph.getAttribute("idx") } : null;
}

/** The matching placeholder shape in a layout or master (same index, else same type). */
export function findPlaceholder(doc: Document | null, ph: { type: string; idx: string | null }): Element | null {
  if (!doc) return null;
  const shapes = [...doc.getElementsByTagNameNS(P, "sp")];
  const same = (e: Element) => placeholderOf(e);
  return (
    (ph.idx !== null ? shapes.find((e) => same(e)?.idx === ph.idx) : undefined) ??
    shapes.find((e) => same(e)?.type === ph.type) ??
    (ph.type === "ctrTitle" ? shapes.find((e) => same(e)?.type === "title") : undefined) ??
    null
  );
}
