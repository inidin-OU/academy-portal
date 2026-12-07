import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import { afterAll, describe, expect, it, vi } from "vitest";
import { readinessRoute, readRelease, releaseRoot, type RunningRelease } from "../src/ops/release.js";
import { SHUTDOWN_BOUND_MS, SHUTDOWN_GRACE_MS } from "../src/ops/shutdown.js";

// /readyz shows which release runs (ADR 0430), and the units stop the API cleanly.
const api = fileURLToPath(new URL("..", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "academy-release-manifest-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const manifest = (body: string) => {
  const file = join(dir, `${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(file, body);
  return file;
};
const logger = () => ({ info: vi.fn(), warn: vi.fn() });

describe("the release manifest", () => {
  it("gives only the commit, the build time and the CI run", () => {
    const file = manifest(
      JSON.stringify({
        format: 1,
        repo: "Academy-portal",
        artifact: "portal",
        commit: COMMIT,
        builtAt: "2026-11-19T10:00:00.000Z",
        ci: { server: "https://gitea.example", repository: "x/y", run: "8478", attempt: "1" },
        image: "node@sha256:abc",
        migrations: { dir: "/build/migrations" },
      }),
    );
    expect(readRelease(file)).toStrictEqual({ commit: COMMIT, builtAt: "2026-11-19T10:00:00.000Z", ciRun: "8478" });
    expect(
      readRelease(manifest(JSON.stringify({ commit: COMMIT, builtAt: "2026-11-19T10:00:00.000Z", ci: { run: 12 } })))
        ?.ciRun,
    ).toBe("12");
    expect(
      readRelease(manifest(JSON.stringify({ commit: COMMIT, builtAt: "2026-11-19T10:00:00.000Z", ci: { run: null } })))
        ?.ciRun,
    ).toBeNull();
  });

  it("is null without a file, with one info line", () => {
    const log = logger();
    expect(readRelease(join(dir, "missing.json"), log)).toBeNull();
    expect(readRelease(null, log)).toBeNull();
    expect(log.info).toHaveBeenCalledTimes(2);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("is null for a broken or unexpected file, with one warning and no throw", () => {
    for (const body of [
      "{not json",
      "[]",
      "null",
      JSON.stringify({ commit: "not-a-commit", builtAt: "2026-11-19T10:00:00Z" }),
      JSON.stringify({ commit: COMMIT }),
      JSON.stringify({ commit: COMMIT, builtAt: "2026-11-19T10:00:00Z", ci: { run: "/etc/passwd" } }),
    ]) {
      const log = logger();
      expect(readRelease(manifest(body), log)).toBeNull();
      expect(log.warn).toHaveBeenCalledTimes(1);
    }
  });

  it("is looked for at the repository's root, two folders up from apps/api", () => {
    expect(releaseRoot()).toBe(resolve(api, "../.."));
    expect(releaseRoot(join(api, "src", "ops"))).toBe(resolve(api, "../.."));
    expect(releaseRoot(tmpdir())).toBeNull();
  });
});

describe("GET /readyz", () => {
  const ready = async (release: RunningRelease | null, check: () => Promise<unknown> = async () => undefined) => {
    const app = Fastify();
    readinessRoute(app, { check, cell: { id: "eu-1", region: "eu" }, release });
    const res = await app.inject({ method: "GET", url: "/readyz" });
    await app.close();
    return res;
  };

  it("shows the running release with the cell", async () => {
    const release = { commit: COMMIT, builtAt: "2026-11-19T10:00:00.000Z", ciRun: "8478" };
    const res = await ready(release);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toStrictEqual({ status: "ready", cell: "eu-1", region: "eu", release });
  });

  it("says release null from a checkout", async () => {
    expect((await ready(null)).json()).toStrictEqual({ status: "ready", cell: "eu-1", region: "eu", release: null });
  });

  it("is unavailable when the database or Redis does not answer", async () => {
    const res = await ready(null, async () => {
      throw new Error("down");
    });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toStrictEqual({ status: "unavailable" });
  });
});

describe("a clean stop", () => {
  it("lets systemd wait a little longer than the API's own bound", () => {
    expect(SHUTDOWN_GRACE_MS).toBeLessThan(SHUTDOWN_BOUND_MS);
    for (const unit of ["../../deploy/academy-api.service", "../../deploy/academy-web.service"]) {
      const text = readFileSync(resolve(api, unit), "utf8");
      expect(text).toMatch(/^KillSignal=SIGTERM$/m);
      const timeout = Number(/^TimeoutStopSec=(\d+)$/m.exec(text)?.[1]);
      expect(timeout * 1000).toBeGreaterThan(SHUTDOWN_BOUND_MS);
      expect(timeout * 1000).toBeLessThanOrEqual(SHUTDOWN_BOUND_MS + 15_000);
    }
  });
});
