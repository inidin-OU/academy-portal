import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { CREATIVE_MERMAID_MAX_EDGES, CREATIVE_MERMAID_MAX_SOURCE, CREATIVE_MERMAID_RENDERER } from "@academy/contracts";

const require = createRequire(import.meta.url);
describe("Mermaid renderer", () => {
  it("records the installed renderer version and the sandbox limits", () => {
    expect(require("mermaid/package.json").version).toBe(CREATIVE_MERMAID_RENDERER);
    const page = readFileSync(new URL("../../public/mermaid/render.html", import.meta.url), "utf8");
    expect(page).toContain('securityLevel: "strict"');
    expect(page).toContain(`maxTextSize: ${CREATIVE_MERMAID_MAX_SOURCE}`);
    expect(page).toContain(`maxEdges: ${CREATIVE_MERMAID_MAX_EDGES}`);
    expect(page).toContain("event.source !== parent");
  });
});
