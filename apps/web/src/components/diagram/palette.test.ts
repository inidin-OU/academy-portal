import { describe, expect, it } from "vitest";
import { academyDesign, academyDesignIds, contrast, pageOf, type PageStyle } from "@academy/contracts";
import { PALETTE, coursePalette } from "./palette";

/** A dark design: light text on a dark surface, a light accent. */
const dark: PageStyle = {
  ...pageOf(academyDesign("academy-navy")),
  ground: "#020617",
  surface: "#0f172a",
  text: "#e2e8f0",
  heading: "#f8fafc",
  line: "#334155",
  primary: "#60a5fa",
  accent: "#fbbf24",
};

/** Diagrams in a course take its colours, and every node's text stays readable (ADR 0598). */
describe("coursePalette", () => {
  const pages = [...academyDesignIds.map((id) => pageOf(academyDesign(id))), dark];
  it.each(pages.map((p, i) => [i, p] as const))("design %i: every node's text reads at 4.5:1", (_i, page) => {
    const palette = coursePalette(page);
    for (const [name, c] of Object.entries(palette))
      expect(contrast(c.text, c.fill), `${name}: ${c.text} on ${c.fill}`).toBeGreaterThanOrEqual(4.5);
  });

  it("draws white as the design's surface and teal as its accent; warning colours stay", () => {
    const palette = coursePalette(dark);
    expect(palette.white.fill).toBe(dark.surface);
    expect(palette.teal.fill).toBe(dark.accent);
    expect(palette.amber).toEqual(PALETTE.amber);
  });
});
