import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { teamsPackage } from "../src/msteams/package.js";

/** The entries of a ZIP with stored files, read from their local headers. */
function entries(zip: Buffer) {
  const out = new Map<string, Buffer>();
  for (let at = 0; zip.readUInt32LE(at) === 0x04034b50;) {
    const size = zip.readUInt32LE(at + 18),
      name = zip.readUInt16LE(at + 26),
      extra = zip.readUInt16LE(at + 28);
    out.set(
      zip.subarray(at + 30, at + 30 + name).toString(),
      zip.subarray(at + 30 + name + extra, at + 30 + name + extra + size),
    );
    at += 30 + name + extra + size;
  }
  return out;
}

describe("the Teams app package (ADR 0072)", () => {
  it("has the manifest, the German texts and two icons of the right size", () => {
    const zip = teamsPackage({
      appId: "6f2c5a1e-1b1d-4c4e-9a7a-0d2b9f1c3e55",
      version: 3,
      clientId: "c-1",
      organisation: "Acme",
      product: "Test Academy",
      apiUrl: "https://api.academy.test",
      webUrl: "https://academy.test",
    });
    const files = entries(zip);
    expect([...files.keys()]).toEqual(["manifest.json", "de.json", "color.png", "outline.png"]);
    const manifest = JSON.parse(files.get("manifest.json")!.toString());
    expect(manifest).toMatchObject({
      version: "1.0.3",
      id: "6f2c5a1e-1b1d-4c4e-9a7a-0d2b9f1c3e55",
      validDomains: ["api.academy.test", "academy.test"],
      webApplicationInfo: { id: "c-1", resource: "api://api.academy.test/c-1" },
      localizationInfo: { additionalLanguages: [{ languageTag: "de", file: "de.json" }] },
      // The operator's product name (ADR 0500).
      developer: { name: "Test Academy" },
      name: { short: "Test Academy", full: "Test Academy for Acme" },
    });
    expect(manifest.description.short.length).toBeLessThanOrEqual(80);
    const german = JSON.parse(files.get("de.json")!.toString());
    expect(german["staticTabs[0].name"]).toBe("Meine Schulungen");
    expect([german["name.short"], german["name.full"]]).toEqual(["Test Academy", "Test Academy für Acme"]);
    expect(manifest.bots).toBeUndefined();
    expect(manifest.description.full).not.toContain("AI assistant");
    for (const [name, size] of [
      ["color.png", 192],
      ["outline.png", 32],
    ] as const) {
      const png = files.get(name)!;
      expect(png.subarray(1, 4).toString()).toBe("PNG");
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
      const idat = png.indexOf("IDAT");
      const pixels = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
      expect(pixels.length).toBe((size * 4 + 1) * size);
    }
    // The outline icon is white on transparent, as Teams requires.
    const outline = inflateSync(files.get("outline.png")!.subarray(files.get("outline.png")!.indexOf("IDAT") + 4));
    const alphas = new Set<number>();
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        const at = y * (32 * 4 + 1) + 1 + x * 4;
        alphas.add(outline[at + 3]!);
        if (outline[at + 3]) expect([outline[at], outline[at + 1], outline[at + 2]]).toEqual([255, 255, 255]);
      }
    expect([...alphas].sort()).toEqual([0, 255]);
  });

  it("with the bot, says it is an AI assistant (Art. 50 (1) AI Act), in English and German", () => {
    const files = entries(
      teamsPackage({
        appId: "6f2c5a1e-1b1d-4c4e-9a7a-0d2b9f1c3e55",
        version: 4,
        clientId: "c-1",
        organisation: "Acme",
        product: "Test Academy",
        apiUrl: "https://api.academy.test",
        webUrl: "https://academy.test",
        bot: true,
      }),
    );
    const manifest = JSON.parse(files.get("manifest.json")!.toString());
    const german = JSON.parse(files.get("de.json")!.toString());
    const help = manifest.bots[0].commandLists[0].commands[0];
    expect(help.description).toMatch(/^AI assistant/);
    expect(help.description.length).toBeLessThanOrEqual(128);
    expect(manifest.description.full).toContain("an AI assistant answers");
    expect(german["bots[0].commandLists[0].commands[0].description"]).toMatch(/^KI-Assistent/);
    expect(german["bots[0].commandLists[0].commands[0].description"].length).toBeLessThanOrEqual(128);
    expect(german["description.full"]).toContain("ein KI-Assistent");
  });
});
