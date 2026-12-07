/** Golden PowerPoint imports through the deck and design entry points used by the Studio. */
import { createRequire } from "node:module";
import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { pptxToDeck } from "./pptx";
import { pptxToDesign } from "./pptx-design";

// The API workspace already declares and pins this XML DOM. Use it only in the Node test environment.
const apiRequire = createRequire(new URL("../../../api/package.json", import.meta.url));
beforeAll(() => {
  vi.stubGlobal("DOMParser", apiRequire("@xmldom/xmldom").DOMParser);
});
afterAll(() => {
  vi.unstubAllGlobals();
});

const p = "http://schemas.openxmlformats.org/presentationml/2006/main";
const a = "http://schemas.openxmlformats.org/drawingml/2006/main";
const r = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const ns = `xmlns:p="${p}" xmlns:a="${a}" xmlns:r="${r}"`;
const box = '<a:xfrm><a:off x="1600000" y="900000"/><a:ext cx="8000000" cy="1800000"/></a:xfrm>';
const ground = '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="173352"/></a:solidFill></p:bgPr></p:bg>';

/** Package relationships are relative to the owning part, including links up from slides and layouts. */
function relationships(entries: [string, string, string][]) {
  return `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${entries
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="${r}/${type}" Target="${target}"/>`)
    .join("")}</Relationships>`;
}
function slide(title: string) {
  return `<p:sld ${ns}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${box}</p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:rPr b="1"/><a:t>${title}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
}

/** Two slides in presentation order, a master background, and one shape shared by both design roles. */
function presentation() {
  const shape = `<p:sp><p:spPr>${box}<a:prstGeom prst="rect"/><a:solidFill><a:srgbClr val="B44D29"/></a:solidFill></p:spPr></p:sp>`;
  const parts: Record<string, string> = {
    "_rels/.rels": relationships([["presentation", "officeDocument", "ppt/presentation.xml"]]),
    "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>${[
      ["presentation", "presentation.main"],
      ["slides/slide1", "slide"],
      ["slides/slide2", "slide"],
      ["slideMasters/slideMaster1", "slideMaster"],
      ["slideLayouts/slideLayout1", "slideLayout"],
    ]
      .map(
        ([part, kind]) =>
          `<Override PartName="/ppt/${part}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.${kind}+xml"/>`,
      )
      .join("")}</Types>`,
    "ppt/presentation.xml": `<p:presentation ${ns}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="master"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="257" r:id="two"/><p:sldId id="256" r:id="one"/></p:sldIdLst><p:sldSz cx="16000000" cy="9000000"/></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": relationships([
      ["one", "slide", "slides/slide1.xml"],
      ["two", "slide", "slides/slide2.xml"],
      ["master", "slideMaster", "slideMasters/slideMaster1.xml"],
    ]),
    "ppt/slides/slide1.xml": slide("Résumé"),
    "ppt/slides/slide2.xml": slide("Opening"),
    "ppt/slideLayouts/slideLayout1.xml": `<p:sldLayout ${ns} type="obj"><p:cSld><p:spTree/></p:cSld></p:sldLayout>`,
    "ppt/slideMasters/slideMaster1.xml": `<p:sldMaster ${ns}><p:cSld>${ground}<p:spTree>${shape}</p:spTree></p:cSld></p:sldMaster>`,
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": relationships([
      ["master", "slideMaster", "../slideMasters/slideMaster1.xml"],
    ]),
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": relationships([
      ["layout", "slideLayout", "../slideLayouts/slideLayout1.xml"],
    ]),
  };
  for (const n of [1, 2])
    parts[`ppt/slides/_rels/slide${n}.xml.rels`] = relationships([
      ["layout", "slideLayout", "../slideLayouts/slideLayout1.xml"],
    ]);
  return new Blob([
    new Uint8Array(zipSync(Object.fromEntries(Object.entries(parts).map(([name, value]) => [name, strToU8(value)])))),
  ]);
}

it("imports slide order, titles, inherited backgrounds and text positions into the deck", async () => {
  const skipped = vi.fn();
  const deck = await pptxToDeck(presentation(), vi.fn(), undefined, undefined, skipped);
  const frames = deck.items.filter((item) => item.type === "frame");
  expect(deck.path).toEqual(frames.map((frame) => frame.id));
  expect(frames.map(({ title, x, y, w, h, fill }) => [title, x, y, w, h, fill])).toEqual([
    ["Opening", 0, 0, 1600, 900, "#173352"],
    ["Résumé", 1800, 0, 1600, 900, "#173352"],
  ]);
  const text = deck.items.filter((item) => item.type === "text");
  expect(text.map(({ text, parent, x, y, w, h }) => [text, parent, x, y, w, h])).toEqual([
    ["Opening", frames[0]!.id, 160, 90, 800, 180],
    ["Résumé", frames[1]!.id, 1960, 90, 800, 180],
  ]);
  expect(skipped).toHaveBeenCalledWith({ items: 0, pictures: 0 });
});

it("imports the slide master's fill and scaled shape into title and content designs", async () => {
  const { design, logo } = await pptxToDesign(presentation(), "Training deck");
  expect(design.name).toBe("Training deck");
  expect(logo).toBeNull();
  for (const role of [design.title, design.content]) {
    expect(role.fill).toBe("#173352");
    expect(role.shapes).toEqual([{ type: "rect", x: 0.1, y: 0.1, w: 0.5, h: 0.2, fill: "#b44d29" }]);
  }
});

it("refuses a ZIP that contains no presentation in either entry point", async () => {
  const empty = new Blob([new Uint8Array(zipSync({ "other.xml": strToU8("<other/>") }))]);
  await expect(pptxToDeck(empty, vi.fn())).rejects.toThrow("not a .pptx file");
  await expect(pptxToDesign(empty, "Empty")).rejects.toThrow("not a .pptx file");
});
