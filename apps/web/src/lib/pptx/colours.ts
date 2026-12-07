/**
 * Colours of a .pptx: the theme's named colours, fills given directly or by scheme name, and the
 * text colour that stays readable on a slide's background.
 */
import { A, deep, rels, relOfType, xml, type Files } from "./xml";

/** Theme colours by name (accent1, dk1, …), for colours given as scheme references. */
export function themeColours(files: Files, master: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  const theme = master ? relOfType(rels(files, master), "/theme") : undefined;
  const scheme = theme ? deep(xml(files, theme), A, "clrScheme") : null;
  for (const c of scheme ? [...scheme.children] : []) {
    const v = deep(c, A, "srgbClr")?.getAttribute("val") ?? deep(c, A, "sysClr")?.getAttribute("lastClr");
    if (v) out.set(c.localName, `#${v.toLowerCase()}`);
  }
  for (const [alias, name] of [
    ["tx1", "dk1"],
    ["bg1", "lt1"],
    ["tx2", "dk2"],
    ["bg2", "lt2"],
  ] as const) {
    const v = out.get(name);
    if (v) out.set(alias, v);
  }
  return out;
}

/** The colour of a fill-like element (solidFill, a colour element), or null. */
export function colourOf(el: Element | null, theme: Map<string, string>): string | null {
  if (!el) return null;
  const srgb = deep(el, A, "srgbClr")?.getAttribute("val");
  if (srgb && /^[0-9a-fA-F]{6}$/.test(srgb)) return `#${srgb.toLowerCase()}`;
  const scheme = deep(el, A, "schemeClr")?.getAttribute("val");
  return scheme ? (theme.get(scheme) ?? null) : null;
}

/** Text without a colour of its own: dark on light slides, white on dark ones. */
export function baseTextColour(fill: string | null): string {
  const hex = fill && /^#[0-9a-f]{6}$/i.test(fill) ? fill : "#ffffff";
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 0.45 ? "#ffffff" : "#0f172a";
}
