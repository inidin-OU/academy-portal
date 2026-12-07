import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { configDoc, configDocPath, helperSettings, HELPERS, settings } from "../scripts/config-doc.js";

const source = readFileSync(fileURLToPath(new URL("../src/config.ts", import.meta.url)), "utf8");
/** config.ts and the parts its loader assembles the configuration from (config-*.ts), read as text. */
const srcDir = fileURLToPath(new URL("../src/", import.meta.url));
const parts = readdirSync(srcDir).filter((f) => /^config(-[a-z0-9-]+)?\.ts$/.test(f));
const example = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

describe("configuration reference", () => {
  it("lists every setting as config.ts has it (regenerate with config:doc)", () => {
    expect(readFileSync(configDocPath, "utf8").replace(/\r\n/g, "\n")).toBe(configDoc(source));
  });

  it("knows every setting the loader's parts read (config-*.ts) from the schema in config.ts", () => {
    const names = new Set(settings(source).map((s) => s.name));
    // Named here so that the impact map's path rule picks this test when one of them changes; a new part joins
    // the list.
    expect(parts.sort()).toEqual([
      "config-addresses.ts",
      "config-ai.ts",
      "config-c2pa.ts",
      "config-files.ts",
      "config-host-move.ts",
      "config-lab-nodes.ts",
      "config-labs.ts",
      "config-live.ts",
      "config-providers.ts",
      "config-server.ts",
      "config.ts",
    ]);
    for (const part of parts) {
      const text = readFileSync(srcDir + part, "utf8");
      const read = [
        ...text.matchAll(/\b(?:parsed|env)\.([A-Z][A-Z0-9_]+)\b/g),
        // The settings a part declares it reads (its interface) and the schema's own keys.
        ...text.matchAll(/^\s+([A-Z][A-Z0-9_]+)\??:/gm),
      ].map((m) => m[1]!);
      expect(read.length, part).toBeGreaterThan(0);
      for (const name of read) expect(names.has(name), `${part} reads ${name}`).toBe(true);
    }
  });

  it("lists every setting the helper programs read, each from its own file", () => {
    for (const h of HELPERS) {
      const read = helperSettings(readFileSync(fileURLToPath(new URL(`../${h.file}`, import.meta.url)), "utf8"));
      expect(read.length, h.file).toBeGreaterThan(0);
      expect(h.settings.map(([name]) => name).sort(), h.file).toEqual(read);
    }
  });

  it("names every setting a server needs for its security in the server example", () => {
    const server = example("../../../deploy/api.env.example");
    const needed = [
      "JWT_SECRET",
      "JWT_TTL",
      "KMS_MASTER_KEY",
      "CONSOLE_KMS_KEY",
      "IDENTITY_PEPPER",
      "AUTH_MODE",
      "CORS_ORIGINS",
      "CONNECTOR_HOST_SECRET",
      "SCORM_CONTENT_URL",
      "MAX_UPLOAD_BYTES",
    ];
    const names = settings(source).map((s) => s.name);
    for (const name of needed) {
      expect(names).toContain(name);
      expect(server, name).toMatch(new RegExp(`^#? ?${name}=`, "m"));
    }
  });
});
