import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, GitCommitsView, GitMergePreview, GitRefsView, GitRepoView } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** Merging in the portal (ADR 0206): fast-forwards, clean merges, conflicts resolved file by file, all as a push. */

const root = mkdtempSync(join(tmpdir(), "academy-git-merge-"));
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ git: { ...loadConfig().git, server: "local", root } });
}, 60_000);
afterAll(async () => {
  await ctx?.close();
  rmSync(root, { recursive: true, force: true });
});

const call = (who: AuthResponse, method: "GET" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });

describe("merging in the portal", () => {
  it("fast-forwards, merges cleanly, and takes each conflicted file's resolution", async () => {
    const lea = await signup(ctx.app);
    const repo = (await call(lea, "POST", "/v1/git-repos", { name: "menu" })).json().repo as GitRepoView;
    const base = `/v1/git-repos/${repo.id}`;
    const commit = async (
      branch: string,
      parent: string | null,
      changes: { path: string; content: string | null }[],
      message = "Change",
    ) => {
      const res = await call(lea, "POST", `${base}/commits`, { branch, parent, message, changes });
      expect(res.statusCode, res.body).toBe(201);
      return res.json().sha as string;
    };
    const head = async (branch: string) =>
      ((await call(lea, "GET", `${base}/refs`)).json() as GitRefsView).branches.find((b) => b.name === branch)!.sha;
    const preview = async (into: string, from: string) =>
      (await call(lea, "POST", `${base}/merge/preview`, { into, from })).json() as GitMergePreview;

    const start = await commit(
      "main",
      null,
      [
        { path: "menu.txt", content: "Suppe\nBrot\nKuchen\n" },
        { path: "drinks.txt", content: "Wasser\n" },
      ],
      "Start",
    );
    // A branch that main hasn't moved from: a fast-forward.
    const ahead = await commit("tea", start, [{ path: "drinks.txt", content: "Wasser\nTee\n" }], "Tee");
    expect(await preview("main", "tea")).toMatchObject({
      kind: "fast-forward",
      ours: start,
      theirs: ahead,
      conflicts: [],
    });
    const ff = await call(lea, "POST", `${base}/merge`, { into: "main", from: "tea", ours: start, theirs: ahead });
    expect(ff.json()).toMatchObject({ kind: "fast-forward", sha: ahead });
    expect(await head("main")).toBe(ahead);
    expect((await preview("main", "tea")).kind).toBe("up-to-date");
    expect(
      (await call(lea, "POST", `${base}/merge`, { into: "main", from: "tea", ours: ahead, theirs: ahead })).json()
        .error,
    ).toBe("git_merge_up_to_date");

    // Both sides changed different files: a clean merge commit with two parents.
    const salad = await commit("salad", ahead, [{ path: "salad.txt", content: "Gurke\n" }], "Salat");
    const juice = await commit("main", ahead, [{ path: "drinks.txt", content: "Wasser\nTee\nSaft\n" }], "Saft");
    expect((await preview("main", "salad")).kind).toBe("clean");
    const clean = await call(lea, "POST", `${base}/merge`, { into: "main", from: "salad", ours: juice, theirs: salad });
    expect(clean.statusCode, clean.body).toBe(201);
    const merged = clean.json().sha as string;
    const log = (await call(lea, "GET", `${base}/commits?ref=main`)).json() as GitCommitsView;
    expect(log.commits[0]).toMatchObject({ sha: merged, parents: [juice, salad], subject: "Merge salad into main" });

    // The same line changed on both sides: a conflict with its three sides and git's markers.
    const soup = await commit("soup", merged, [{ path: "menu.txt", content: "Kürbissuppe\nBrot\nKuchen\n" }], "Kürbis");
    const mine = await commit(
      "main",
      merged,
      [{ path: "menu.txt", content: "Tomatensuppe\nBrot\nKuchen\n" }],
      "Tomate",
    );
    const conflict = await preview("main", "soup");
    expect(conflict).toMatchObject({ kind: "conflicts", ours: mine, theirs: soup });
    expect(conflict.conflicts).toHaveLength(1);
    expect(conflict.conflicts[0]).toMatchObject({
      path: "menu.txt",
      base: "Suppe\nBrot\nKuchen\n",
      ours: "Tomatensuppe\nBrot\nKuchen\n",
      theirs: "Kürbissuppe\nBrot\nKuchen\n",
    });
    expect(conflict.conflicts[0]!.merged).toMatch(/^<{7} .*\nTomatensuppe\n={7}\nKürbissuppe\n>{7} /m);

    const body = { into: "main", from: "soup", ours: mine, theirs: soup };
    expect((await call(lea, "POST", `${base}/merge`, body)).json().error).toBe("git_merge_conflicts");
    expect(
      (
        await call(lea, "POST", `${base}/merge`, {
          ...body,
          resolutions: [{ path: "menu.txt", content: conflict.conflicts[0]!.merged }],
        })
      ).json().error,
    ).toBe("git_conflict_markers");
    // A stale preview is refused once the branch moved.
    const moved = await commit("main", mine, [{ path: "notes.md", content: "Heute\n" }], "Notiz");
    expect(
      (
        await call(lea, "POST", `${base}/merge`, { ...body, resolutions: [{ path: "menu.txt", content: "x\n" }] })
      ).json().error,
    ).toBe("git_branch_moved");

    const resolved = await call(lea, "POST", `${base}/merge`, {
      ...body,
      ours: moved,
      message: "Beide Suppen",
      resolutions: [{ path: "menu.txt", content: "Tomatensuppe\nKürbissuppe\nBrot\nKuchen\n" }],
    });
    expect(resolved.statusCode, resolved.body).toBe(201);
    const file = (await call(lea, "GET", `${base}/file?path=menu.txt`)).json();
    expect(file.text).toBe("Tomatensuppe\nKürbissuppe\nBrot\nKuchen\n");
    const top = ((await call(lea, "GET", `${base}/commits?ref=main`)).json() as GitCommitsView).commits[0]!;
    expect(top).toMatchObject({ subject: "Beide Suppen", parents: [moved, soup] });
    // What the other side brought in stays: notes.md from main, the merged salad.
    expect((await call(lea, "GET", `${base}/file?path=notes.md`)).json().text).toBe("Heute\n");
    expect((await call(lea, "GET", `${base}/file?path=salad.txt`)).json().text).toBe("Gurke\n");
  }, 120_000);
});
