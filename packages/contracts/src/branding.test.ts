import { describe, expect, it } from "vitest";
import { SaveBranding, brandPalette, contrast, inkOn } from "./branding";

const base = { enabled: true, title: "Acme", primaryColor: "#254166", welcome: "", emailFooter: "" };
const palette = (p: Partial<Parameters<typeof brandPalette>[0] & object>) =>
  brandPalette({ enabled: true, primaryColor: "#254166", accentColor: null, navColor: null, headerColor: null, ...p });

describe("organisation look (ADR 0403)", () => {
  it("takes hex colours only and keeps older clients' optional colours unset", () => {
    expect(SaveBranding.parse(base)).not.toHaveProperty("accentColor");
    expect(SaveBranding.parse({ ...base, accentColor: "#FF8800", navColor: null }).accentColor).toBe("#ff8800");
    for (const bad of ["red", "#fff", "#12345g", "url(x)", "#123456;color:red"]) {
      expect(SaveBranding.safeParse({ ...base, accentColor: bad }).success, bad).toBe(false);
      expect(SaveBranding.safeParse({ ...base, navColor: bad }).success, bad).toBe(false);
    }
  });
  it("needs readable text on the menu and header surfaces", () => {
    expect(SaveBranding.safeParse({ ...base, navColor: "#0b1f3a", headerColor: "#f5f0e6" }).success).toBe(true);
    // A middle grey reaches 4.5:1 neither with white nor with dark text.
    expect(SaveBranding.safeParse({ ...base, navColor: "#6e7a7a" }).success).toBe(false);
    expect(SaveBranding.safeParse({ ...base, headerColor: "#6e7a7a" }).success).toBe(false);
  });
  it("sets nothing while the look is off", () => {
    expect(brandPalette(null)).toEqual({});
    expect(palette({ enabled: false, accentColor: "#ff8800" })).toEqual({});
  });
  it("keeps every derived text colour readable", () => {
    for (const accentColor of ["#ffd400", "#00e5ff", "#ff8800", "#1fb5b0", "#7a00ff"]) {
      const v = palette({ accentColor });
      expect(v["--color-teal-500"]).toBe(accentColor);
      expect(contrast(v["--color-teal-700"]!, "#ffffff"), accentColor).toBeGreaterThanOrEqual(4.5);
      expect(contrast(v["--color-teal-600"]!, "#ffffff"), accentColor).toBeGreaterThanOrEqual(3);
    }
    const v = palette({});
    expect(contrast(v["--color-brand-500"]!, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(v).not.toHaveProperty("--color-teal-500");
    expect(v).not.toHaveProperty("--nav-bg");
  });
  it("picks text that reads on the menu and the header", () => {
    for (const bg of ["#0b1f3a", "#f5f0e6", "#7a0019", "#ffffff", "#2d6a4f", "#3b4cdf", "#c2410c", "#fde68a"]) {
      expect(SaveBranding.safeParse({ ...base, navColor: bg }).success, bg).toBe(true);
      const v = palette({ navColor: bg, headerColor: bg });
      for (const part of ["nav", "head"]) {
        expect(v[`--${part}-fg`]).toBe(inkOn(bg));
        expect(contrast(v[`--${part}-fg`]!, bg), bg).toBeGreaterThanOrEqual(4.5);
        expect(contrast(v[`--${part}-muted`]!, bg), bg).toBeGreaterThanOrEqual(4.5);
        expect(contrast(v[`--${part}-strong`]!, bg), bg).toBeGreaterThanOrEqual(4.5);
        for (const tone of ["on", "hover"])
          expect(contrast(v[`--${part}-strong`]!, v[`--${part}-${tone}`]!), bg + tone).toBeGreaterThanOrEqual(4.5);
      }
    }
    // Separator lines follow the menu's colour.
    expect(palette({ navColor: "#0b1f3a" })["--nav-line"]).not.toBe(palette({ navColor: "#f5f0e6" })["--nav-line"]);
    // On a dark menu the dark primary colour gives way to white.
    expect(palette({ navColor: "#0b1f3a" })["--nav-strong"]).toBe("#ffffff");
    expect(palette({ navColor: "#ffffff" })["--nav-strong"]).toBe("#254166");
  });
  it("keeps the text readable on highlights of every surface it accepts, also right at the limit", () => {
    const bad: string[] = [];
    // Colours across the cube, and the greys and tints at the limit where the tint used to fail.
    const surfaces = ["#49807c", "#4d837f", "#5a7f7f", "#7a6f8f"];
    for (let g = 0x60; g <= 0x90; g++) surfaces.push("#" + g.toString(16).repeat(3));
    for (let n = 0; n < 0x1000000; n += 19997) surfaces.push("#" + n.toString(16).padStart(6, "0"));
    for (const bg of surfaces) {
      if (!SaveBranding.safeParse({ ...base, navColor: bg }).success) continue;
      for (const primaryColor of ["#254166", "#0000ff", "#767676"]) {
        const v = palette({ primaryColor, navColor: bg });
        for (const tone of ["on", "hover"]) {
          if (contrast(v["--nav-fg"]!, v[`--nav-${tone}`]!) < 4.5) bad.push(`${bg} fg on ${tone}`);
          if (contrast(v["--nav-strong"]!, v[`--nav-${tone}`]!) < 4.5)
            bad.push(`${bg} ${primaryColor} strong on ${tone}`);
        }
      }
    }
    expect(bad).toEqual([]);
  }, 60_000);
});
