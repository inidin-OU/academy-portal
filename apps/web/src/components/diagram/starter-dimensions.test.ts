/** Checks template geometry through the same starter entry point used by the diagram editor. */
import { describe, expect, it } from "vitest";
import { starterDoc } from "./look";

const translate = (key: string) => key;

describe("diagram starter dimensions", () => {
  it("centres flow steps using the default dimensions of each shape", () => {
    const { nodes } = starterDoc("flow", translate, "en");
    expect(nodes.find((node) => node.id === "start")).toMatchObject({ shape: "pill", w: 170, h: 48, x: 215, y: 16 });
    expect(nodes.find((node) => node.id === "d")).toMatchObject({ shape: "diamond", w: 190, h: 100, x: 205, y: 240 });
  });

  it("keeps explicit org chart dimensions when centring a team lead", () => {
    const { nodes } = starterDoc("org", translate, "en");
    expect(nodes.find((node) => node.id === "lead")).toMatchObject({ shape: "rect", w: 200, h: 56, x: 300, y: 32 });
  });
});
