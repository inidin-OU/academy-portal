import { readFileSync } from "node:fs";
import { matchesGlob } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The images' build context: deploy/docker/Dockerfile copies the whole repository, so
 * the root .dockerignore keeps a checkout's settings and keys out of every image. Matched as Docker
 * does: the last matching line wins, `!` takes a file back in, a matched folder leaves out all in it.
 */
const lines = readFileSync(fileURLToPath(new URL("../../../.dockerignore", import.meta.url)), "utf8")
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"));

function ignored(file: string): boolean {
  const parts = file.split("/");
  const paths = parts.map((_, i) => parts.slice(0, i + 1).join("/"));
  let out = false;
  for (const line of lines) {
    const back = line.startsWith("!");
    const pattern = back ? line.slice(1) : line;
    // The file itself, or (leaving out) a folder it lies in.
    if (back ? matchesGlob(file, pattern) : paths.some((p) => matchesGlob(p, pattern))) out = !back;
  }
  return out;
}

describe("the Docker build context", () => {
  it("leaves out every env file and key of a checkout, at any depth", () => {
    for (const file of [
      ".env",
      ".env.local",
      "apps/api/.env",
      "apps/api/.env.production",
      "apps/web/.env.local",
      "apps/web/.env.production.local",
      "deploy/docker/.env",
      "deploy/docker/api.env",
      "deploy/api.env",
      "install.env",
      "connectors/fileshare/.env",
      "apps/api/certs/signing.pem",
      "deploy/tls/server.key",
      "apps/api/c2pa/signer.p12",
      "keys/codesign.pfx",
      "deploy/ssh/id_rsa",
      "id_ed25519",
      "home/keys/id_ecdsa.pub",
      "keys/release.jks",
      "android/upload.keystore",
      ".local/stripe_secret",
      "node_modules/x/index.js",
      ".git/config",
    ])
      expect(ignored(file), file).toBe(true);
  });

  it("keeps the committed examples and the sources", () => {
    for (const file of [
      "apps/api/.env.example",
      "apps/web/.env.example",
      "deploy/api.env.example",
      "install.env.example",
      "apps/api/src/main.ts",
      "apps/api/migrations/0001_init.sql",
      "apps/web/package.json",
      "package.json",
      "pnpm-lock.yaml",
    ])
      expect(ignored(file), file).toBe(false);
  });
});
