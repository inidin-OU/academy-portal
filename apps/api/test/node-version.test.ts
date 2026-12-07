import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript in the repository's scripts folder, without type declarations
import { COREPACK } from "../../../scripts/release/pins.mjs";
import { envBase } from "../src/labs/environments/catalog.js";
import { shellText } from "./shell-text.js";

/**
 * One Node line for the whole product (ADR 0441): the servers' pin, CI's .nvmrc, the engines, the build
 * targets and every image name the same major version, and corepack (which Node no longer ships) the
 * same version everywhere it is installed.
 */

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (p: string) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const pinned = /^NODE_VERSION=(\d+)\.\d+\.\d+$/m.exec(read("deploy/node-release.env"))![1]!;
const dirs = (p: string) =>
  readdirSync(join(root, p), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => `${p}/${d.name}`);

describe("the Node line", () => {
  it("is the servers' major in .nvmrc (exactly, ADR 0525) and the engines", () => {
    expect(read(".nvmrc").trim()).toMatch(new RegExp(`^${pinned}\\.\\d+\\.\\d+$`));
    expect(read(".nvmrc").trim()).toBe(JSON.parse(read("versions.json")).node);
    expect(JSON.parse(read("package.json")).engines.node).toBe(`>=${pinned}`);
  });

  it("is every build's target and every image's base", () => {
    for (const dir of [...dirs("apps"), ...dirs("connectors")]) {
      let tsup = "";
      try {
        tsup = read(`${dir}/tsup.config.ts`);
      } catch {
        continue;
      }
      for (const m of tsup.matchAll(/target: "node(\d+)"/g)) expect(m[1], dir).toBe(pinned);
    }
    const images = [
      ...dirs("connectors").map((d) => `${d}/Dockerfile`),
      "deploy/docker/Dockerfile",
      "infra/lab-images/javascript/Dockerfile",
    ];
    for (const file of images) {
      let text = "";
      try {
        text = read(file);
      } catch {
        continue;
      }
      for (const m of text.matchAll(/^FROM node:(\d+)/gm)) expect(m[1], file).toBe(pinned);
    }
    for (const m of read("deploy/install-c2pa.sh").matchAll(/image=node:(\d+)/g)) expect(m[1]).toBe(pinned);
  });

  it("keeps the lab's JavaScript base under its new name and its old one", () => {
    expect(envBase(`node-${pinned}`)?.version).toBe(pinned);
    expect(envBase("node-22")?.key).toBe(`node-${pinned}`);
  });
});

describe("corepack (Node ships none since 25)", () => {
  it("is installed from npm at one version in CI, install.sh and the Dockerfiles", () => {
    expect(COREPACK).toMatch(/^\d+\.\d+\.\d+$/);
    const places = [
      ".gitea/workflows/ci.yml",
      ".github/workflows/ci.yml",
      "install.sh",
      "deploy/docker/Dockerfile",
      ...dirs("connectors").map((d) => `${d}/Dockerfile`),
    ];
    for (const file of places) {
      let text = "";
      try {
        text = shellText(root, file);
      } catch (error) {
        // Only a missing file is skipped; a part shellText can't inline is an error.
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        continue;
      }
      const versions = [...text.matchAll(/corepack@(\d+\.\d+\.\d+)/g)].map((m) => m[1]);
      expect(versions.length, file).toBeGreaterThan(0);
      for (const v of versions) expect(v, file).toBe(COREPACK);
      // Never Node's own corepack alone, which Node 26 doesn't have.
      expect(text.replace(/npm install -g[^\n]*corepack@[^\n]*corepack enable/g, ""), file).not.toMatch(
        /^RUN corepack enable$/m,
      );
    }
  });
});
