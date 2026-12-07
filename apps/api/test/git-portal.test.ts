import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AuthResponse,
  GitCommitView,
  GitCommitsView,
  GitFileView,
  GitRefsView,
  GitRepoView,
  GitTreeView,
} from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** Git in the portal (ADR 0203): reading a repository, and committing and branching by click under the platform's hook. */

const root = mkdtempSync(join(tmpdir(), "academy-git-portal-"));
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ git: { ...loadConfig().git, server: "local", root } });
}, 60_000);
afterAll(async () => {
  await ctx?.close();
  rmSync(root, { recursive: true, force: true });
});

const call = (who: AuthResponse, method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });

describe("Git in the portal", () => {
  it("reads files, history and diffs, and commits and branches by click as a push would", async () => {
    const lea = await signup(ctx.app);
    const repo = (await call(lea, "POST", "/v1/git-repos", { name: "site" })).json().repo as GitRepoView;
    const base = `/v1/git-repos/${repo.id}`;

    // An empty repository has no branch yet.
    expect((await call(lea, "GET", `${base}/refs`)).json()).toEqual({ head: null, branches: [], tags: [] });
    expect((await call(lea, "GET", `${base}/tree`)).json().error).toBe("git_repo_empty");
    expect((await call(lea, "GET", `${base}/commits`)).json()).toEqual({ commits: [], more: false });

    // The first commit makes main.
    const first = await call(lea, "POST", `${base}/commits`, {
      branch: "main",
      parent: null,
      message: "Start",
      changes: [
        { path: "index.html", content: "<h1>Rezepte</h1>\n" },
        { path: "src/app.js", content: "console.log('hi');\n" },
        { path: "src/ä b.txt", content: "Umlaut\n" },
      ],
    });
    expect(first.statusCode, first.body).toBe(201);
    const sha1 = first.json().sha as string;
    const refs = (await call(lea, "GET", `${base}/refs`)).json() as GitRefsView;
    expect(refs).toMatchObject({ head: "main", branches: [{ name: "main", sha: sha1, subject: "Start" }] });

    const tree = (await call(lea, "GET", `${base}/tree`)).json() as GitTreeView;
    expect(tree).toMatchObject({ ref: "main", sha: sha1, path: "" });
    expect(tree.entries.map((e) => [e.name, e.kind])).toEqual([
      ["src", "folder"],
      ["index.html", "file"],
    ]);
    const src = (await call(lea, "GET", `${base}/tree?path=src`)).json() as GitTreeView;
    expect(src.entries.map((e) => e.path).sort()).toEqual(["src/app.js", "src/ä b.txt"]);
    const file = (await call(lea, "GET", `${base}/file?path=index.html`)).json() as GitFileView;
    expect(file).toMatchObject({ binary: false, text: "<h1>Rezepte</h1>\n", size: 17 });
    expect((await call(lea, "GET", `${base}/file?path=missing.txt`)).statusCode).toBe(404);
    expect((await call(lea, "GET", `${base}/file?path=../etc/passwd`)).statusCode).toBe(400);
    expect((await call(lea, "GET", `${base}/tree?ref=--output=x`)).statusCode).toBe(400);

    // The next commit builds on the head; a change made on an older state is refused as stale.
    const second = await call(lea, "POST", `${base}/commits`, {
      branch: "main",
      parent: sha1,
      message: "Title and no script",
      changes: [
        { path: "index.html", content: "<h1>Meine Rezepte</h1>\n" },
        { path: "src/app.js", content: null },
      ],
    });
    expect(second.statusCode, second.body).toBe(201);
    const sha2 = second.json().sha as string;
    const stale = await call(lea, "POST", `${base}/commits`, {
      branch: "main",
      parent: sha1,
      message: "Late",
      changes: [{ path: "late.txt", content: "x" }],
    });
    expect(stale.json().error).toBe("git_branch_moved");
    const same = await call(lea, "POST", `${base}/commits`, {
      branch: "main",
      parent: sha2,
      message: "Same",
      changes: [{ path: "index.html", content: "<h1>Meine Rezepte</h1>\n" }],
    });
    expect(same.json().error).toBe("git_nothing_to_commit");

    const log = (await call(lea, "GET", `${base}/commits?ref=main`)).json() as GitCommitsView;
    expect(log.commits.map((c) => c.sha)).toEqual([sha2, sha1]);
    expect(log.commits[0]).toMatchObject({
      parents: [sha1],
      subject: "Title and no script",
      refs: ["refs/heads/main"],
    });
    const shown = (await call(lea, "GET", `${base}/commits/${sha2}`)).json() as GitCommitView;
    expect(shown.files.map((f) => [f.path, f.status])).toEqual([
      ["index.html", "modified"],
      ["src/app.js", "deleted"],
    ]);
    expect(shown.files[0]!.patch).toContain("+<h1>Meine Rezepte</h1>");
    const root1 = (await call(lea, "GET", `${base}/commits/${sha1}`)).json() as GitCommitView;
    expect(root1.files.map((f) => [f.path, f.status])).toEqual([
      ["index.html", "added"],
      ["src/app.js", "added"],
      ["src/ä b.txt", "added"],
    ]);
    expect(root1.files[2]!.patch).toContain("+Umlaut");

    // Branches: a new one by click or by committing to a new name; the default branch stays.
    expect((await call(lea, "POST", `${base}/branches`, { name: "feature/menu", from: "main" })).statusCode).toBe(201);
    expect((await call(lea, "POST", `${base}/branches`, { name: "feature/menu", from: "main" })).json().error).toBe(
      "git_branch_exists",
    );
    const draft = await call(lea, "POST", `${base}/commits`, {
      branch: "draft",
      parent: sha2,
      message: "Draft",
      changes: [{ path: "notes.md", content: "# Notizen\n" }],
    });
    expect(draft.statusCode, draft.body).toBe(201);
    const all = (await call(lea, "GET", `${base}/commits?all=1`)).json() as GitCommitsView;
    expect(all.commits.map((c) => c.subject)).toEqual(["Draft", "Title and no script", "Start"]);
    expect(((await call(lea, "GET", `${base}/refs`)).json() as GitRefsView).branches.map((b) => b.name)).toEqual([
      "draft",
      "feature/menu",
      "main",
    ]);
    expect((await call(lea, "DELETE", `${base}/branches?name=main`)).json().error).toBe("git_branch_default");
    expect((await call(lea, "DELETE", `${base}/branches?name=feature/menu`)).statusCode).toBe(200);
    expect((await call(lea, "GET", `${base}/file?ref=draft&path=notes.md`)).json().text).toBe("# Notizen\n");

    // ZIP of a state; the row knows the new size.
    const zip = await call(lea, "GET", `${base}/zip?ref=main`);
    expect(zip.headers["content-type"]).toBe("application/zip");
    expect(zip.rawPayload.subarray(0, 2).toString()).toBe("PK");
    const [row] = await ctx.services.sql<
      { sizeBytes: string; pushedAt: Date | null }[]
    >`select size_bytes, pushed_at from git_repos where id = ${repo.id}`;
    expect(Number(row!.sizeBytes)).toBeGreaterThan(0);
    expect(row!.pushedAt).not.toBeNull();

    // Someone else sees no such repository; a full repository refuses the change like a push.
    const ben = await signup(ctx.app);
    expect((await call(ben, "GET", `${base}/refs`)).statusCode).toBe(404);
    await ctx.services.sql`update git_repos set size_bytes = 1073741824 where id = ${repo.id}`;
    const full = await call(lea, "POST", `${base}/commits`, {
      branch: "main",
      parent: sha2,
      message: "Too much",
      changes: [{ path: "big.txt", content: "x".repeat(4096) }],
    });
    expect(full.json().error).toBe("git_push_refused");
  }, 90_000);
});
