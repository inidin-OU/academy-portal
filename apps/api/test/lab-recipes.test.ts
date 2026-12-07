import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findRecipesDir, readRecipes, recipeHash, smokeOf } from "../src/labs/recipes.js";
import { shellText } from "./shell-text.js";

/**
 * The lab images' recipes in the checkout (infra/lab-images): the update writes them into the console's
 * templates (ADR 0493), and nodes build what is assigned to them. CI only builds changed recipes as a
 * test; nothing is pushed anywhere.
 */

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (f: string) => readFileSync(join(root, f), "utf8").replace(/\r\n/g, "\n");
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";

describe("the recipes in infra/lab-images", () => {
  const dir = findRecipesDir()!;

  it("are found from the API's code, one per language and the relay", () => {
    expect(dir.replace(/\\/g, "/")).toMatch(/infra\/lab-images$/);
    const { recipes, refused } = readRecipes(dir);
    expect(refused).toEqual([]);
    expect(recipes.map((r) => r.key)).toEqual([
      "cobol",
      "go",
      "java",
      "javascript",
      "php",
      "powershell",
      "python",
      "relay",
      "workplace",
    ]);
    for (const r of recipes) expect(Buffer.from(r.files.Dockerfile!, "base64").toString()).toMatch(/^FROM /m);
  });

  // Git Bash's sha256sum marks files read in binary mode with "*", which Linux's doesn't.
  it.skipIf(process.platform === "win32")(
    "hash their files as the sandbox installer of before did for the label academy.lab.hash",
    () => {
      // The line of the main server's sandbox installer of before (ADR 0497 removed it): images built by it carry this hash.
      const line = "find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -c1-16";
      for (const r of readRecipes(dir).recipes) {
        const out = spawnSync(bash, ["-c", `cd "${join(dir, r.key).replace(/\\/g, "/")}" && ${line}`], {
          encoding: "utf8",
        });
        expect(out.stdout.trim(), r.key).toBe(r.hash);
      }
    },
  );

  it("leave out a folder with a file that has no plain name, or that is too large", () => {
    const tmp = mkdtempSync(join(tmpdir(), "recipes-"));
    for (const k of ["good", "odd", "big"]) mkdirSync(join(tmp, k));
    writeFileSync(join(tmp, "good", "Dockerfile"), "FROM scratch\n");
    writeFileSync(join(tmp, "odd", "Dockerfile"), "FROM scratch\n");
    writeFileSync(join(tmp, "odd", ".hidden"), "x");
    writeFileSync(join(tmp, "big", "Dockerfile"), "FROM scratch\n");
    writeFileSync(join(tmp, "big", "blob"), Buffer.alloc(1024 * 1024 + 1));
    const { recipes, refused } = readRecipes(tmp);
    expect(recipes.map((r) => r.key)).toEqual(["good"]);
    expect(refused.map((r) => r.key).sort()).toEqual(["big", "odd"]);
    expect(recipeHash([{ path: "Dockerfile", content: Buffer.from("FROM scratch\n") }])).toBe(recipes[0]!.hash);
  });

  it("have a smoke test: the wrapper's tools, /work writable, the language's answer; none for the relay", () => {
    expect(smokeOf("python")).toMatch(/for c in sh tar timeout head date;[\s\S]*test -w \/work && python3 --version$/);
    expect(smokeOf("relay")).toBeNull();
  });
});

describe("CI and the installers", () => {
  it("only build recipes as a test: nothing pushed, no token, no lock", () => {
    const flow = read(".gitea/workflows/lab-recipes.yml");
    expect(flow).toContain("bash infra/ci/lab-recipes.sh");
    expect(flow).not.toMatch(/secrets\.|docker push|docker login|packages: write/);
    const script = read("infra/ci/lab-recipes.sh");
    expect(script).not.toMatch(/docker (push|login)/);
    for (const gone of ["deploy/lab-images.lock", "deploy/lab-images-mirror.mjs", "deploy/lab-images-pull.sh"])
      expect(existsSync(join(root, gone)), gone).toBe(false);
    expect(shellText(root, "deploy/update.sh")).not.toMatch(/lab_mirror|ACADEMY_NO_IMAGE_BUILD|lab-images\.lock/);
    expect(shellText(root, "install.sh")).not.toMatch(/registry_token|REGISTRY_TOKEN_SOURCE/);
  });

  it("refuse a recipe whose FROM has no digest, before anything is built", () => {
    const tmp = mkdtempSync(join(tmpdir(), "recipe-from-")).replace(/\\/g, "/");
    mkdirSync(`${tmp}/infra/lab-images/loose`, { recursive: true });
    writeFileSync(`${tmp}/infra/lab-images/loose/Dockerfile`, "FROM debian:trixie\n");
    const out = spawnSync(
      bash,
      [
        "-c",
        `docker() { echo "docker $*"; }; export -f docker; cd "${tmp}" && bash "${root.replace(/\\/g, "/")}infra/ci/lab-recipes.sh" infra/lab-images/loose`,
      ],
      { encoding: "utf8" },
    );
    expect(out.status).toBe(1);
    expect(out.stdout).toContain("every FROM needs a digest");
    expect(out.stdout).not.toContain("docker build");
  });
});
