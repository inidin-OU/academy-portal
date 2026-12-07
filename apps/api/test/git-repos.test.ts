import { execFile, execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync, mkdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CreatedAccessToken, GitRepoView, GitReposResponse } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** The Git area (ADR 0188): repositories, Git tokens, and real git clients over Smart HTTP. */

const root = mkdtempSync(join(tmpdir(), "academy-git-"));
const work = mkdtempSync(join(tmpdir(), "academy-git-work-"));
const hooks = fileURLToPath(new URL("../../../infra/git/hooks", import.meta.url));

/** git as a person at their computer: no stored credentials, no prompts. Not waited for synchronously: it talks to this process's server. */
function git(cwd: string, ...args: string[]): Promise<{ ok: boolean; out: string }> {
  return new Promise((done) => {
    execFile(
      "git",
      [
        "-c",
        "user.name=Lea",
        "-c",
        "user.email=lea@example.test",
        "-c",
        "credential.helper=",
        "-c",
        "init.defaultBranch=main",
        ...args,
      ],
      {
        cwd,
        encoding: "utf8",
        timeout: 60_000,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: "0",
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: join(work, "no-gitconfig"),
        },
      },
      (err, stdout, stderr) => done({ ok: !err, out: `${stdout}${stderr}` }),
    );
  });
}

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(work, { recursive: true, force: true });
});

describe("Git area", () => {
  let ctx: TestContext;
  let base: string;

  beforeAll(async () => {
    const config = loadConfig();
    ctx = await createTestApp({ git: { ...config.git, server: "local", root } });
    await ctx.app.listen({ port: 0, host: "127.0.0.1" });
    base = `http://127.0.0.1:${(ctx.app.server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await ctx?.close();
  });

  const token = async (auth: string, scope: "api" | "git", readOnly = false) => {
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/me/tokens",
      headers: bearer(auth),
      payload: { name: `${scope} token`, scope, readOnly },
    });
    expect(res.statusCode).toBe(201);
    return (res.json() as CreatedAccessToken).secret;
  };
  /** The clone address with a token in it, against the test server. */
  const remote = (repo: GitRepoView, secret: string) =>
    repo.cloneUrl.replace(/^https?:\/\/[^/]+\/git/, `${base.replace("://", `://git:${secret}@`)}/git`);

  it("creates a repository, clones and pushes it with a Git token, and keeps it to its owner", async () => {
    const lea = await signup(ctx.app);
    const created = await ctx.app.inject({
      method: "POST",
      url: "/v1/git-repos",
      headers: bearer(lea.token),
      payload: { name: "recipes", description: "Rezeptbuch" },
    });
    expect(created.statusCode).toBe(201);
    const repo = (created.json() as { repo: GitRepoView }).repo;
    expect(repo.cloneUrl).toMatch(/\/git\/u-[0-9a-f]{12}\/recipes\.git$/);
    expect(existsSync(join(root, `${repo.id}.git`, "HEAD"))).toBe(true);
    // One name once per person; names follow the clone address's rules.
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/git-repos",
          headers: bearer(lea.token),
          payload: { name: "recipes" },
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/git-repos",
          headers: bearer(lea.token),
          payload: { name: "Recipes.git" },
        })
      ).statusCode,
    ).toBe(400);

    // No token, an API token, someone else's Git token: nothing.
    const secret = await token(lea.token, "git");
    const apiToken = await token(lea.token, "api");
    expect((await git(work, "ls-remote", repo.cloneUrl.replace(/^https?:\/\/[^/]+\/git/, `${base}/git`))).ok).toBe(
      false,
    );
    expect((await git(work, "ls-remote", remote(repo, apiToken))).ok).toBe(false);
    const other = await signup(ctx.app);
    const otherSecret = await token(other.token, "git");
    const theirs = await git(work, "ls-remote", remote(repo, otherSecret));
    expect(theirs.ok).toBe(false);
    expect(theirs.out).toMatch(/not found/i);
    // A Git token reaches nothing of the API.
    expect((await ctx.app.inject({ method: "GET", url: "/v1/git-repos", headers: bearer(secret) })).statusCode).toBe(
      401,
    );

    // The empty repository clones; a commit goes back.
    const dir = join(work, "recipes");
    const cloned = await git(work, "clone", remote(repo, secret), dir);
    expect(cloned.ok, cloned.out).toBe(true);
    writeFileSync(join(dir, "index.php"), "<?php echo 'Suppe';\n");
    expect((await git(dir, "add", ".")).ok).toBe(true);
    expect((await git(dir, "commit", "-m", "First recipe")).ok).toBe(true);
    const pushed = await git(dir, "push", "origin", "main");
    expect(pushed.ok, pushed.out).toBe(true);
    const listed = (
      await ctx.app.inject({ method: "GET", url: "/v1/git-repos", headers: bearer(lea.token) })
    ).json() as GitReposResponse;
    await expect
      .poll(
        async () =>
          (
            (
              await ctx.app.inject({ method: "GET", url: "/v1/git-repos", headers: bearer(lea.token) })
            ).json() as GitReposResponse
          ).repos[0]!.pushedAt,
      )
      .not.toBeNull();
    expect(listed.enabled).toBe(true);
    expect(listed.limits.repos).toBe(50);

    // A second clone sees the commit (protocol v2, as git speaks it today).
    const again = join(work, "recipes-again");
    expect((await git(work, "-c", "protocol.version=2", "clone", remote(repo, secret), again)).ok).toBe(true);
    expect((await git(again, "log", "--format=%s")).out.trim()).toBe("First recipe");

    // A milestone tag stays where it is.
    expect((await git(dir, "tag", "milestone-1")).ok).toBe(true);
    expect((await git(dir, "push", "origin", "milestone-1")).ok).toBe(true);
    writeFileSync(join(dir, "index.php"), "<?php echo 'Brot';\n");
    await git(dir, "commit", "-am", "Second recipe");
    await git(dir, "tag", "-f", "milestone-1");
    const moved = await git(dir, "push", "--force", "origin", "milestone-1");
    expect(moved.ok).toBe(false);
    expect(moved.out).toContain("marks a milestone");

    // A token that only reads clones but doesn't push.
    const reader = await token(lea.token, "git", true);
    const readDir = join(work, "recipes-read");
    expect((await git(work, "clone", remote(repo, reader), readDir)).ok).toBe(true);
    writeFileSync(join(readDir, "notes.txt"), "x\n");
    await git(readDir, "add", ".");
    await git(readDir, "commit", "-m", "Not allowed");
    expect((await git(readDir, "push", "origin", "main")).ok).toBe(false);

    // The whole history as a bundle, for taking it along.
    const bundle = await ctx.app.inject({
      method: "GET",
      url: `/v1/git-repos/${repo.id}/bundle`,
      headers: bearer(lea.token),
    });
    expect(bundle.statusCode).toBe(200);
    expect(bundle.rawPayload.subarray(0, 16).toString()).toMatch(/^# v[23] git bundle/);
    expect(
      (await ctx.app.inject({ method: "GET", url: `/v1/git-repos/${repo.id}/bundle`, headers: bearer(other.token) }))
        .statusCode,
    ).toBe(404);

    // Deleting it moves it to the trash (ADR 0326): out of reach, its history kept on disk until it is deleted for good.
    expect(
      (await ctx.app.inject({ method: "DELETE", url: `/v1/git-repos/${repo.id}`, headers: bearer(lea.token) }))
        .statusCode,
    ).toBe(200);
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/git-repos", headers: bearer(lea.token) })).json().repos,
    ).toEqual([]);
    expect(
      (await ctx.app.inject({ method: "GET", url: `/v1/git-repos/${repo.id}/bundle`, headers: bearer(lea.token) }))
        .statusCode,
    ).toBe(404);
    const duplicate = await ctx.app.inject({
      method: "POST",
      url: "/v1/git-repos",
      headers: bearer(lea.token),
      payload: { name: "recipes" },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error).toBe("git_repo_in_trash");
    expect(existsSync(join(root, `${repo.id}.git`))).toBe(true);
    // A dozen real git clients, one after the other.
  }, 120_000);

  it("removes repositories whose row is gone, an hour later", async () => {
    const lost = join(root, "00000000-0000-4000-8000-000000000000.git");
    mkdirSync(lost, { recursive: true });
    const fresh = join(root, "00000000-0000-4000-8000-000000000001.git");
    mkdirSync(fresh, { recursive: true });
    const old = new Date(Date.now() - 2 * 3_600_000);
    utimesSync(lost, old, old);
    expect(await ctx.services.git.sweep(new Set())).toBe(1);
    expect(existsSync(lost)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
  });
});

describe("Git area's push checks", () => {
  // The hook alone, with small limits: what git shows the person when a push is too much.
  const bare = join(work, "checks.git");
  const dir = join(work, "checks");
  const push = (env: Record<string, string>, ...args: string[]) => {
    const res = spawnSync("git", ["push", "--porcelain", bare, ...args], {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_CONFIG_NOSYSTEM: "1",
        ACADEMY_ROOM_BYTES: "1000000",
        ACADEMY_MAX_FILE_BYTES: "1000000",
        ACADEMY_MAX_REFS: "10",
        ...env,
      },
    });
    return { ok: res.status === 0, out: `${res.stdout}${res.stderr}` };
  };

  beforeAll(() => {
    execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", bare]);
    // As the API sets it for git http-backend: the platform's hooks, not the repository's.
    execFileSync("git", ["--git-dir", bare, "config", "core.hooksPath", hooks]);
    execFileSync("git", ["init", "--quiet", "--initial-branch=main", dir]);
    writeFileSync(join(dir, "a.txt"), "a\n");
    execFileSync(
      "git",
      ["-c", "user.name=T", "-c", "user.email=t@example.test", "commit", "--quiet", "--allow-empty", "-m", "start"],
      { cwd: dir },
    );
  });

  it("refuses files over the limit, pushes over the room left, and too many refs", () => {
    writeFileSync(join(dir, "big.bin"), Buffer.alloc(5000, 7));
    execFileSync("git", ["add", "."], { cwd: dir });
    execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", "commit", "--quiet", "-m", "big"], {
      cwd: dir,
    });
    const big = push({ ACADEMY_MAX_FILE_BYTES: "4000" }, "main");
    expect(big.ok).toBe(false);
    expect(big.out).toContain("big.bin is larger than");
    const full = push({ ACADEMY_ROOM_BYTES: "10" }, "main");
    expect(full.ok).toBe(false);
    expect(full.out).toContain("room left");
    const refs = push({ ACADEMY_MAX_REFS: "1" }, "main", "main:refs/heads/second");
    expect(refs.ok).toBe(false);
    expect(refs.out).toContain("at most 1 branches");
    expect(push({}, "main").ok).toBe(true);
    // Four pushes with the hook: slow under the sh of Git for Windows.
  }, 120_000);
});
