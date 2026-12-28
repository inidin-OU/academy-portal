/**
 * The colours diagram nodes are drawn in: the Academy's own, and in a course the same names in the course design's
 * colours (ADR 0598), so a diagram in a lesson or a quiz looks like the course around it. Small on purpose: the
 * lesson room provides the palette without loading the diagram editor.
 */
import { createContext } from "react";
import { contrast, inkOn, mix, type DiagramColor, type PageStyle } from "@academy/contracts";

type Colours = { fill: string; stroke: string; text: string };

/** Fill, border and text of each node colour: the Academy's navy and teal, plus soft tints. */
export const PALETTE: Record<DiagramColor, { fill: string; stroke: string; text: string }> = {
  white: { fill: "#ffffff", stroke: "#cdd7e4", text: "#1b2a44" },
  navy: { fill: "#1a3865", stroke: "#1a3865", text: "#ffffff" },
  teal: { fill: "#0e8c88", stroke: "#0e8c88", text: "#ffffff" },
  navySoft: { fill: "#eef3fa", stroke: "#9db5d9", text: "#1b2a44" },
  tealSoft: { fill: "#e6f7f6", stroke: "#86d1cc", text: "#0b4f4d" },
  amber: { fill: "#fdf3e1", stroke: "#e7c387", text: "#5c3d0a" },
  rose: { fill: "#fcebea", stroke: "#ebb1ac", text: "#6b1f1a" },
  violet: { fill: "#f1edfb", stroke: "#c6b6ee", text: "#3b2a73" },
  slate: { fill: "#eef2f7", stroke: "#b8c4d4", text: "#34425a" },
  sticky: { fill: "#fff4b8", stroke: "#e5cf5f", text: "#4a3f06" },
};

/** Text on a fill: the design's text colour when it reads well enough there (4.5:1), else black or white. */
const textOn = (fill: string, text: string) => (contrast(text, fill) >= 4.5 ? text : inkOn(fill));

/** A strong colour as a node: filled with it, its text black or white. */
const strong = (c: string): Colours => ({ fill: c, stroke: c, text: inkOn(c) });

/** A soft tint of a colour as a node, on the design's surface. */
const tint = (c: string, page: PageStyle): Colours => {
  const fill = mix(c, page.surface, 0.1);
  return { fill, stroke: mix(c, page.surface, 0.45), text: textOn(fill, page.text) };
};

/**
 * The palette in a course's design: white, navy and teal (and their soft tints) become the design's surface,
 * heading colour and accent; the other colours keep their meaning (warning, sticky note) and stay as they are.
 */
export function coursePalette(page: PageStyle): Record<DiagramColor, Colours> {
  return {
    ...PALETTE,
    white: { fill: page.surface, stroke: page.line, text: textOn(page.surface, page.text) },
    navy: strong(page.heading),
    teal: strong(page.accent),
    navySoft: tint(page.primary, page),
    tealSoft: tint(page.accent, page),
  };
}

/** The palette the diagrams below draw with: the Academy's, unless a course room gives its own. */
export const DiagramPalette = createContext<Record<DiagramColor, Colours>>(PALETTE);
