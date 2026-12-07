/**
 * Whether an address from outside (an LMS, a document) is a web page the app may send the browser
 * to: http(s) only, so a `javascript:` or `data:` address never runs on the app's origin.
 */
export function isWebAddress(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

/** Media types a browser shows without running anything in them; the API sends the same set inline. */
const VIEWABLE = ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain"];

/**
 * Whether a file fetched from outside may open in a tab of its own. A `blob:` address belongs to the
 * app's origin, so HTML or SVG opened that way would run with the app's rights.
 */
export const isViewableType = (type: string) => VIEWABLE.includes(type.split(";")[0]!.trim().toLowerCase());
