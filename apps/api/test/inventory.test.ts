import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { components, npmPackages, pipPackages, thisHost, type Host } from "../src/inventory.js";

// What a release installed on its server, for the console's inventory (its ADR 0012).
const root = mkdtempSync(join(tmpdir(), "inventory-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const entry = (dir: string, name: string, version: string) => {
  const pkg = join(root, "node_modules", ".pnpm", dir, "node_modules", name);
  mkdirSync(pkg, { recursive: true });
  writeFileSync(join(pkg, "package.json"), JSON.stringify({ name, version }));
  return pkg;
};

describe("inventory", () => {
  it("lists each package of the pnpm store once, not the links to its dependencies", () => {
    const b = entry("b@2.0.0", "b", "2.0.0");
    entry("a@1.0.0", "a", "1.0.0");
    symlinkSync(b, join(root, "node_modules", ".pnpm", "a@1.0.0", "node_modules", "b"), "junction");
    entry("@scope+c@3.1.0_react@19.0.0", "@scope/c", "3.1.0");
    expect(npmPackages(root).map((p) => `${p.name}@${p.version}`)).toEqual(["@scope/c@3.1.0", "a@1.0.0", "b@2.0.0"]);
    expect(npmPackages(join(root, "nowhere"))).toEqual([]);
  });

  it("reads pinned Python packages from a requirements file, hashes and comments left out", () => {
    const text = [
      "# comment",
      "Docling-Serve==1.38.2 \\",
      "    --hash=sha256:abc",
      "uvicorn[standard]==0.35.0 ; python_version >= '3.10'",
      "-e ./local",
    ].join("\n");
    expect(pipPackages(text)).toEqual([
      { kind: "package", ecosystem: "PyPI", name: "docling-serve", version: "1.38.2" },
      { kind: "package", ecosystem: "PyPI", name: "uvicorn", version: "0.35.0" },
    ]);
  });

  it("names the components as the update decides them", () => {
    const files: Record<string, string> = {
      "/usr/local/bin/gvisor/.release": "20261109.0\n",
      "/etc/academy/livekit.yaml": "",
      "R/deploy/install-livekit.sh": "#!/bin/sh\nVERSION=1.13.11\n",
      "R/deploy/kms.conf": "KMS=openbao\n",
      "R/deploy/install-openbao.sh": "image=ghcr.io/openbao/openbao:2.7.3@sha256:ba4b\n",
      "R/deploy/install-docling.sh": "VERSION=1.38.2\n",
      "R/deploy/docling-requirements.txt": "docling-serve==1.38.2 \\\n  --hash=sha256:x\n",
    };
    const host = (env: Record<string, string>, drop: string[] = []): Host => ({
      release: "R",
      env,
      exists: (p) => p in files && !drop.includes(p),
      read: (p) => (drop.includes(p.replace(/\\/g, "/")) ? null : (files[p.replace(/\\/g, "/")] ?? null)),
    });
    const all = components(host({ DOCLING_URL: "http://127.0.0.1:5001" }), "26.13.1");
    expect(all.map((c) => `${c.kind} ${c.name} ${c.version}`)).toEqual([
      "component node 26.13.1",
      "component gvisor 20261109.0",
      "component livekit 1.13.11",
      "component openbao 2.7.3",
      "component docling-serve 1.38.2",
      "package docling-serve 1.38.2",
    ]);
    // Without LiveKit's settings, OpenBao switched off and no document reader: only Node and gVisor.
    const few = components(host({}, ["/etc/academy/livekit.yaml", "R/deploy/kms.conf"]), "26.13.1");
    expect(few.map((c) => c.name)).toEqual(["node", "gvisor"]);
  });

  it("finds every component's version in this repository's own pins", () => {
    // As on a server with everything switched on: the pins the update installs from must stay readable.
    const repo = fileURLToPath(new URL("../../../", import.meta.url));
    const real = thisHost(repo);
    const host: Host = {
      ...real,
      env: { DOCLING_URL: "http://127.0.0.1:5001", NAMES_URL: "http://127.0.0.1:5002" },
      exists: () => true,
      read: (p) => (p.replace(/\\/g, "/").endsWith("deploy/kms.conf") ? "KMS=openbao\n" : real.read(p)),
    };
    const found = components(host, "26.13.1");
    for (const name of ["livekit", "openbao", "docling-serve"]) {
      expect(found.find((c) => c.kind === "component" && c.name === name)?.version, name).toMatch(/^\d+\.\d+/);
    }
    const pypi = found.filter((c) => c.ecosystem === "PyPI");
    expect(pypi.find((p) => p.name === "docling-serve")?.version).toMatch(/^\d+\.\d+/);
    expect(pypi.length).toBeGreaterThan(20);
  });
});
