/**
 * A PowerPoint's slide master read as a slide design, in the browser: the import behind the design builder's
 * "from PowerPoint". The reading of one master (grounds, shapes, logo, placeholders) is split into small steps.
 */
import { unzipSync } from "fflate";
import type { DesignArea, DesignMaster, DesignShape, SlideDesignInput } from "@academy/contracts";
import {
  A,
  asUploadable,
  background,
  boxOf,
  colourOf,
  deep,
  kid,
  kids,
  num,
  P,
  placeholderOf,
  R,
  rels,
  themeColours,
  xml,
  type Box,
  type Files,
} from "./pptx";

/**
 * A PowerPoint's design (its slide master and the title and content layouts) as a slide design,
 * in the browser: the grounds of title and content slides, their rectangles and ellipses, the first
 * picture as the logo, where titles, text, the footer and the slide number go, and the colours of
 * titles and text. Other pictures, gradients, fonts and text that is not a placeholder are left out;
 * the design builder shows the result to adjust before it is saved.
 */
export async function pptxToDesign(file: Blob, name: string): Promise<{ design: SlideDesignInput; logo: Blob | null }> {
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
  const masterPath = [...rels(files, "ppt/presentation.xml").values()].find((r) =>
    r.type.endsWith("/slideMaster"),
  )?.target;
  const master = masterPath ? xml(files, masterPath) : null;
  if (!masterPath || !master) throw new Error("not a .pptx file");
  const theme = themeColours(files, masterPath);
  const { titleLayout, contentLayout } = layoutsOf(files, masterPath);

  const share = (b: Box): DesignArea => ({
    x: clamp(b.x / cx, -2, 3),
    y: clamp(b.y / cy, -2, 3),
    w: clamp(b.w / cx, 0, 4),
    h: clamp(b.h / cy, 0, 4),
  });

  // The logo: the first picture on the master, else on the title or content layout.
  const logo = await logoOf(files, [
    [masterPath, master],
    ...[titleLayout, contentLayout].flatMap((l) => (l ? [[l.path, l.doc] as const] : [])),
  ]);
  const src: DesignSource = { files, master, masterPath, theme, cy, share, logo };
  const footerText = footerTextOf(titleLayout?.doc, master);

  return {
    design: {
      id: "new",
      name: name.slice(0, 100),
      logo: null,
      footer: (footerText ?? "").slice(0, 200),
      accent: theme.get("accent1") ?? "#0ea5e9",
      title: masterOf(src, titleLayout, "title"),
      content: masterOf(src, contentLayout, "content"),
    },
    logo: logo?.blob ?? null,
  };
}

/** A slide layout of the file: its part name and document. */
interface LayoutPart {
  path: string;
  doc: Document;
}

/** A placeholder found on a layout or the master: its element and its area as shares of the slide. */
interface Found {
  el: Element;
  area: DesignArea;
}

/** What one master of the design is read from: the file, its slide master, theme and slide height, and the logo. */
interface DesignSource {
  files: Files;
  master: Document;
  masterPath: string;
  theme: Map<string, string>;
  /** The slide height (EMU), for line widths. */
  cy: number;
  /** A box (EMU) as shares of the slide. */
  share: (b: Box) => DesignArea;
  logo: { target: string; blob: Blob } | null;
}

/** The layouts for title and content slides: the "title" one, and "obj", "tx" or any other for content. */
function layoutsOf(files: Files, masterPath: string) {
  const layouts = [...rels(files, masterPath).values()]
    .filter((r) => r.type.endsWith("/slideLayout"))
    .map((r) => ({ path: r.target, doc: xml(files, r.target) }))
    .filter((l): l is { path: string; doc: Document } => !!l.doc)
    .map((l) => ({ ...l, type: l.doc.documentElement.getAttribute("type") ?? "" }));
  const titleLayout = layouts.find((l) => l.type === "title") ?? layouts[0];
  const contentLayout =
    layouts.find((l) => l.type === "obj") ??
    layouts.find((l) => l.type === "tx") ??
    layouts.find((l) => l !== titleLayout) ??
    titleLayout;
  return { titleLayout, contentLayout };
}

/** The first picture of the parts (in their order) that the browser can store, with its file name in the pptx. */
async function logoOf(files: Files, parts: ReadonlyArray<readonly [string, Document]>) {
  for (const [part, doc] of parts) {
    for (const pic of topLevel(doc, "pic")) {
      const embed = deep(pic, A, "blip")?.getAttributeNS(R, "embed");
      const target = embed ? rels(files, part).get(embed)?.target : undefined;
      const blob =
        target && files[target] ? await asUploadable(files[target]!, target.split("/").pop() ?? "logo") : null;
      if (target && blob) return { target, blob };
    }
  }
  return null;
}

/** The text of the footer placeholder: the title layout's, else the master's. */
function footerTextOf(titleLayout: Document | undefined, master: Document) {
  return [titleLayout, master]
    .map((doc) =>
      doc ? [...doc.getElementsByTagNameNS(P, "sp")].find((e) => placeholderOf(e)?.type === "ftr") : undefined,
    )
    .map((el) =>
      el
        ? [...el.getElementsByTagNameNS(A, "t")]
            .map((t) => t.textContent ?? "")
            .join("")
            .trim()
        : "",
    )
    .find(Boolean);
}

/** One master of the design, from a layout over the slide master. */
function masterOf(src: DesignSource, layout: LayoutPart | undefined, role: "title" | "content"): DesignMaster {
  const fill = background([layout?.doc ?? null, src.master], src.theme) ?? "#ffffff";
  const shapes = designShapes(src, layout);
  const title =
    role === "title"
      ? (placeholderIn(src, layout, ["ctrTitle"]) ?? placeholderIn(src, layout, ["title"]))
      : placeholderIn(src, layout, ["title"]);
  const body =
    role === "title" ? placeholderIn(src, layout, ["subTitle"]) : placeholderIn(src, layout, ["body", "obj"]);
  const heading = readable(
    textColour(src.master, "titleStyle", title?.el, src.theme) ?? src.theme.get("tx1") ?? "#0f172a",
    fill,
  );
  const text = readable(
    textColour(src.master, "bodyStyle", body?.el, src.theme) ?? src.theme.get("tx1") ?? "#0f172a",
    fill,
  );
  return {
    fill,
    shapes: shapes.slice(0, 40),
    heading,
    text,
    align: alignOf(title?.el) === "center" ? "center" : "left",
    body: bodyArea(role, title, body),
    ...(role === "content" && title ? { title: title.area } : {}),
  };
}

/** Where a master's text goes: under the title and subtitle on title slides, the body placeholder on content ones. */
function bodyArea(role: "title" | "content", title: Found | null, body: Found | null): DesignArea {
  const fallback = role === "title" ? { x: 0.1, y: 0.25, w: 0.8, h: 0.5 } : { x: 0.056, y: 0.25, w: 0.888, h: 0.62 };
  return role === "title"
    ? title && body
      ? union(title.area, body.area)
      : (title?.area ?? fallback)
    : (body?.area ?? fallback);
}

/** A master's shapes: the master's (unless the layout hides them) and the layout's, then the footer and number. */
function designShapes(src: DesignSource, layout: LayoutPart | undefined): DesignShape[] {
  const docs = (layout ? [layout] : []).map((l) => ({ part: l.path, doc: l.doc }));
  const showMaster = layout?.doc.documentElement.getAttribute("showMasterSp") !== "0";
  const sources = [...(showMaster ? [{ part: src.masterPath, doc: src.master }] : []), ...docs];
  const shapes: DesignShape[] = [];
  for (const { part, doc } of sources) {
    for (const sp of topLevel(doc, "sp")) {
      const shape = outlineShape(src, sp);
      if (shape) shapes.push(shape);
    }
    for (const pic of topLevel(doc, "pic")) {
      const shape = logoShape(src, pic, part);
      if (shape) shapes.push(shape);
    }
  }
  const footer = placeholderIn(src, layout, ["ftr"]);
  if (footer) shapes.push(slideTextShape(src, footer, "footer"));
  const number = placeholderIn(src, layout, ["sldNum"]);
  if (number) shapes.push(slideTextShape(src, number, "number"));
  return shapes;
}

/** A rectangle or ellipse that is no placeholder, with its fill and outline; null for other shapes or blank ones. */
function outlineShape(src: DesignSource, sp: Element): DesignShape | null {
  if (placeholderOf(sp)) return null;
  const spPr = kid(sp, P, "spPr");
  const box = boxOf(spPr);
  const geom = kid(spPr, A, "prstGeom")?.getAttribute("prst") ?? "rect";
  if (!box || !["rect", "roundRect", "ellipse"].includes(geom)) return null;
  const solid = kid(spPr, A, "noFill") ? null : colourOf(kid(spPr, A, "solidFill"), src.theme);
  const ln = kid(spPr, A, "ln");
  const stroke = ln && !kid(ln, A, "noFill") ? colourOf(kid(ln, A, "solidFill"), src.theme) : null;
  if (geom === "ellipse" && (solid || stroke))
    return {
      type: "ellipse",
      ...src.share(box),
      fill: solid,
      stroke,
      line: stroke ? clamp(num(ln?.getAttribute("w"), 12700) / src.cy, 0, 1) : 0,
    };
  if (solid)
    return {
      type: "rect",
      ...src.share(box),
      fill: solid,
      ...(geom === "roundRect" ? { corners: [0.1, 0.1, 0.1, 0.1] as [number, number, number, number] } : {}),
    };
  return null;
}

/** The logo where this picture of a part shows it, aligned by its middle; null for any other picture. */
function logoShape(src: DesignSource, pic: Element, part: string): DesignShape | null {
  const embed = deep(pic, A, "blip")?.getAttributeNS(R, "embed");
  const box = boxOf(kid(pic, P, "spPr"));
  if (!src.logo || !box || (embed ? rels(src.files, part).get(embed)?.target : undefined) !== src.logo.target)
    return null;
  const area = src.share(box);
  const middle = area.x + area.w / 2;
  return {
    type: "logo",
    ...area,
    align: middle < 0.4 ? "left" : middle > 0.6 ? "right" : "center",
    plate: null,
  };
}

/** The footer or slide number in its placeholder's place, colour and alignment. */
function slideTextShape(src: DesignSource, found: Found, text: "footer" | "number"): DesignShape {
  return {
    type: "text",
    ...found.area,
    text,
    size: 0.022,
    color: textColour(src.master, "otherStyle", found.el, src.theme) ?? "#5a6a84",
    bold: text === "number",
    align: alignOf(found.el) ?? (text === "number" ? "right" : "left"),
  };
}

/** A placeholder's box and element: the layout's, else the master's. */
function placeholderIn(src: DesignSource, layout: LayoutPart | undefined, types: string[]): Found | null {
  for (const doc of [layout?.doc, src.master]) {
    const el = doc
      ? [...doc.getElementsByTagNameNS(P, "sp")].find((e) => types.includes(placeholderOf(e)?.type ?? ""))
      : undefined;
    const box = el ? boxOf(kid(el, P, "spPr")) : null;
    if (el && box) return { el, area: src.share(box) };
  }
  return null;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n * 10000) / 10000));

/** The shapes or pictures directly in a part's shape tree (groups are left out). */
function topLevel(doc: Document, name: "sp" | "pic"): Element[] {
  const tree = deep(deep(doc, P, "cSld"), P, "spTree");
  return kids(tree, P, name);
}

/** A placeholder's own text colour, else the master's for that kind of text. */
function textColour(
  master: Document,
  style: "titleStyle" | "bodyStyle" | "otherStyle",
  el: Element | null | undefined,
  theme: Map<string, string>,
): string | null {
  const own = el
    ? colourOf(deep(deep(el, A, "lvl1pPr"), A, "solidFill") ?? deep(deep(el, A, "rPr"), A, "solidFill"), theme)
    : null;
  return own ?? colourOf(deep(deep(deep(master, P, style), A, "lvl1pPr"), A, "solidFill"), theme);
}

function alignOf(el: Element | null | undefined): "left" | "center" | "right" | null {
  const algn = el ? (deep(el, A, "lvl1pPr")?.getAttribute("algn") ?? deep(el, A, "pPr")?.getAttribute("algn")) : null;
  return algn === "ctr" ? "center" : algn === "r" ? "right" : algn === "l" ? "left" : null;
}

const union = (a: DesignArea, b: DesignArea): DesignArea => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

const lightness = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

/** A text colour that can be read on the ground: the file's, else dark on light grounds and white on dark ones. */
const readable = (colour: string, ground: string) =>
  Math.abs(lightness(colour) - lightness(ground)) >= 0.35 ? colour : lightness(ground) < 0.45 ? "#ffffff" : "#0f172a";
