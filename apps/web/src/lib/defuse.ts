import { isWebAddress } from "./web-address";

/** The parts of a DOM element `defuse` touches (an interface of its own, so it is testable without a browser). */
export interface DefusableElement {
  readonly localName: string;
  readonly attributes: ArrayLike<{ readonly name: string; readonly value: string }>;
  removeAttribute(name: string): void;
  setAttribute(name: string, value: string): void;
  remove(): void;
  querySelectorAll(selectors: string): ArrayLike<DefusableElement>;
}

/** Elements that run or load active content; a document preview never needs them. */
const ACTIVE = "script, iframe, frame, object, embed, applet, form, base, meta, link, foreignObject";
/** Attributes that hold an address the browser follows or loads. */
const ADDRESSES = new Set(["href", "xlink:href", "src", "action", "formaction", "srcdoc", "data", "poster"]);

/**
 * Makes HTML that a library rendered from an uploaded document harmless to show on the app's origin:
 * no scripts or embedded frames, no event handlers, and links only to web pages, opened in a tab of
 * their own (docx-preview copies a document's link targets as they are).
 * Pictures may keep `blob:` and `data:` image addresses, which can't run script.
 */
export function defuse(root: DefusableElement) {
  for (const el of Array.from(root.querySelectorAll(ACTIVE))) el.remove();
  for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
    for (const { name, value } of Array.from(el.attributes)) {
      const n = name.toLowerCase();
      if (n.startsWith("on")) el.removeAttribute(name);
      else if (ADDRESSES.has(n) && !allowedAddress(el.localName, n, value)) el.removeAttribute(name);
    }
    if (el.localName === "a" && Array.from(el.attributes).some((a) => a.name.toLowerCase() === "href")) {
      el.setAttribute("target", "_blank");
      el.setAttribute("rel", "noopener noreferrer");
    }
  }
}

function allowedAddress(element: string, attribute: string, value: string): boolean {
  const v = value.trim();
  if (element === "img" && attribute === "src")
    return /^(blob:|data:image\/(png|jpe?g|gif|webp|bmp);)/i.test(v) || isWebAddress(v);
  if (attribute === "href" || attribute === "xlink:href")
    return v.startsWith("#") || isWebAddress(v) || /^mailto:/i.test(v);
  return false;
}
