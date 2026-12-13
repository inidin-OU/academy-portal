/** Course designs (ADR 0590): the Academy's page parts, the derived page part, and the variables a room gets. */
import { describe, expect, it } from "vitest";
import { contrast } from "./branding";
import { derivedPage, pageLook, pageOf, withPage } from "./course-designs";
import { PageStyle } from "./page-style";
import { academyDesign, academyDesignIds, SlideDesign } from "./slide-designs";

describe("course designs", () => {
  it("gives every Academy design a page part that reads well", () => {
    for (const id of academyDesignIds) expect(PageStyle.safeParse(academyDesign(id).page).success).toBe(true);
  });

  it("keeps Navy's pages the platform's own look", () => {
    const vars = pageLook(pageOf(academyDesign("academy-navy")));
    expect(vars["--course-ground"]).toBe("#f4f7fb");
    expect(vars["--course-surface"]).toBe("#ffffff");
    expect(vars["--course-text"]).toBe("#142c50");
    expect(vars["--course-head"]).toBe("#ffffff");
    expect(vars["--color-brand-600"]).toBe("#1a3865");
    expect(vars["--course-backdrop"]).toBeUndefined();
  });

  it("refuses colours that don't read", () => {
    const page = { ...academyDesign("academy-navy").page!, text: "#f0f0f0" };
    const r = PageStyle.safeParse(page);
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.path[0])).toContain("text");
  });

  it("derives a readable page part for a design without one, also from dark slides", () => {
    const dark = SlideDesign.parse({
      ...academyDesign("academy-clear"),
      id: "own",
      page: undefined,
      content: { ...academyDesign("academy-clear").content, fill: "#101820", text: "#202830", heading: "#ffcc00" },
    });
    const page = derivedPage(dark);
    expect(PageStyle.safeParse(page).success).toBe(true);
    expect(contrast(page.text, page.surface)).toBeGreaterThanOrEqual(4.5);
    expect(withPage(dark).page).toEqual(page);
  });

  it("puts the title on a band with readable text, and draws the pattern in the accent", () => {
    const vars = pageLook(pageOf(academyDesign("academy-light")), "https://api.example");
    expect(vars["--course-head"]).toBe("#1a3865");
    expect(contrast(vars["--course-head-muted"]!, vars["--course-head"]!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(vars["--course-muted"]!, vars["--course-surface"]!)).toBeGreaterThanOrEqual(4.5);
    expect(vars["--course-backdrop"]).toContain("radial-gradient");
  });

  it("veils a picture and loads it from the API", () => {
    const page = PageStyle.parse({
      ...academyDesign("academy-navy").page,
      backdrop: {
        kind: "picture",
        url: "/v1/slide-design-logos/00000000-0000-0000-0000-000000000000/abcdefghijklmnop.jpg",
      },
      cards: "flat",
    });
    const vars = pageLook(page, "https://api.example");
    expect(vars["--course-backdrop"]).toContain('url("https://api.example/v1/slide-design-logos/');
    expect(vars["--course-backdrop"]).toContain("linear-gradient(rgb(244 247 251 / 0.82)");
    expect(vars["--course-shadow"]).toBe("none");
    expect(vars["--course-card-line"]).toBe("transparent");
  });
});
