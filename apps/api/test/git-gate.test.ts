import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Server } from "node:net";
import type { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gateSpawn, probeGate, refusal, startGate } from "../src/git/gate.js";
import { GitServer } from "../src/git/server.js";

/** What a call through the gate gives back. */
function call(
  socket: string,
  args: string[],
  env: Record<string, string> = {},
  input?: string,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((done, failed) => {
    const child = gateSpawn(socket, args, env);
    let stdout = "",
      stderr = "";
    child.stdout.on("data", (c: Buffer) => (stdout += c.toString()));
    child.stderr.on("data", (c: Buffer) => (stderr += c.toString()));
    child.on("error", failed);
    child.on("close", (code) => done({ code, stdout, stderr }));
    child.stdin.end(input);
  });
}

const pipeName = (name: string) =>
  process.platform === "win32"
    ? `\\\\.\\pipe\\academy-git-gate-${name}-${Date.now()}`
    : join(mkdtempSync(join(tmpdir(), "git-gate-")), "gate.sock");
const drain = async (stream: Readable) => {
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
};

describe("the Git gate (ADR 0265)", () => {
  const dir = mkdtempSync(join(tmpdir(), "git-gate-"));
  const socket = pipeName("echo");
  // Stands in for docker: shows how it was called, then answers like git would.
  const fake = join(dir, "docker.mjs");
  writeFileSync(
    fake,
    `
const argv = process.argv.slice(2);
const env = {}; let i = 4;
while (argv[i] === "-e") { const [k, ...v] = argv[i + 1].split("="); env[k] = v.join("="); i += 2; }
const container = argv[i], git = argv.slice(i + 2);
if (git.includes("merge-base")) { process.stderr.write("fatal: no\\n"); process.exit(2); }
let input = "";
process.stdin.on("data", (c) => (input += c));
process.stdin.on("end", () => {
  process.stdout.write(JSON.stringify({ head: argv.slice(0, 4), container, git: argv[i + 1], args: git, env, input }));
  if (git.includes("cat-file")) process.stdout.write("x".repeat(3_000_000));
});
`,
  );
  let server: Server;
  beforeAll(async () => {
    server = await startGate({ socket, docker: [process.execPath, fake], container: "academy-git", user: "1234:1235" });
  });
  afterAll(() => new Promise<void>((done) => server.close(() => done())));

  it("runs git in the fixed container as the given user, with its input, output and exit code", async () => {
    const r = await call(
      socket,
      ["-c", "safe.directory=*", "--git-dir", "/repos/a.git", "hash-object", "-w", "--stdin"],
      { GIT_TERMINAL_PROMPT: "0", HOME: "/tmp" },
      "hello",
    );
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({
      head: ["exec", "-i", "--user", "1234:1235"],
      container: "academy-git",
      git: "git",
      args: ["-c", "safe.directory=*", "--git-dir", "/repos/a.git", "hash-object", "-w", "--stdin"],
      env: { GIT_TERMINAL_PROMPT: "0", HOME: "/tmp" },
      input: "hello",
    });
    const failed = await call(socket, ["--git-dir", "/repos/a.git", "merge-base", "--is-ancestor", "a", "b"]);
    // node may put a warning of its own before it (a proxy in the environment).
    expect(failed.code).toBe(2);
    expect(failed.stderr).toContain("fatal: no\n");
  });

  it("streams long output whole", async () => {
    const r = await call(socket, ["--git-dir", "/repos/a.git", "cat-file", "blob", "abc"]);
    expect(r.code).toBe(0);
    expect(r.stdout.length).toBeGreaterThan(3_000_000);
  });

  it("refuses everything that could run another program or reach outside the repositories", async () => {
    const env = {};
    const refused: [string[], Record<string, string>?][] = [
      // Settings that run commands, anywhere they could come in.
      [["-c", "core.fsmonitor=touch /tmp/x", "--git-dir", "/repos/a.git", "status"]],
      [["-c", "alias.x=!sh", "x"]],
      [["--config-env=core.sshCommand=X", "--git-dir", "/repos/a.git", "log"]],
      [["--exec-path=/repos/a.git", "--git-dir", "/repos/a.git", "log"]],
      [
        ["--git-dir", "/repos/a.git", "log"],
        { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.fsmonitor", GIT_CONFIG_VALUE_0: "sh" },
      ],
      [["--git-dir", "/repos/a.git", "log"], { GIT_CONFIG_PARAMETERS: "'core.pager'='sh'" }],
      [["--git-dir", "/repos/a.git", "log"], { GIT_SSH_COMMAND: "sh" }],
      [["--git-dir", "/repos/a.git", "log"], { LD_PRELOAD: "/repos/x.so" }],
      [["--git-dir", "/repos/a.git", "log"], { PATH: "/repos" }],
      [["--git-dir", "/repos/a.git", "log"], { HOME: "/repos/a.git" }],
      [
        ["http-backend"],
        { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: "/repos/a.git/hooks" },
      ],
      // Transports and helpers.
      [["-C", "/repos/a.git", "fetch", "-q", "ext::sh -c touch% /tmp/x", "+refs/heads/*:refs/heads/*"]],
      [["-C", "/repos/a.git", "fetch", "-q", "https://example.com/x.git", "+refs/heads/*:refs/heads/*"]],
      [["-C", "/repos/a.git", "fetch", "--upload-pack=touch /tmp/x", "/repos/b.git", "+refs/heads/*:refs/heads/*"]],
      [
        [
          "-C",
          "/repos/a.git",
          "push",
          "--porcelain",
          "--receive-pack=sh -c id",
          "/repos/b.git",
          "refs/heads/*:refs/heads/*",
        ],
      ],
      [["-C", "/repos/a.git", "push", "--porcelain", "-u", "/repos/b.git", "refs/heads/*:refs/heads/*"]],
      [["--git-dir", "/repos/a.git", "archive", "--remote=/etc", "HEAD"]],
      [["--git-dir", "/repos/a.git", "archive", "--output=/repos/x.zip", "HEAD"]],
      [["--git-dir", "/repos/a.git", "commit-tree", "abc", "-F", "/etc/passwd"]],
      // Outside the repositories, or git commands the API never calls.
      [["--git-dir", "/etc", "log"]],
      [["--git-dir", "/repos/../etc", "log"]],
      [["init", "--bare", "/tmp/x.git"]],
      [["--git-dir", "/repos/a.git", "config", "core.hooksPath", "/repos"]],
      [["--git-dir", "/repos/a.git", "status"]],
      [["--git-dir", "/repos/a.git", "log", "--output=/repos/x"]],
      [["--git-dir", "/repos/a.git", "diff-tree", "--ext-diff", "-p", "abc"]],
      [["--version"]],
    ];
    for (const [args, extra] of refused)
      expect(refusal({ args, env: { ...env, ...extra } }), args.join(" ")).not.toBeNull();
    expect(refusal({ args: ["a\0b"], env: {} })).toContain("NUL");
    expect(refusal({ args: [], env: {} })).toContain("args");
    const r = await call(socket, ["-c", "core.fsmonitor=touch /tmp/x", "--git-dir", "/repos/a.git", "log"]);
    expect(r.code).toBe(128);
    expect(r.stderr).toContain("is not allowed");
    await expect(
      startGate({ socket: pipeName("root"), docker: [process.execPath, fake], container: "academy-git", user: "0:0" }),
    ).rejects.toThrow("not root");
  });

  it("tells when the gate isn't there", async () => {
    await expect(call(pipeName("missing"), ["--git-dir", "/repos/a.git", "log"])).rejects.toThrow(
      "the Git gate can't be reached",
    );
  });
});

describe("the Git area through the gate (ADR 0265)", () => {
  // docker stands in for the container: /repos is a local folder and /academy/hooks the platform's
  // hooks, and git runs here. So every call the API makes goes through the gate's checks.
  const dir = mkdtempSync(join(tmpdir(), "git-gate-area-"));
  const root = join(dir, "repos");
  const hooks = fileURLToPath(new URL("../../../infra/git/hooks", import.meta.url));
  const socket = pipeName("area");
  const fake = join(dir, "docker.mjs");
  writeFileSync(
    fake,
    `
import { spawn } from "node:child_process";
const map = (s) => s.replaceAll("/academy/hooks", ${JSON.stringify(hooks.replace(/\\/g, "/"))}).replaceAll("/repos", ${JSON.stringify(root.replace(/\\/g, "/"))});
const argv = process.argv.slice(2);
if (argv[2] !== "--user" || argv[3] !== "1234:1235") { process.stderr.write("no --user\\n"); process.exit(99); }
const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot ?? "" }; let i = 4;
while (argv[i] === "-e") { const [k, ...v] = argv[i + 1].split("="); env[k] = map(v.join("=")); i += 2; }
env.HOME = ${JSON.stringify(dir.replace(/\\/g, "/"))};
const child = spawn("git", argv.slice(i + 2).map(map), { env, stdio: "inherit" });
child.on("close", (code) => process.exit(code ?? 1));
`,
  );
  let server: Server;
  const git = new GitServer({ server: "container", root, container: "academy-git", docker: "docker", gate: socket });
  const limits = { roomBytes: 10_000_000, fileBytes: 1_000_000, maxRefs: 100 };
  const author = { name: "Ada", email: "ada@example.test" };
  const id = "7d5c2f0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
    copy = "8e6d3a1f-2b3c-4d5e-9f0a-1b2c3d4e5f60";
  beforeAll(async () => {
    server = await startGate({ socket, docker: [process.execPath, fake], container: "academy-git", user: "1234:1235" });
  });
  afterAll(() => new Promise<void>((done) => server.close(() => done())));

  it("answers the deploy's probe: one allowed call as the API's user, one refused", async () => {
    const r = await probeGate(socket, ".split-check-test");
    expect(r.allowed).toBe("git init --bare + symbolic-ref HEAD: exit 0, refs/heads/main");
    expect(r.refused).toMatch(/^git config --list: exit 128, academy-git-gate: .*git config is not allowed/);
    expect(r).toMatchObject({ ok: true, repository: "/repos/.split-check-test.git" });
  }, 60_000);

  it("does everything the API does with a repository", async () => {
    await git.create(id);
    const first = await git.commit(
      id,
      {
        branch: "main",
        parent: null,
        message: "First",
        author,
        files: [{ path: "a.txt", content: Buffer.from("one\n") }],
      },
      limits,
    );
    expect(first.sha).toMatch(/^[0-9a-f]{40}$/);
    const second = await git.commit(
      id,
      {
        branch: "main",
        parent: first.sha,
        message: "Second",
        author,
        files: [
          { path: "a.txt", content: Buffer.from("two\n") },
          { path: "b/c.txt", content: Buffer.from("c\n") },
        ],
      },
      limits,
    );
    expect((await git.refs(id)).refs.map((r) => r.name)).toContain("refs/heads/main");
    expect(await git.commitOf(id, "main")).toBe(second.sha);
    expect((await git.tree(id, second.sha!, ""))?.map((e) => e.name).sort()).toEqual(["a.txt", "b"]);
    expect((await git.file(id, second.sha!, "a.txt", 100))?.bytes?.toString()).toBe("two\n");
    expect((await git.log(id, { rev: null, path: null, limit: 10, skip: 0 })).map((c) => c.subject)).toEqual([
      "Second",
      "First",
    ]);
    expect((await git.show(id, first.sha!, 10_000))?.patch).toContain("+one");
    expect((await git.show(id, second.sha!, 10_000))?.patch).toContain("+two");
    expect((await drain(git.zip(id, second.sha!, "project"))).subarray(0, 2).toString()).toBe("PK");
    await git.setBranch(id, "feature", first.sha, limits);
    const feature = await git.commit(
      id,
      {
        branch: "feature",
        parent: first.sha,
        message: "Feature",
        author,
        files: [{ path: "d.txt", content: Buffer.from("d\n") }],
      },
      limits,
    );
    expect((await git.mergePreview(id, second.sha!, feature.sha!)).kind).toBe("clean");
    const merged = await git.merge(
      id,
      {
        branch: "main",
        ours: second.sha!,
        theirs: feature.sha!,
        message: "Merge feature",
        author,
        noFastForward: false,
        resolutions: new Map(),
      },
      limits,
    );
    expect(merged.kind).toBe("merge");
    const bundle = await drain((await git.bundle(id))!);
    await git.create(copy);
    expect((await git.receiveBundle(copy, bundle, limits)).updated.map((u) => u.ref).sort()).toEqual([
      "refs/heads/feature",
      "refs/heads/main",
    ]);
    const refs = await git.smartHttp({
      repoId: copy,
      service: "info/refs",
      method: "GET",
      query: "service=git-upload-pack",
      contentType: undefined,
      contentEncoding: undefined,
      protocol: "version=2",
      body: null,
      pusher: null,
      limits,
    });
    expect(refs.status).toBe(200);
  }, 60_000);
});
