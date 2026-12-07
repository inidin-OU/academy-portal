import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { shellText } from "./shell-text.js";

/**
 * What the installers download is pinned in the repository, never "latest" with a checksum from the
 * same place: Node.js for a new server, gVisor for the Git area (the lab nodes' repository pins its own).
 * install.sh lays Node out once; no update touches it (ADR 0565).
 */

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (file: string) => readFileSync(`${root}${file}`, "utf8").replace(/\r\n/g, "\n");
const value = (text: string, key: string) => new RegExp(`^${key}=(.*)$`, "m").exec(text)?.[1];

describe("Node.js pin", () => {
  const pin = read("deploy/node-release.env");

  it("names one version and the SHA-256 of both archives", () => {
    expect(value(pin, "NODE_VERSION")).toMatch(/^26\.\d+\.\d+$/);
    expect(value(pin, "NODE_SHA256_X64")).toMatch(/^[0-9a-f]{64}$/);
    expect(value(pin, "NODE_SHA256_ARM64")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is the version the repository is tested with, and the docs say so", () => {
    const tested = JSON.parse(read("versions.json")).node;
    expect(value(pin, "NODE_VERSION")).toBe(tested);
    for (const file of ["README.md", "docs/install.md"])
      expect(read(file), file).toContain(`Tested with Node ${tested}`);
  });

  it("is what install.sh checks, with no checksums fetched beside the archive", () => {
    const text = shellText(root, "install.sh");
    expect(text).not.toMatch(/latest-v\d+\.x/);
    expect(text).not.toMatch(/curl[^\n]*SHASUMS256\.txt/);
    expect(text).toMatch(/\. "\$here\/deploy\/node-release\.env"/);
  });

  it("is never installed by an update: after the installation Node is the server operation's", () => {
    for (const file of ["deploy/update.sh", "deploy/app-update.sh"]) {
      const text = shellText(root, file);
      expect(text, file).not.toMatch(/nodejs\.org\/dist/);
      expect(text, file).not.toMatch(/node-release\.env/);
      expect(text, file).not.toMatch(/^node_refresh\(\)/m);
    }
  });

  it("is set only after the release signature was checked", () => {
    const script = read("scripts/pin-node.sh");
    expect(script).toMatch(/nodejs\/release-keys/);
    expect(script).toMatch(/VALIDSIG/);
  });
});

describe("gVisor pin", () => {
  const sandbox = read("deploy/install-gvisor.sh");

  it("is a dated release with the SHA-512 of each archive in the installer", () => {
    expect(value(sandbox, "gvisor_release")).toMatch(/^\d{8}\.\d+$/);
    for (const arch of ["x86_64", "aarch64"]) {
      for (const kind of ["zstd", "bz2"])
        expect(value(sandbox, `gvisor_sha512_${arch}_${kind}`), `${arch} ${kind}`).toMatch(/^[0-9a-f]{128}$/);
    }
  });

  it("never fetches latest or a checksum file", () => {
    expect(sandbox).not.toMatch(/releases\/release\/latest/);
    expect(sandbox).not.toMatch(/\.sha512"/);
  });
});

describe("Docling's lock", () => {
  const installer = read("deploy/install-docling.sh");
  const lock = read("deploy/docling-requirements.txt");
  const requirements = lock.split("\n").filter((line) => /^[a-z0-9]/i.test(line));

  it("holds docling-serve at the installer's version, every package with its hashes", () => {
    const version = value(installer, "VERSION");
    expect(requirements.find((line) => line.startsWith(`docling-serve==${version} `))).toBeDefined();
    expect(requirements.length).toBeGreaterThan(50);
    // name==version, maybe a marker, then the backslash before the hashes.
    for (const line of requirements) expect(line, line).toMatch(/^[A-Za-z0-9._-]+==\S+( ;.*)? \\$/);
    // Each requirement is followed by its hashes.
    expect(lock.match(/--hash=sha256:[0-9a-f]{64}/g)?.length ?? 0).toBeGreaterThanOrEqual(requirements.length);
  });

  it("is installed by its hashes alone, as wheels, without upgrading pip", () => {
    expect(installer).toMatch(/--require-hashes --no-deps --only-binary :all:/);
    expect(installer).toMatch(/-r "\$lock"/);
    expect(installer).not.toMatch(/install[^\n]*--upgrade pip/);
    expect(installer).not.toMatch(/"docling-serve==\$VERSION"/);
  });
});

describe("the name finder's lock (ADR 0470)", () => {
  const installer = read("deploy/install-names.sh");
  const lock = read("deploy/names-requirements.txt");
  const requirements = lock.split("\n").filter((line) => /^[a-z0-9]/i.test(line));

  it("holds every package at one version and the spaCy pipelines by their release, each with its hashes", () => {
    expect(requirements.find((line) => line.startsWith("presidio-analyzer=="))).toBeDefined();
    expect(requirements.find((line) => line.startsWith("spacy=="))).toBeDefined();
    for (const line of requirements)
      expect(line, line).toMatch(
        /^(?:[A-Za-z0-9._-]+==\S+|[a-z0-9-]+ @ https:\/\/github\.com\/explosion\/spacy-models\/releases\/download\/\S+\.whl)( ;.*)? \\$/,
      );
    expect(lock.match(/--hash=sha256:[0-9a-f]{64}/g)?.length ?? 0).toBeGreaterThanOrEqual(requirements.length);
    const pipelines = requirements.filter((line) => line.includes(" @ ")).map((line) => line.split(" ")[0]);
    expect(pipelines.sort()).toEqual(["de-core-news-md", "en-core-web-md", "xx-ent-wiki-sm"]);
  });

  it("leaves out the pipelines whose licence doesn't allow the platform's use", () => {
    // Italian is CC BY-NC-SA (no commercial use), Spanish GPL-3.0, French LGPL-LR.
    expect(lock).not.toMatch(/(?:it|es|fr)[_-]core[_-]news/);
  });

  it("is installed by its hashes alone, as wheels, and listens on the loopback only", () => {
    expect(installer).toMatch(/--require-hashes --no-deps --only-binary :all:/);
    expect(installer).toMatch(/-r "\$lock"/);
    expect(read("deploy/names/server.py")).toMatch(/HTTPServer\(\("127\.0\.0\.1", port\)/);
    expect(read("deploy/names-sandbox.conf")).toMatch(/^IPAddressDeny=any$/m);
  });
});

describe("Docling's models", () => {
  const installer = read("deploy/install-docling.sh");
  const lines = read("deploy/docling-models.lock")
    .split("\n")
    .filter((line) => line && !line.startsWith("#"));
  const repos = lines.filter((line) => line.startsWith("repo ")).map((line) => line.split(" "));
  const files = lines.filter((line) => line.startsWith("file ")).map((line) => line.split(" "));
  const wheel = lines.filter((line) => line.startsWith("wheel ")).map((line) => line.split(" "));

  it("are each at a commit, never a branch or a tag, in the folder docling reads", () => {
    // What `docling-tools models download` fetches by default (docling 2.151).
    expect(repos.map((r) => r[1]).sort()).toEqual([
      "docling-project/CodeFormulaV2",
      "docling-project/DocumentFigureClassifier-v2.5",
      "docling-project/docling-layout-heron",
      "docling-project/docling-layout-heron-onnx",
      "docling-project/docling-models",
    ]);
    for (const [, repo, commit, folder] of repos) {
      expect(commit, repo).toMatch(/^[0-9a-f]{40}$/);
      expect(folder).toBe(repo?.replace("/", "--"));
      expect(
        files.some((f) => f[1]?.startsWith(`${folder}/`)),
        `${repo} has files`,
      ).toBe(true);
    }
  });

  it("name every file with its hash and size, and RapidOCR's out of its locked package", () => {
    expect(lines.length).toBe(repos.length + files.length + wheel.length);
    for (const [, path, hash, size] of files) {
      expect(hash, path).toMatch(/^(sha256:[0-9a-f]{64}|gitsha1:[0-9a-f]{40})$/);
      expect(Number(size), path).toBeGreaterThan(0);
    }
    expect(files.some((f) => /model\.(safetensors|onnx)$/.test(f[1] ?? ""))).toBe(true);
    expect(wheel.length).toBeGreaterThan(0);
    for (const [, path, from, hash] of wheel) {
      expect(path).toMatch(/^RapidOcr\//);
      expect(from).toMatch(/^rapidocr:models\//);
      expect(hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    }
    // The package they come from is locked by hash too.
    expect(read("deploy/docling-requirements.txt")).toMatch(/^rapidocr==\S+ \\$/m);
  });

  it("are put there and checked by the installer, and the service reads only them, offline", () => {
    expect(installer).not.toMatch(/docling-tools"? models download/);
    expect(installer).toMatch(/docling-models\.py" "\$models_lock" "\$models_dir"/);
    const unit = read("deploy/docling.service");
    expect(unit).toMatch(/^Environment=DOCLING_SERVE_ARTIFACTS_PATH=\/var\/lib\/docling\/models$/m);
    expect(unit).toMatch(/^Environment=HF_HUB_OFFLINE=1$/m);
    const loader = read("deploy/docling-models.py");
    expect(loader).toMatch(/revision=commit/);
    expect(loader).toMatch(/allow_patterns=names/);
  });
});
