/**
 * What belongs to a slide as a whole rather than to one of its shapes: its background colour and its
 * speaker notes.
 */
import { colourOf } from "./colours";
import { A, deep, kid, P, placeholderOf, relOfType, xml, type Files, type Rel } from "./xml";

/** The slide's background colour, from the slide, its layout or its master. */
export function background(docs: (Document | null)[], theme: Map<string, string>): string | null {
  for (const doc of docs) {
    const bg = deep(doc, P, "bg");
    if (!bg) continue;
    const c = colourOf(kid(kid(bg, P, "bgPr"), A, "solidFill"), theme) ?? colourOf(kid(bg, P, "bgRef"), theme);
    if (c) return c;
  }
  return null;
}

/** The speaker notes' text. */
export function notesOf(files: Files, slideRels: Map<string, Rel>): string {
  const target = relOfType(slideRels, "/notesSlide");
  const doc = target ? xml(files, target) : null;
  if (!doc) return "";
  for (const sp of doc.getElementsByTagNameNS(P, "sp")) {
    if (placeholderOf(sp)?.type !== "body") continue;
    return [...sp.getElementsByTagNameNS(A, "p")]
      .map((p) => [...p.getElementsByTagNameNS(A, "t")].map((t) => t.textContent ?? "").join(""))
      .join("\n")
      .trim()
      .slice(0, 5000);
  }
  return "";
}
