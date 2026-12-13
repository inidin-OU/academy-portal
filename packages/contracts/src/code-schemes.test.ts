// Code block colours (ADR 0592): every colour of both schemes reads on its ground.
import { describe, expect, it } from "vitest";
import { contrast } from "./branding";
import { CODE_SCHEMES, codeLook } from "./code-schemes";

describe("code schemes", () => {
  it.each(["dark", "light"] as const)("%s: code reads on the block, the bar's words on the bar", (scheme) => {
    const s = CODE_SCHEMES[scheme];
    for (const c of ["fg", "comment", "keyword", "string", "atom", "def", "type", "meta", "regexp", "invalid"] as const)
      expect(contrast(s[c], s.bg), c).toBeGreaterThanOrEqual(4.5);
    expect(contrast(s.barFg, s.bar)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(s.fg, s.select)).toBeGreaterThanOrEqual(4.5);
  });

  it("names the variables as the stylesheet does", () => {
    expect(codeLook("light")).toMatchObject({ "--course-code-bg": "#f8fafc", "--course-code-bar-fg": "#334155" });
  });
});
